alter table public.task_reminders
 add column anchor text not null default 'absolute',
 add column minutes_before integer,
 add constraint reminder_anchor_valid check (
 (anchor='absolute' and minutes_before is null) or
 (anchor in ('schedule','deadline') and minutes_before is not null and minutes_before between 0 and 525600));

create or replace function public.read_reminders(task uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'sent',sent,'remind_at',remind_at,
  'anchor',anchor,'minutes_before',minutes_before) order by remind_at),'[]')
 from public.task_reminders where user_id=auth.uid() and task_id=task
$$;

create function tasks_private.reminder_instant(t public.tasks, reference_kind text, lead_minutes int)
returns timestamptz language sql stable set search_path='' as $$
 select (case reference_kind
   when 'schedule' then t.scheduled_date+coalesce(t.scheduled_time::time,time '09:00')
   when 'deadline' then t.due_date+coalesce(t.due_time::time,time '23:59')
 end at time zone coalesce((select time_zone from public.profiles where id=t.user_id),'UTC'))
 - make_interval(mins=>lead_minutes)
$$;

-- Direct date changes (including bulk planning) also move pending relative alerts.
create function tasks_private.shift_reminders() returns trigger language plpgsql set search_path='' as $$
begin
 update public.task_reminders r set remind_at=tasks_private.reminder_instant(new,r.anchor,r.minutes_before)
 where r.task_id=new.id and r.user_id=new.user_id and not r.sent and (
 (r.anchor='schedule' and new.scheduled_date is not null and
  (new.scheduled_date,new.scheduled_time) is distinct from (old.scheduled_date,old.scheduled_time)) or
 (r.anchor='deadline' and new.due_date is not null and
  (new.due_date,new.due_time) is distinct from (old.due_date,old.due_time)));
 update public.task_reminders r set anchor='absolute',minutes_before=null
 where r.task_id=new.id and r.user_id=new.user_id and not r.sent and
 ((r.anchor='schedule' and new.scheduled_date is null) or (r.anchor='deadline' and new.due_date is null));
 return new;
end $$;
create trigger adjust_alerts after update of scheduled_date,scheduled_time,due_date,due_time on public.tasks
 for each row execute function tasks_private.shift_reminders();

create or replace function tasks_private.task_change(op text, args jsonb)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
 u uuid:=auth.uid(); src uuid:=(args->>'id')::uuid; dst uuid:=(args->>'target')::uuid;
 reference_kind text; lead_minutes int; saved tasks;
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
     update tasks set scheduled_date=(args->>'today')::date,scheduled_time=null,schedule_source='manual',updated_at=stamp
       where user_id=u and status='pending' and deleted_at is null and archived_at is null
       and (due_date<(args->>'today')::date or
         (due_date=(args->>'today')::date and due_time is not null and
          due_date+due_time::time < stamp at time zone coalesce((select time_zone from public.profiles where id=u),'UTC')))
       and scheduled_date is distinct from (args->>'today')::date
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
     scheduled_date=case when args->'task'?'scheduled_date' then input.scheduled_date else s.scheduled_date end,
     scheduled_time=case when args->'task'?'scheduled_date' then input.scheduled_time else s.scheduled_time end,
     schedule_source=case when not (args->'task'?'scheduled_date') then s.schedule_source
       when input.scheduled_date is null then null
       when (input.scheduled_date,input.scheduled_time) is distinct from (s.scheduled_date,s.scheduled_time) then 'manual'
       else s.schedule_source end,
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
     select * into strict saved from tasks where id=src and user_id=u;
     for r in select value from jsonb_array_elements(args->'reminders') loop
       rid:=(r->>'id')::uuid; reference_kind:=coalesce(r->>'anchor','absolute');
       lead_minutes:=(r->>'minutes_before')::int;
       at_time:=case when reference_kind='absolute' then (r->>'at')::timestamptz
         else tasks_private.reminder_instant(saved,reference_kind,lead_minutes) end;
       if rid is not null then
         select * into strict original from task_reminders where id=rid and task_id=src and user_id=u for update;
         if rid=any(seen) then raise exception 'conflict'; end if;
         if original.sent and original.remind_at=(r->>'at')::timestamptz then
           at_time:=original.remind_at;
         elsif (original.remind_at,original.anchor,original.minutes_before) is distinct from
               (at_time,reference_kind,lead_minutes) then rid:=null; end if;
       end if;
       if rid is null then
         if at_time is null or at_time<=stamp then raise exception 'invalid'; end if;
         insert into task_reminders(user_id,task_id,remind_at,anchor,minutes_before) values(u,src,at_time,reference_kind,lead_minutes) returning id into rid;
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
 return jsonb_build_object('affected',n,'duplicate',false);
end $$;

create or replace function tasks_private.log_task() returns trigger language plpgsql security definer set search_path='' as $$
declare tz text; event text; stamp timestamptz:=clock_timestamp();
begin
 if current_setting('tasks.restoring',true)='yes' then return new;end if;
 if tg_op='INSERT' then
   event:='created';stamp:=coalesce(new.created_at,stamp);
   if new.status='completed' and new.completed_at is not null then
     select coalesce(time_zone,'UTC') into tz from public.profiles where id=new.user_id;
     tz:=coalesce(tz,'UTC');
     insert into public.task_events(user_id,task_id,kind,occurred_at,local_day,zone)
      values(new.user_id,new.id,'completed',new.completed_at,(new.completed_at at time zone tz)::date,tz);
   end if;
 elsif new.deleted_at is distinct from old.deleted_at then event:=case when new.deleted_at is null then 'restored' else 'deleted' end;
 elsif new.status<>old.status then
  event:=case when new.status='completed' then 'completed' else 'reopened' end;
  stamp:=coalesce(new.completed_at,stamp);
 elsif new.scheduled_date>old.scheduled_date or new.due_date>old.due_date then event:='postponed';
 else return new;end if;
 select time_zone into tz from public.profiles where id=new.user_id;
 tz:=coalesce(tz,'UTC');
 insert into public.task_events(user_id,task_id,kind,occurred_at,local_day,zone)
 values(new.user_id,new.id,event,stamp,(stamp at time zone tz)::date,tz);
 return new;
end $$;
drop trigger log_task on public.tasks;
create trigger log_task after insert or update of status,due_date,scheduled_date,deleted_at on public.tasks for each row execute function tasks_private.log_task();
