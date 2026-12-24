-- Moves are relative to an anchor, never a client-side reconstruction of the entire list.
create or replace function public.move_relative(source_id uuid, anchor_id uuid, place_after boolean,
 sort_mode text, source_version timestamptz, anchor_version timestamptz)
returns int language plpgsql security invoker set search_path='' as $$
declare
 u uuid:=auth.uid(); s public.tasks; a public.tasks; boundary bigint; other bigint;
 dest bigint; changed integer; stamp timestamptz;
begin
 if u is null then raise exception 'auth';end if;
 if source_id=anchor_id or place_after is null or sort_mode is null or sort_mode not in ('manual','priority','due_date','title') then raise exception 'conflict';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into strict s from public.tasks where user_id=u and id=source_id and archived_at is null and deleted_at is null for update;
 select * into strict a from public.tasks where user_id=u and id=anchor_id and archived_at is null and deleted_at is null for update;
 if s.updated_at is distinct from source_version or a.updated_at is distinct from anchor_version
 or s.status<>a.status or (sort_mode='priority' and s.priority<>a.priority)
 or (sort_mode='due_date' and (s.due_date,s.due_time) is distinct from (a.due_date,a.due_time))
 or (sort_mode='title' and lower(s.title)<>lower(a.title)) then raise exception 'conflict';end if;
 stamp:=clock_timestamp();
 boundary:=a.position;
 -- Include filtered-out rows so the insertion leaves all other rows in relative order.
 if place_after then
   select position into other from tasks_private.active_tasks where user_id=u and status=a.status
   and id<>s.id and (position,id)>(a.position,a.id) order by position,id limit 1;
   dest:=coalesce(boundary+(other-boundary)/2,boundary+1024);
 else
   select position into other from tasks_private.active_tasks where user_id=u and status=a.status
   and id<>s.id and (position,id)<(a.position,a.id) order by position desc,id desc limit 1;
   dest:=coalesce(boundary-(boundary-other)/2,boundary-1024);
 end if;
 if dest<>boundary and dest between -2147483648 and 2147483647 then
   update public.tasks set position=dest,updated_at=stamp where user_id=u and id=s.id;
   return 1;
 end if;
 -- Re-space only the consecutive run that would collide with the insertion.
 -- Clamp the pivot to reserve enough signed integer space on either side.
 with ordered as (
   select id,position,row_number() over(order by
     case when id=s.id then a.position else position end,
     case when id=s.id then a.id else id end,
     case when id<>s.id then 0 when place_after then 1 else -1 end) as rn
   from tasks_private.active_tasks where user_id=u and status=a.status
 ), pivot as (
   select rn as at_row,
     greatest(-2147483648::bigint+(rn-1)*1024,
       least(2147483647::bigint-((select count(*) from ordered)-rn)*1024,
             boundary+case when place_after then 1024 else -1024 end)) as center_pos
   from ordered where id=s.id
 ), projected as (
   select id,position,rn,at_row,center_pos+(rn-at_row)*1024 as pos
   from ordered cross join pivot
 ), bounds as (
   select coalesce(max(rn) filter(where rn<at_row and position<=pos),0) as lo,
     coalesce(min(rn) filter(where rn>at_row and position>=pos),count(*)+1) as hi
   from projected
 )
 update public.tasks t set position=o.pos,updated_at=stamp from projected o cross join bounds b
 where t.user_id=u and t.id=o.id and o.rn>b.lo and o.rn<b.hi and (t.position<>o.pos or t.id=s.id);
 get diagnostics changed=row_count;
 return changed;
end $$;

-- A stale completion must never interrupt a newer session on another device.
create or replace function public.advance_focus(finished uuid, completed timestamptz, session_id uuid, session_version bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); successor uuid;
begin
 if u is null then raise exception 'auth';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 perform pg_advisory_xact_lock(hashtextextended(u::text,1));
 select t.next_task_id into successor from public.tasks t where t.id=finished and t.user_id=u
 and t.status='completed' and t.completed_at=completed and t.archived_at is null and t.deleted_at is null for update;
 if not found or not exists(select from public.focus_sessions s where s.user_id=u and s.id=session_id
   and s.revision=session_version and s.ended_at is null and s.task_id=finished) then return 'changed';end if;
 perform public.focus_transition('stop',null,session_id,session_version);
 -- Follow only completed links. UNION also terminates on malformed legacy cycles.
 with recursive successors(id,next_task_id,status) as (
   select t.id,t.next_task_id,t.status from tasks_private.active_tasks t
   where t.user_id=u and t.id=successor
   union
   select t.id,t.next_task_id,t.status from successors r
   join tasks_private.active_tasks t on t.id=r.next_task_id
   where t.user_id=u and r.status='completed'
 )
 select id into successor from successors where status='pending' limit 1;
 if successor is null then return 'stopped';end if;
 begin
   perform public.focus_transition('start',successor);
   return 'continued';
 exception when others then
   -- Roll back only the new start. The closed interval is already valid.
   return 'startFailed';
 end;
end $$;
