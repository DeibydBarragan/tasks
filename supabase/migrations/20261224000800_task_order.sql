-- Moves are relative to an anchor, never a client-side reconstruction of the entire list.
create function public.move_relative(source_id uuid, anchor_id uuid, place_after boolean,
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
 -- Exhausted gap or integer boundary. Rebalance only this owner's active status group.
 with ordered as (
   select id,row_number() over(order by
     case when id=s.id then a.position else position end,
     case when id=s.id then a.id else id end,
     case when id<>s.id then 0 when place_after then 1 else -1 end) * 1024 as pos
   from tasks_private.active_tasks where user_id=u and status=a.status
 )
 update public.tasks t set position=o.pos,updated_at=stamp from ordered o
 where t.user_id=u and t.id=o.id and (t.position<>o.pos or t.id=s.id);
 get diagnostics changed=row_count;
 return changed;
end $$;
revoke execute on function public.move_relative from public,anon;
grant execute on function public.move_relative to authenticated;
create index tasks_active_order on public.tasks(user_id,status,position,id) where archived_at is null and deleted_at is null;

create or replace function public.task_page(filters jsonb, cursor_key jsonb default null, page_size int default 100)
returns jsonb language sql stable set search_path=public,pg_temp as $$
with recursive base as (
 select t.*, jsonb_build_array(status='completed') ||
 case filters->>'sort'
 when 'due_date' then jsonb_build_array(due_date is null,due_date,coalesce(due_time,''),position)
 when 'title' then jsonb_build_array(lower(title),position)
 when 'priority' then jsonb_build_array(priority,position)
 when 'manual' then jsonb_build_array(position)
 else jsonb_build_array(created_at is null,-floor(extract(epoch from created_at)*1000000)) end || jsonb_build_array(id) as k
 from tasks_private.active_tasks t where user_id=auth.uid()
 and (coalesce(filters->>'q','')='' or strpos(lower(title),lower(filters->>'q'))>0 or strpos(lower(description),lower(filters->>'q'))>0)
 and (coalesce(filters->>'list','all')='all' or coalesce(list_id::text,'none')=filters->>'list')
 and (coalesce((filters->>'done')::boolean,true) or status='pending')
 and (not(filters?'from') or due_date>=(filters->>'from')::date)
 and (not(filters?'to') or due_date<=(filters->>'to')::date)
 and (not(filters?'today') or due_date=(filters->>'today')::date or (status='pending' and due_date<(filters->>'today')::date))
), page as (
 select * from base where cursor_key is null or k>cursor_key order by k limit greatest(1,least(page_size,250))
), related(id,next_task_id) as (
 select id,next_task_id from page where coalesce((filters->>'context')::boolean,false)
 union
 select t.id,t.next_task_id from related r join tasks_private.active_tasks t on (t.id=r.next_task_id or t.next_task_id=r.id)
 where user_id=auth.uid()
)
select jsonb_build_object(
 'items',coalesce((select jsonb_agg(to_jsonb(p)-'k' order by k) from page p),'[]'),
 'context',coalesce((select jsonb_agg(t) from tasks_private.active_tasks t join related using(id) where t.user_id=auth.uid() and t.id not in (select id from page)),'[]'),
 'cursor',(select k from page order by k desc limit 1),
 'total',(select count(*) from base),'pending',(select count(*) from base where status='pending'),
 'completed',(select count(*) from tasks_private.active_tasks where user_id=auth.uid() and status='completed'),
 'counts',(select jsonb_object_agg(bucket,n) from (select coalesce(list_id::text,'none') bucket,count(*) n from tasks_private.active_tasks where user_id=auth.uid() and status='pending' group by 1) c)
)
$$;
