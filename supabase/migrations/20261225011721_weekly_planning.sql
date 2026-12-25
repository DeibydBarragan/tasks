alter table public.profiles
 add column week_start smallint not null default 1 check(week_start between 0 and 6),
 add column availability integer[] not null default '{0,480,480,480,480,480,0}'
 check(array_ndims(availability)=1 and array_lower(availability,1)=1 and cardinality(availability)=7 and
 array_position(availability,null) is null and 0<=all(availability) and 1440>=all(availability));

create table public.day_capacity (
 user_id uuid not null references auth.users on delete cascade,
 day date not null, minutes int not null check(minutes between 0 and 1440),
 primary key(user_id,day)
);
alter table public.day_capacity enable row level security;
create policy personal_capacity on public.day_capacity to authenticated
 using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

create table public.time_blocks (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users on delete cascade,
 task_id uuid,
 kind text not null check(kind in ('work','break')),
 starts_at timestamptz not null, ends_at timestamptz not null,
 zone text not null, version int not null default 1,
 foreign key(user_id,task_id) references public.tasks(user_id,id) on delete cascade,
 check(ends_at>starts_at and ends_at-starts_at<=interval '7 days'),
 check(kind='work' or task_id is null)
);
create index blocks_by_task on public.time_blocks(user_id,task_id,starts_at);
create index blocks_window on public.time_blocks(user_id,ends_at);
alter table public.time_blocks enable row level security;
create policy personal_blocks on public.time_blocks for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.time_blocks from anon,authenticated;
grant select on public.time_blocks to authenticated;
grant select,insert,update,delete on public.day_capacity to authenticated;

-- Resolve the next unfinished block on every read, even when a week rolls over without a write.
create or replace view tasks_private.active_tasks with (security_invoker=true) as
 select t.id,t.user_id,t.list_id,t.title,t.description,t.due_date,t.due_time,t.priority,t.is_urgent,t.is_important,
 t.status,t.completed_at,t.next_task_id,t.chain_name,t.chain_time,t.checklist,t.estimated_hours,t.position,
 t.created_at,t.updated_at,t.last_reminded_at,t.deleted_at,t.archived_at,t.trash_context,
 coalesce(b.local_start::date,t.scheduled_date) scheduled_date,
 coalesce(to_char(b.local_start,'HH24:MI'),t.scheduled_time) scheduled_time,
 case when b.local_start is not null then 'blocks' else t.schedule_source end schedule_source
 from public.tasks t left join lateral (
   select x.starts_at at time zone coalesce(p.time_zone,'UTC') local_start
   from public.time_blocks x left join public.profiles p on p.id=x.user_id
   where x.user_id=t.user_id and x.task_id=t.id and x.ends_at>now()
   order by x.starts_at,x.id limit 1
 ) b on true where t.deleted_at is null and t.archived_at is null;

create function tasks_private.enforce_overlap(owner_id uuid, changed uuid[]) returns void
language plpgsql set search_path='' as $$
begin
 if exists(select from public.time_blocks a join public.time_blocks b
    on a.user_id=b.user_id and a.id<>b.id and a.starts_at<b.ends_at and a.ends_at>b.starts_at
    where a.user_id=owner_id and a.id=any(changed) and not(b.id=any(changed))) then
   raise exception 'overlap';
 end if;
end $$;

create function public.change_block(payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); k uuid:=(payload->>'id')::uuid; ref uuid:=(payload->>'task_id')::uuid;
 a timestamptz:=(payload->>'starts_at')::timestamptz; b timestamptz:=(payload->>'ends_at')::timestamptz;
 old_row public.time_blocks; tz text; stamp timestamp; changed uuid[]; target uuid;
begin
 if u is null then raise exception 'auth'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select coalesce(time_zone,'UTC') into strict tz from public.profiles where id=u;
 if k is not null then
  select * into old_row from public.time_blocks where id=k and user_id=u for update;
  if not found or old_row.version is distinct from (payload->>'version')::int then raise exception 'conflict'; end if;
 end if;
 if payload->>'remove'='true' then
   delete from public.time_blocks where id=k and user_id=u;
   ref:=null;
 else
   if ref is not null and not exists(select from public.tasks where user_id=u and id=ref and
      deleted_at is null and archived_at is null and status='pending') then raise exception 'conflict';end if;
   if k is null then
     insert into public.time_blocks(user_id,task_id,kind,starts_at,ends_at,zone)
     values(u,ref,payload->>'kind',a,b,tz) returning id into k;
   else
     if payload->>'all'='true' and ref=old_row.task_id then
       with moved as (update public.time_blocks set starts_at=starts_at+(a-old_row.starts_at),
        ends_at=ends_at+(a-old_row.starts_at),version=version+1,zone=tz
        where user_id=u and task_id=ref and id<>k and ends_at>now() returning id)
       select array_agg(id) into changed from moved;
     end if;
     update public.time_blocks set starts_at=a,ends_at=b,zone=tz,task_id=ref,kind=payload->>'kind',
      version=version+1 where id=k and user_id=u;
   end if;
   if (payload->>'allow_overlap') is distinct from 'true' then
    perform tasks_private.enforce_overlap(u,array_append(changed,k));
   end if;
 end if;
 perform set_config('tasks.sync_blocks','yes',true);
 for target in select distinct unnest(array[old_row.task_id,ref]) loop
   if target is null then continue; end if;
   select starts_at at time zone tz into stamp from public.time_blocks
    where user_id=u and task_id=target order by ends_at<=now(),starts_at,id limit 1;
   update public.tasks set scheduled_date=stamp::date,scheduled_time=to_char(stamp,'HH24:MI'),
    schedule_source=case when stamp is not null then 'blocks' end,updated_at=clock_timestamp()
    where id=target and user_id=u;
 end loop;
 return k;
end $$;
revoke execute on function public.change_block(jsonb) from public,anon;
grant execute on function public.change_block(jsonb) to authenticated;

alter table public.tasks drop constraint schedule_origin,
 add constraint schedule_origin check(schedule_source in ('legacy_due','manual','blocks'));

-- The same trigger handles the editor and the quick planning actions.
create function tasks_private.move_planned_task() returns trigger language plpgsql security definer set search_path='' as $$
declare first_block public.time_blocks; tz text; delta interval; ids uuid[]; stamp timestamp;
begin
 if current_setting('tasks.sync_blocks',true)='yes' or new.user_id is distinct from auth.uid() then return new; end if;
 select * into first_block from public.time_blocks where user_id=new.user_id and task_id=new.id and ends_at>now()
 order by starts_at,id limit 1 for update;
 if not found then return new; end if;
 if new.scheduled_date is null then raise exception 'blocks'; end if;
 select coalesce(time_zone,'UTC') into strict tz from public.profiles where id=new.user_id;
 stamp:=first_block.starts_at at time zone tz;
 delta:=((new.scheduled_date+coalesce(new.scheduled_time::time,stamp::time)) at time zone tz)-first_block.starts_at;
 if delta<>interval '0' then
  with moved as (update public.time_blocks set starts_at=starts_at+delta,ends_at=ends_at+delta,
   version=version+1,zone=tz where user_id=new.user_id and task_id=new.id and ends_at>now()
    and (id=first_block.id or current_setting('tasks.move_all',true)='true') returning id)
  select array_agg(id) into ids from moved;
  perform tasks_private.enforce_overlap(new.user_id,ids);
 end if;
 select starts_at at time zone tz into stamp from public.time_blocks where user_id=new.user_id and task_id=new.id
 order by ends_at<=now(),starts_at,id limit 1;
 new.scheduled_date:=stamp::date; new.scheduled_time:=to_char(stamp,'HH24:MI'); new.schedule_source:='blocks';
 return new;
end $$;
create trigger move_planned_task before update of scheduled_date,scheduled_time on public.tasks
 for each row execute function tasks_private.move_planned_task();

create function public.planning_window(first_day date,last_day date) returns jsonb
language sql stable security invoker set search_path='' as $$
 with profile as (select id,coalesce(time_zone,'UTC') tz,availability,week_start from public.profiles
 where id=(select auth.uid()) and last_day-first_day between 0 and 42),
 window_blocks as (
 select b.*,t.title,t.estimated_hours from profile p join public.time_blocks b on b.user_id=p.id
 left join public.tasks t on t.id=b.task_id and t.user_id=p.id
 where b.starts_at<((last_day+1)::timestamp at time zone p.tz) and b.ends_at>(first_day::timestamp at time zone p.tz)
 and t.deleted_at is null and t.archived_at is null
 ), planned as (
 select t.id,t.scheduled_date,t.estimated_hours,
  (select sum(extract(epoch from ends_at-starts_at)/60) from public.time_blocks b where b.user_id=t.user_id and b.task_id=t.id) allocated
 from profile p join tasks_private.active_tasks t on t.user_id=p.id
 where t.status='pending' and t.scheduled_date between first_day and last_day
 )
 select jsonb_build_object('zone',p.tz,'availability',p.availability,'weekStart',p.week_start,
 'blocks',coalesce((select jsonb_agg(b order by starts_at,id) from window_blocks b),'[]'),
 'planned',coalesce((select jsonb_agg(t) from planned t),'[]'),
 'exceptions',coalesce((select jsonb_object_agg(day,minutes) from public.day_capacity
   where user_id=p.id and day between first_day and last_day),'{}'))
 from profile p
$$;
revoke execute on function public.planning_window(date,date) from public,anon;
grant execute on function public.planning_window(date,date) to authenticated;

create function public.set_capacity(week_day int,hours_minutes int[],special date,override_minutes int)
returns void language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'auth'; end if;
 update public.profiles set week_start=week_day,availability=hours_minutes where id=u;
 if special is not null then
  if override_minutes is null then delete from public.day_capacity where user_id=u and day=special;
  else insert into public.day_capacity values(u,special,override_minutes)
    on conflict(user_id,day) do update set minutes=excluded.minutes; end if;
 end if;
end $$;
revoke execute on function public.set_capacity(int,int[],date,int) from public,anon;
grant execute on function public.set_capacity(int,int[],date,int) to authenticated;

create or replace function public.task_change(op text,args jsonb) returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare u uuid:=auth.uid(); src uuid:=(args->>'id')::uuid; s tasks; prev uuid; successor uuid; answer jsonb; n int:=0;
begin
 if u is null then raise exception 'auth'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 if op in ('delete','clear','restore') then perform pg_advisory_xact_lock(hashtextextended(u::text,1)); end if;
 if op='delete' then
   select * into strict s from tasks where user_id=u and id=src for update;
   if args?'version' and (args->>'version')::timestamptz is distinct from s.updated_at then raise exception 'conflict'; end if;
   perform tasks_private.trash(src,(args->>'stopActive')::boolean);
   select jsonb_build_object('row',t,'affected',1) into answer from tasks t where id=src;
 elsif op='clear' then
   for src in select id from tasks where user_id=u and status='completed' and deleted_at is null and archived_at is null order by id loop
     perform tasks_private.trash(src,false);n:=n+1;
   end loop;
   answer:=jsonb_build_object('affected',n);
 elsif op='restore' then
   select * into strict s from tasks where user_id=u and id=src and deleted_at is not null for update;
   prev:=(s.trash_context->>'prev')::uuid; successor:=(s.trash_context->>'next')::uuid;
   if not coalesce((args->>'standalone')::boolean,false) and (
     (prev is not null and not exists(select from tasks where id=prev and user_id=u and next_task_id is not distinct from successor and deleted_at is null))
     or (successor is not null and not exists(select from tasks where id=successor and user_id=u and deleted_at is null))
     or (prev is null and successor is not null and exists(select from tasks where next_task_id=successor and user_id=u))
     or (s.trash_context->>'list')::uuid is distinct from s.list_id
   ) then raise exception 'conflict';end if;
   update tasks set deleted_at=null,trash_context=null,updated_at=clock_timestamp() where id=src;
   if not coalesce((args->>'standalone')::boolean,false) then
     if prev is not null then perform tasks_private.splice(src,prev,'after');
     elsif successor is not null then perform tasks_private.splice(src,successor,'before');end if;
   end if;
   select jsonb_build_object('row',t,'affected',1) into answer from tasks t where id=src;
 elsif op='archive_list' then
   update task_lists set archived_at=case when (args->>'archive')::boolean then now() end where user_id=u and id=src;
   if not found then raise exception 'notFound';end if;
   update tasks set archived_at=case when (args->>'archive')::boolean then now() end,updated_at=clock_timestamp() where user_id=u and list_id=src;
   answer:=jsonb_build_object('affected',1);
 elsif op='empty' then
   if args->>'confirm' is distinct from 'empty' then raise exception 'invalid'; end if;
   delete from tasks where user_id=u and deleted_at is not null;
   get diagnostics n=row_count;
   answer:=jsonb_build_object('affected',n);
 else
   if exists(select from tasks where user_id=u and id in (src,(args->>'target')::uuid,(args->>'previous')::uuid) and (deleted_at is not null or archived_at is not null))
   then raise exception 'conflict';end if;
   perform set_config('tasks.move_all',coalesce(args->>'moveAll','false'),true);
   answer:=tasks_private.task_change(op,args);
 end if;
 if op in ('move','delete','restore','clear','metadata') or (op in ('edit','create') and (args?'previous' or args?'target')) then
  perform tasks_private.sync_chains(u);
 end if;
 return answer;
end $$;

create or replace function public.prepare_export() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); ticket uuid:=gen_random_uuid(); payload jsonb; body text; n int; counts jsonb;
begin
 if u is null then raise exception 'auth'; end if;
 delete from public.export_chunks where expires_at<=now();
 select jsonb_build_object(
 'app','tasks','version',2,'backup_id',ticket,'exportedAt',statement_timestamp(),
 'preferences',(select jsonb_build_object('name',name,'notify_overdue',notify_overdue,'notify_reminders',notify_reminders,
 'quiet_start',quiet_start,'quiet_end',quiet_end,'notify_tz',notify_tz,'time_zone',time_zone,'trash_days',trash_days,'availability',availability,'week_start',week_start) from public.profiles where id=u),
 'lists',coalesce((select jsonb_agg(l order by id) from public.task_lists l where user_id=u),'[]'),
 'tasks',coalesce((select jsonb_agg(t order by id) from public.tasks t where user_id=u),'[]'),
 'sessions',coalesce((select jsonb_agg(s order by id) from public.focus_sessions s where user_id=u),'[]'),
 'events',coalesce((select jsonb_agg(e order by id) from public.task_events e where user_id=u),'[]'),
 'chains',coalesce((select jsonb_agg(c order by id) from public.task_chains c where user_id=u),'[]'),
 'members',coalesce((select jsonb_agg(i order by chain_id,position) from public.chain_items i where user_id=u),'[]'),
 'blocks',coalesce((select jsonb_agg(b order by id) from public.time_blocks b where user_id=u),'[]'),
 'capacity',coalesce((select jsonb_agg(c order by day) from public.day_capacity c where user_id=u),'[]'),
 'reminders',coalesce((select jsonb_agg(r order by id) from public.task_reminders r where user_id=u),'[]')
 ) into payload;
 select jsonb_object_agg(key,jsonb_array_length(value)) into counts from jsonb_each(payload) where jsonb_typeof(value)='array';
 body:=(payload||jsonb_build_object('counts',counts))::text;
 insert into public.export_chunks(owner_id,token,part,content)
 select u,ticket,i,substring(body from 1+i*64000 for 64000) from generate_series(0,(length(body)-1)/64000) i;
 get diagnostics n=row_count;
 return jsonb_build_object('token',ticket,'parts',n,'counts',counts);
end $$;

create or replace function public.restore_backup(payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); ticket text:=coalesce(payload->>'backup_id',payload->>'exportedAt'); group_id uuid:=gen_random_uuid();
 key text; n int; inserted_count int; v int:=(payload->>'version')::int;
begin
 if u is null then raise exception 'auth'; end if;
 if v not in (1,2) or v is null or payload->>'app' is distinct from 'tasks' or ticket is null or length(ticket)>100 or octet_length(payload::text)>33554432 then raise exception 'invalid';end if;
 foreach key in array array['tasks','lists','sessions','reminders','events','chains','members'] loop
   if v=1 and key in ('events','chains','members') then continue;end if;
   if jsonb_typeof(payload->key) is distinct from 'array' or jsonb_array_length(payload->key) is distinct from (payload->'counts'->>key)::int then raise exception 'invalid';end if;
 end loop;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 insert into tasks_private.imports(user_id,backup_id) values(u,ticket) on conflict do nothing;
 if not found then return jsonb_build_object('duplicate',true,'affected',0);end if;
 create temp table restore_ids(kind text,old_id uuid,new_id uuid default gen_random_uuid(),primary key(kind,old_id)) on commit drop;
 insert into pg_temp.restore_ids(kind,old_id) select 'task',(value->>'id')::uuid from jsonb_array_elements(payload->'tasks')
 union all select 'list',(value->>'id')::uuid from jsonb_array_elements(payload->'lists');
 -- A dedicated inbox separates restored unlisted tasks from existing ones.
 insert into public.task_lists(id,user_id,name) values(group_id,u,'Import · '||left(group_id::text,8));
 insert into public.task_lists(id,user_id,name,icon,color,position,archived_at)
 select m.new_id,u,left(l.name,28)||' · '||left(m.new_id::text,8),l.icon,l.color,l.position,l.archived_at
 from jsonb_populate_recordset(null::public.task_lists,payload->'lists') l join pg_temp.restore_ids m on m.kind='list' and m.old_id=l.id;
 if exists(select from jsonb_populate_recordset(null::public.tasks,payload->'tasks') t
 where (t.list_id is not null and not exists(select from pg_temp.restore_ids where kind='list' and old_id=t.list_id))
 or (t.next_task_id is not null and not exists(select from pg_temp.restore_ids where kind='task' and old_id=t.next_task_id)))
 then raise exception 'invalid';end if;
 perform set_config('tasks.restoring','yes',true);
 insert into public.tasks(id,user_id,list_id,title,description,due_date,due_time,scheduled_date,scheduled_time,schedule_source,priority,is_urgent,is_important,status,completed_at,
 chain_name,chain_time,checklist,estimated_hours,position,created_at,deleted_at,archived_at,trash_context)
 select m.new_id,u,coalesce(l.new_id,group_id),t.title,t.description,t.due_date,t.due_time,
 case when item ? 'scheduled_date' then t.scheduled_date else t.due_date end,
 case when item ? 'scheduled_date' then t.scheduled_time else t.due_time end,
 case when item ? 'scheduled_date' then t.schedule_source when t.due_date is not null then 'legacy_due' end,
 t.priority,t.is_urgent,t.is_important,t.status,t.completed_at,
 t.chain_name,t.chain_time,t.checklist,t.estimated_hours,t.position,t.created_at,t.deleted_at,t.archived_at,
 case when t.deleted_at is not null then jsonb_build_object('list',coalesce(l.new_id,group_id),'prev',p.new_id,'next',s.new_id) end
 from jsonb_array_elements(payload->'tasks') a(item) cross join lateral jsonb_populate_record(null::public.tasks,item) t
 join pg_temp.restore_ids m on m.kind='task' and m.old_id=t.id
 left join pg_temp.restore_ids l on l.kind='list' and l.old_id=t.list_id
 left join pg_temp.restore_ids p on p.kind='task' and p.old_id=(t.trash_context->>'prev')::uuid
 left join pg_temp.restore_ids s on s.kind='task' and s.old_id=(t.trash_context->>'next')::uuid;
 get diagnostics n=row_count;
 update public.tasks dest set next_task_id=successor.new_id
 from jsonb_populate_recordset(null::public.tasks,payload->'tasks') t
 join pg_temp.restore_ids m on m.kind='task' and m.old_id=t.id
 join pg_temp.restore_ids successor on successor.kind='task' and successor.old_id=t.next_task_id
 where dest.id=m.new_id and dest.user_id=u;
 perform tasks_private.sync_chains(u);
 if v=2 then
   if exists(select from jsonb_populate_recordset(null::public.chain_items,payload->'members') a
    left join pg_temp.restore_ids m on m.kind='task' and m.old_id=a.task_id
    left join public.chain_items i on i.user_id=u and i.task_id=m.new_id where i.position is distinct from a.position)
   then raise exception 'invalid';end if;
   update public.task_chains c set description=old.description
    from jsonb_populate_recordset(null::public.task_chains,payload->'chains') old
    join jsonb_populate_recordset(null::public.chain_items,payload->'members') a on a.chain_id=old.id and a.position=1
    join pg_temp.restore_ids m on m.kind='task' and m.old_id=a.task_id
    join public.chain_items i on i.task_id=m.new_id and i.user_id=u where c.id=i.chain_id and c.user_id=u;
   insert into public.task_events(user_id,task_id,kind,occurred_at,local_day,zone,metadata)
    select u,m.new_id,e.kind,e.occurred_at,e.local_day,e.zone,e.metadata
    from jsonb_populate_recordset(null::public.task_events,payload->'events') e left join pg_temp.restore_ids m on m.kind='task' and m.old_id=e.task_id;
 else
   insert into public.task_events(user_id,task_id,kind,occurred_at,local_day,zone,metadata)
    select u,t.id,'completed',t.completed_at,(t.completed_at at time zone coalesce(p.time_zone,'UTC'))::date,
    coalesce(p.time_zone,'UTC'),'{"inferred":true}' from public.tasks t join pg_temp.restore_ids m on m.kind='task' and m.new_id=t.id
    join public.profiles p on p.id=u where t.status='completed' and t.completed_at is not null;
 end if;
 insert into public.focus_sessions(user_id,task_id,list_id,started_at,ended_at,duration_seconds,note)
  select u,m.new_id,l.new_id,s.started_at,s.ended_at,s.duration_seconds,s.note
  from jsonb_populate_recordset(null::public.focus_sessions,payload->'sessions') s
  left join pg_temp.restore_ids m on m.kind='task' and m.old_id=s.task_id
  left join pg_temp.restore_ids l on l.kind='list' and l.old_id=s.list_id
  where s.ended_at is not null;
 insert into public.task_reminders(user_id,task_id,remind_at,sent,anchor,minutes_before)
  select u,m.new_id,r.remind_at,r.sent or r.remind_at<=now(),coalesce(r.anchor,'absolute'),r.minutes_before
  from jsonb_populate_recordset(null::public.task_reminders,payload->'reminders') r
  join pg_temp.restore_ids m on m.kind='task' and m.old_id=r.task_id;
 get diagnostics inserted_count=row_count;
 if inserted_count<>jsonb_array_length(payload->'reminders') then raise exception 'invalid';end if;
 if payload?'blocks' then
  insert into public.time_blocks(user_id,task_id,kind,starts_at,ends_at,zone)
  select u,m.new_id,b.kind,b.starts_at,b.ends_at,b.zone
  from jsonb_populate_recordset(null::public.time_blocks,payload->'blocks') b
  left join pg_temp.restore_ids m on m.kind='task' and m.old_id=b.task_id
  where (b.task_id is null or m.new_id is not null) and exists(select from pg_timezone_names where name=b.zone);
  get diagnostics inserted_count=row_count;
  if inserted_count is distinct from (payload->'counts'->>'blocks')::int or inserted_count<>jsonb_array_length(payload->'blocks') then raise exception 'invalid';end if;
 end if;
 if payload?'capacity' then
  insert into public.day_capacity(user_id,day,minutes)
  select u,c.day,c.minutes from jsonb_populate_recordset(null::public.day_capacity,payload->'capacity') c
  on conflict do nothing;
 end if;
 return jsonb_build_object('affected',n,'duplicate',false);
end $$;
