create or replace function public.prepare_export() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); ticket uuid:=gen_random_uuid(); payload jsonb; body text; n int; counts jsonb;
begin
 if u is null then raise exception 'auth'; end if;
 delete from public.export_chunks where expires_at<=now();
 select jsonb_build_object(
 'app','tasks','version',2,'backup_id',ticket,'exportedAt',statement_timestamp(),
 'preferences',(select jsonb_build_object('name',name,'notify_overdue',notify_overdue,'notify_reminders',notify_reminders,
 'quiet_start',quiet_start,'quiet_end',quiet_end,'notify_tz',notify_tz,'time_zone',time_zone,'trash_days',trash_days) from public.profiles where id=u),
 'lists',coalesce((select jsonb_agg(l order by id) from public.task_lists l where user_id=u),'[]'),
 'tasks',coalesce((select jsonb_agg(t order by id) from public.tasks t where user_id=u),'[]'),
 'sessions',coalesce((select jsonb_agg(s order by id) from public.focus_sessions s where user_id=u),'[]'),
 'events',coalesce((select jsonb_agg(e order by id) from public.task_events e where user_id=u),'[]'),
 'chains',coalesce((select jsonb_agg(c order by id) from public.task_chains c where user_id=u),'[]'),
 'members',coalesce((select jsonb_agg(i order by chain_id,position) from public.chain_items i where user_id=u),'[]'),
 'reminders',coalesce((select jsonb_agg(r order by id) from public.task_reminders r where user_id=u),'[]')
 ) into payload;
 select jsonb_object_agg(key,jsonb_array_length(value)) into counts from jsonb_each(payload) where jsonb_typeof(value)='array';
 body:=(payload||jsonb_build_object('counts',counts))::text;
 insert into public.export_chunks(owner_id,token,part,content)
 select u,ticket,i,substring(body from 1+i*64000 for 64000) from generate_series(0,(length(body)-1)/64000) i;
 get diagnostics n=row_count;
 return jsonb_build_object('token',ticket,'parts',n,'counts',counts);
end $$;
revoke execute on function public.prepare_export from public,anon;
grant execute on function public.prepare_export to authenticated;

create table tasks_private.imports(
 user_id uuid references auth.users on delete cascade, backup_id text, imported_at timestamptz default now(),
 primary key(user_id,backup_id)
);

create function public.recovery_page(after_id uuid default null) returns jsonb language sql stable as $$
select jsonb_build_object(
 'trash',coalesce((select jsonb_agg(t order by id) from (
 select id,title,deleted_at from public.tasks where user_id=auth.uid() and deleted_at is not null
 and (after_id is null or id>after_id) order by id limit 50)t),'[]'),
 'total',(select count(*) from public.tasks where user_id=auth.uid() and deleted_at is not null),
 'archives',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from public.task_lists where user_id=auth.uid() and archived_at is not null),'[]')
)
$$;

-- All references are resolved in the temporary mapping, never against existing task IDs.
create function public.restore_backup(payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
 insert into public.tasks(id,user_id,list_id,title,description,due_date,due_time,priority,is_urgent,is_important,status,completed_at,
 chain_name,chain_time,checklist,estimated_hours,position,created_at,deleted_at,archived_at,trash_context)
 select m.new_id,u,coalesce(l.new_id,group_id),t.title,t.description,t.due_date,t.due_time,t.priority,t.is_urgent,t.is_important,t.status,t.completed_at,
 t.chain_name,t.chain_time,t.checklist,t.estimated_hours,t.position,t.created_at,t.deleted_at,t.archived_at,
 case when t.deleted_at is not null then jsonb_build_object('list',coalesce(l.new_id,group_id),'prev',p.new_id,'next',s.new_id) end
 from jsonb_populate_recordset(null::public.tasks,payload->'tasks') t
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
 insert into public.task_reminders(user_id,task_id,remind_at,sent)
  select u,m.new_id,r.remind_at,r.sent or r.remind_at<=now()
  from jsonb_populate_recordset(null::public.task_reminders,payload->'reminders') r
  join pg_temp.restore_ids m on m.kind='task' and m.old_id=r.task_id;
 get diagnostics inserted_count=row_count;
 if inserted_count<>jsonb_array_length(payload->'reminders') then raise exception 'invalid';end if;
 return jsonb_build_object('affected',n,'duplicate',false);
end $$;
revoke execute on function public.restore_backup from public,anon;
grant execute on function public.restore_backup to authenticated;
