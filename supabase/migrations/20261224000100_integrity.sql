-- Apply after schema.sql and the legacy migration_push*.sql files.
create index tasks_owner_cursor on public.tasks(user_id,created_at desc,id desc);
create unique index tasks_one_previous on public.tasks(user_id,next_task_id) where next_task_id is not null;
create index tasks_owner_position on public.tasks(user_id,position);
create schema if not exists tasks_private;
grant usage on schema tasks_private to authenticated;

-- Refuse ambiguous historical data. Never silently delete sessions or edges.
do $$
begin
 if exists(select 1 from public.tasks t join public.tasks n on t.next_task_id=n.id where t.user_id<>n.user_id)
 then raise exception 'Cross-owner chain: inspect before migration'; end if;
 if exists(
   with recursive reachable as (
     select t.id,t.next_task_id from public.tasks t where t.next_task_id is not null
     and not exists(select from public.tasks p where p.user_id=t.user_id and p.next_task_id=t.id)
     union all
     select t.id,t.next_task_id from public.tasks t join reachable r on t.id=r.next_task_id
   )
   select from public.tasks t where next_task_id is not null and not exists(select from reachable r where r.id=t.id)
 ) then raise exception 'Cyclic chain: inspect before migration'; end if;
 if exists(select 1 from public.focus_sessions where ended_at is null group by user_id having count(*)>1)
 then raise exception 'Duplicate active sessions: inspect before migration'; end if;
end $$;

create unique index focus_one_active on public.focus_sessions(user_id) where ended_at is null;
alter table public.focus_sessions add constraint focus_consistent check (
 (ended_at is null and duration_seconds is null) or
 (ended_at is not null and ended_at>=started_at and duration_seconds is not null
 and duration_seconds=floor(extract(epoch from ended_at-started_at)))
);
alter table public.focus_sessions add column revision bigint not null default 1;
create function tasks_private.touch_session() returns trigger language plpgsql as $$
begin new.revision:=old.revision+1; return new; end $$;
create trigger focus_revision before update on public.focus_sessions for each row execute function tasks_private.touch_session();

create function public.focus_transition(op text, task uuid default null, expected uuid default null, version bigint default null)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare u uuid:=auth.uid(); s focus_sessions; l uuid; stamp timestamptz;
begin
 if u is null then raise exception 'auth'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,1));
 select * into s from focus_sessions where user_id=u and ended_at is null for update;
 stamp:=clock_timestamp();
 if op='start' then
   if task is not null then
     select list_id into l from tasks where id=task and user_id=u;
     if not found or (l is not null and not exists(select from task_lists where user_id=u and id=l)) then raise exception 'notFound'; end if;
   end if;
   if s.id is not null and s.task_id is not distinct from task then
     return jsonb_build_object('row',s,'affected',0);
   end if;
 elsif op in ('stop','discard') then
   if s.id is null or expected is distinct from s.id or version is distinct from s.revision then raise exception 'conflict'; end if;
 else raise exception 'invalid'; end if;
 if op='discard' then
   delete from focus_sessions where user_id=u and id=s.id returning * into strict s;
   return jsonb_build_object('row',s,'affected',1);
 end if;
 if s.id is not null then
   update focus_sessions set ended_at=stamp,duration_seconds=floor(extract(epoch from stamp-started_at))
    where user_id=u and id=s.id returning * into strict s;
 end if;
 if op='start' then
   insert into focus_sessions(user_id,task_id,list_id,started_at) values(u,task,l,stamp) returning * into strict s;
 end if;
 return jsonb_build_object('row',s,'affected',1);
end $$;

-- Enforce ownership even for direct user writes. Follow the entire path, including chains longer than 50.
create or replace function public.prevent_task_cycle()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare cur uuid:=new.next_task_id; seen uuid[]:=array[new.id];
begin
 if cur is null then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
 while cur is not null loop
   if cur=any(seen) then raise exception 'cycle'; end if;
   seen:=array_append(seen,cur);
   select next_task_id into cur from tasks where id=cur and user_id=new.user_id;
   if not found then raise exception 'notFound'; end if;
 end loop;
 return new;
end $$;

create function tasks_private.guard_owner() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if tg_table_name in ('tasks','focus_sessions') then
   if new.list_id is not null and not exists(select from task_lists where id=new.list_id and user_id=new.user_id)
   then raise exception 'notFound'; end if;
 end if;
 if tg_table_name in ('focus_sessions','task_reminders') then
   if new.task_id is not null and not exists(select from tasks where id=new.task_id and user_id=new.user_id)
   then raise exception 'notFound'; end if;
 end if;
 return new;
end $$;
create trigger owned_list before insert or update of list_id on public.tasks for each row execute function tasks_private.guard_owner();
create trigger owned_focus before insert or update of task_id,list_id on public.focus_sessions for each row execute function tasks_private.guard_owner();
create trigger owned_reminder before insert or update of task_id on public.task_reminders for each row execute function tasks_private.guard_owner();

-- Splice one node. The caller and this helper share the owner lock and transaction.
create function tasks_private.splice(src uuid,dst uuid,side text)
returns void language plpgsql set search_path=public,pg_temp as $$
declare u uuid:=auth.uid(); s tasks; d tasks; prev uuid; stamp timestamptz:=clock_timestamp();
begin
 if u is null then raise exception 'auth'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into strict s from tasks where user_id=u and id=src for update;
 if src=dst then raise exception 'cycle'; end if;
 select id into prev from tasks where user_id=u and next_task_id=src;
 if side='cut' then
   if s.next_task_id is null then raise exception 'conflict'; end if;
   update tasks set next_task_id=null,chain_name=null,chain_time=null,updated_at=stamp where id=src and user_id=u;
   if prev is null then
     update tasks set chain_name=s.chain_name,chain_time=s.chain_time,updated_at=stamp
       where id=s.next_task_id and user_id=u;
   end if;
   return;
 end if;
 if side not in ('before','after','detach') or side is null then raise exception 'invalid'; end if;
 update tasks set next_task_id=null,chain_name=null,chain_time=null,updated_at=stamp where id=src and user_id=u;
 if prev is not null then
   update tasks set next_task_id=s.next_task_id,updated_at=stamp where id=prev and user_id=u;
 elsif s.next_task_id is not null then
   update tasks set chain_name=s.chain_name,chain_time=s.chain_time,updated_at=stamp where id=s.next_task_id and user_id=u;
 end if;
 if side='detach' then return; end if;
 select * into strict d from tasks where user_id=u and id=dst for update;
 if s.next_task_id is null and (s.chain_name is not null or s.chain_time is not null) then
   if d.chain_name is not null or d.chain_time is not null or exists(select from tasks where user_id=u and next_task_id=dst)
   then raise exception 'conflict'; end if;
   d.chain_name:=s.chain_name;
   d.chain_time:=s.chain_time;
 end if;
 if side='before' then
   update tasks set next_task_id=src,updated_at=stamp where user_id=u and next_task_id=dst;
   update tasks set chain_name=null,chain_time=null,updated_at=stamp where user_id=u and id=dst;
   update tasks set next_task_id=dst,chain_name=d.chain_name,chain_time=d.chain_time,updated_at=stamp where user_id=u and id=src;
 else
   update tasks set next_task_id=src,chain_name=d.chain_name,chain_time=d.chain_time,updated_at=stamp where user_id=u and id=dst;
   update tasks set next_task_id=d.next_task_id,updated_at=stamp where user_id=u and id=src;
 end if;
end $$;

create function public.task_change(op text, args jsonb)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
 u uuid:=auth.uid(); src uuid:=(args->>'id')::uuid; dst uuid:=(args->>'target')::uuid;
 s tasks; input tasks; prev uuid; r jsonb; rid uuid; original task_reminders; at_time timestamptz;
 n int:=1; stamp timestamptz; seen uuid[]:='{}';
begin
 if u is null then raise exception 'auth'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 stamp:=clock_timestamp();
 if args ? 'targetVersion' and not exists(select from tasks where id=dst and user_id=u and updated_at=(args->>'targetVersion')::timestamptz for update)
 then raise exception 'conflict'; end if;
 if op='clear' then
   for src in select id from tasks where user_id=u and status='completed' and
     (next_task_id is not null or exists(select from tasks p where p.user_id=u and p.next_task_id=tasks.id)) for update loop
     perform tasks_private.splice(src,null,'detach');
   end loop;
   delete from tasks where user_id=u and status='completed';
   get diagnostics n=row_count;
   return jsonb_build_object('affected',n);
 end if;
 if op='reorder' or op='overdue' then
   if op='reorder' then
     update tasks set position=ord*1024,updated_at=stamp
       from jsonb_array_elements_text(args->'ids') with ordinality a(k,ord)
       where user_id=u and id=k::uuid;
     get diagnostics n=row_count;
     if n<>jsonb_array_length(args->'ids') then raise exception 'conflict'; end if;
   else
     update tasks set due_date=(args->>'today')::date,updated_at=stamp
       where user_id=u and status='pending' and due_date<(args->>'today')::date
       and id in (select value::uuid from jsonb_array_elements_text(args->'ids'));
     get diagnostics n=row_count;
   end if;
   return jsonb_build_object('affected',n);
 end if;
 if op in ('create','edit') then
   input:=jsonb_populate_record(null::tasks,args->'task');
   if length(trim(input.title)) not between 1 and 120 or jsonb_typeof(input.checklist)<>'array' then raise exception 'invalid'; end if;
 end if;
 if op='create' then
   insert into tasks(id,user_id,title,position)
     select coalesce(src,gen_random_uuid()),u,input.title,coalesce(max(position),0)+1024 from tasks where user_id=u returning id into src;
 end if;
 select * into s from tasks where user_id=u and id=src for update;
 if not found then raise exception 'notFound'; end if;
 if (op='edit' or args ? 'version') and s.updated_at is distinct from (args->>'version')::timestamptz then raise exception 'conflict'; end if;
 if op in ('create','edit') then
   update tasks set title=input.title,description=input.description,list_id=input.list_id,due_date=input.due_date,
     due_time=input.due_time,priority=input.priority,is_urgent=input.is_urgent,is_important=input.is_important,
     estimated_hours=input.estimated_hours,checklist=input.checklist,updated_at=stamp where user_id=u and id=src;
   select id into prev from tasks where user_id=u and next_task_id=src;
   if args ? 'side' then perform tasks_private.splice(src,dst,args->>'side');
   elsif args ? 'previous' and prev is distinct from (args->>'previous')::uuid then
     if args->>'previous' is null then perform tasks_private.splice(prev,null,'cut');
     else perform tasks_private.splice(src,(args->>'previous')::uuid,'after'); end if;
   end if;
   if args ? 'reminders' then
     if jsonb_array_length(args->'reminders')>10 then raise exception 'invalid'; end if;
     for r in select value from jsonb_array_elements(args->'reminders') loop
       rid:=(r->>'id')::uuid; at_time:=(r->>'at')::timestamptz;
       if rid is not null then
         select * into strict original from task_reminders where id=rid and task_id=src and user_id=u for update;
         if rid=any(seen) then raise exception 'conflict'; end if;
         if original.remind_at is distinct from at_time then rid:=null; end if;
       end if;
       if rid is null then
         if at_time<=stamp then raise exception 'invalid'; end if;
         insert into task_reminders(user_id,task_id,remind_at) values(u,src,at_time) returning id into rid;
       end if;
       seen:=array_append(seen,rid);
     end loop;
     delete from task_reminders where user_id=u and task_id=src and not(id=any(seen));
   end if;
 elsif op='status' then
   if args->>'expected' is not null and s.completed_at is distinct from (args->>'expected')::timestamptz then raise exception 'conflict'; end if;
   if s.status=args->>'status' then n:=0;
   else
     update tasks set status=args->>'status',completed_at=case when args->>'status'='completed' then stamp end,updated_at=stamp
       where id=src and user_id=u returning * into strict s;
   end if;
   return jsonb_build_object('affected',n,'row',s,'next',(select jsonb_build_object('id',id,'title',title) from tasks where user_id=u and id=s.next_task_id));
 elsif op='move' then perform tasks_private.splice(src,dst,args->>'side');
 elsif op='metadata' then
   if exists(select from tasks where user_id=u and next_task_id=src) then raise exception 'conflict'; end if;
   update tasks set chain_name=args->>'name',chain_time=args->>'time',updated_at=stamp where user_id=u and id=src;
 elsif op='delete' then
   perform tasks_private.splice(src,null,'detach');
   delete from tasks where user_id=u and id=src returning * into strict s;
   return jsonb_build_object('row',s,'affected',1);
 elsif op='remove_reminder' then
   delete from task_reminders where user_id=u and task_id=src and id=(args->>'reminder')::uuid;
   if not found then raise exception 'notFound'; end if;
   update tasks set updated_at=stamp where user_id=u and id=src;
 else raise exception 'invalid'; end if;
 select * into strict s from tasks where user_id=u and id=src;
 return jsonb_build_object('row',s,'affected',n);
end $$;
revoke execute on function public.focus_transition, public.task_change from public,anon;
grant execute on function public.focus_transition, public.task_change to authenticated;
