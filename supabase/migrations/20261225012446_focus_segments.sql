-- Historical sessions passed focus_consistent. Refuse discrepancies before backfilling.
do $$ begin
 if exists(select from public.focus_sessions where ended_at is not null and
   duration_seconds is distinct from floor(extract(epoch from ended_at-started_at)))
 then raise exception 'Review inconsistent focus durations before migrating'; end if;
end $$;

alter table public.focus_sessions
 add column segments jsonb,
 add column mode text not null default 'clock' check(mode in ('clock','25/5','50/10','countdown','estimate')),
 add column goal_seconds int check(goal_seconds between 1 and 3596400),
 add column phase_ends timestamptz,
 add column remaining_seconds int check(remaining_seconds>=0),
 add column warning_minutes int not null default 120 check(warning_minutes between 1 and 1440);
update public.focus_sessions set segments=jsonb_build_array(
 jsonb_build_object('kind','work','start',started_at,'end',ended_at));
alter table public.focus_sessions alter column segments set not null;

-- Durations are the sum of whole work seconds. A pause is still part of one open session.
create function tasks_private.work_seconds(parts jsonb) returns int language sql stable set search_path='' as $$
 select coalesce(sum(floor(extract(epoch from (p->>'end')::timestamptz-(p->>'start')::timestamptz))),0)::int
 from jsonb_array_elements(parts) p where p->>'kind'='work'
$$;

create function tasks_private.next_part(parts jsonb,instant timestamptz,next_kind text)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_set(parts,'{-1,end}',to_jsonb(instant)) ||
 case when next_kind is null then '[]'::jsonb
 else jsonb_build_array(jsonb_build_object('kind',next_kind,'start',instant,'end',null)) end
$$;

create function tasks_private.validate_parts() returns trigger language plpgsql set search_path='' as $$
declare p jsonb; a timestamptz; b timestamptz; prev timestamptz; i int:=0; n int;
begin
 if new.segments is null then
  new.segments:=jsonb_build_array(jsonb_build_object('kind','work','start',new.started_at,'end',new.ended_at));
 elsif tg_op='UPDATE' and old.ended_at is null and new.ended_at is not null and new.segments=old.segments then
  if old.phase_ends is not null and old.phase_ends<new.ended_at then
   new.segments:=tasks_private.next_part(new.segments,old.phase_ends,'ready');
  end if;
  new.segments:=tasks_private.next_part(new.segments,new.ended_at,null);
  new.duration_seconds:=tasks_private.work_seconds(new.segments);
  new.phase_ends:=null; new.remaining_seconds:=null;
 end if;
 if jsonb_typeof(new.segments)<>'array' then raise exception 'focus_consistent';end if;
 n:=jsonb_array_length(new.segments);
 if n<1 then raise exception 'focus_consistent';end if;
 for p in select value from jsonb_array_elements(new.segments) loop
  i:=i+1; a:=(p->>'start')::timestamptz; b:=(p->>'end')::timestamptz;
  if coalesce(p->>'kind','') not in ('work','pause','break','ready') or a is null or not isfinite(a)
   or (b is not null and (b<a or not isfinite(b))) or (i=1 and a<>new.started_at)
   or (i>1 and a is distinct from prev) or (i<n and b is null)
   or (i=n and b is distinct from new.ended_at) then raise exception 'focus_consistent';end if;
  prev:=b;
 end loop;
 if new.ended_at is not null and new.duration_seconds is distinct from tasks_private.work_seconds(new.segments)
 then raise exception 'focus_consistent';end if;
 return new;
end $$;
create trigger focus_validate before insert or update on public.focus_sessions for each row execute function tasks_private.validate_parts();
alter table public.focus_sessions drop constraint focus_consistent,
 add constraint focus_consistent check((ended_at is null and duration_seconds is null) or
 (ended_at>=started_at and ended_at is not null and duration_seconds is not null and duration_seconds>=0));

create table tasks_private.focus_history(
 user_id uuid not null references auth.users on delete cascade, session_id uuid not null,
 changed_at timestamptz not null default clock_timestamp(), action text not null,
 prior jsonb not null
);
create index history_by_session on tasks_private.focus_history(user_id,session_id);
create function tasks_private.audit_focus() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from auth.users where id=old.user_id) then
  insert into tasks_private.focus_history values(old.user_id,old.id,clock_timestamp(),tg_op,to_jsonb(old));
 end if;
 return null;
end $$;
create trigger focus_audit after update or delete on public.focus_sessions for each row execute function tasks_private.audit_focus();

create function public.focus_control(command text,payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); s public.focus_sessions; answer jsonb; stamp timestamptz; deadline timestamptz;
 cut timestamptz; left_parts jsonb; right_parts jsonb; phase text; next_kind text; seconds int; remaining int; chosen text; parts jsonb; ref uuid; assigned uuid;
begin
 if u is null then raise exception 'auth';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,1));
 if command='start' then
  ref:=(payload->>'task_id')::uuid; chosen:=coalesce(payload->>'mode','clock');
  seconds:=case chosen when '25/5' then 1500 when '50/10' then 3000
   when 'countdown' then (payload->>'minutes')::int*60
   when 'estimate' then (select round(estimated_hours*3600)::int from public.tasks where user_id=u and id=ref) end;
  if chosen<>'clock' and coalesce(seconds,0)<=0 then raise exception 'invalid';end if;
  answer:=public.focus_transition('start',ref);
  if (answer->>'affected')::int=0 then return answer;end if;
  update public.focus_sessions set mode=chosen,goal_seconds=seconds,phase_ends=started_at+make_interval(secs=>seconds),
   warning_minutes=coalesce((payload->>'warning')::int,120)
  where user_id=u and id=(answer->'row'->>'id')::uuid returning * into strict s;
  return jsonb_build_object('row',s,'affected',1);
 end if;
 select * into s from public.focus_sessions where user_id=u and id=(payload->>'id')::uuid for update;
 if not found or s.revision is distinct from (payload->>'revision')::bigint then raise exception 'conflict';end if;
 if command='split' then
  cut:=(payload->>'at')::timestamptz;
  if cut is null or s.ended_at is null or cut<=s.started_at or cut>=s.ended_at then raise exception 'invalid';end if;
  select jsonb_agg(case when (p->>'end')::timestamptz>cut then jsonb_set(p,'{end}',to_jsonb(cut)) else p end order by i)
   into left_parts from jsonb_array_elements(s.segments) with ordinality a(p,i) where (p->>'start')::timestamptz<cut;
  select jsonb_agg(case when (p->>'start')::timestamptz<cut then jsonb_set(p,'{start}',to_jsonb(cut)) else p end order by i)
   into right_parts from jsonb_array_elements(s.segments) with ordinality a(p,i) where (p->>'end')::timestamptz>cut;
  insert into public.focus_sessions(user_id,task_id,list_id,started_at,ended_at,note,segments,duration_seconds)
   values(u,s.task_id,s.list_id,cut,s.ended_at,s.note,right_parts,tasks_private.work_seconds(right_parts));
  update public.focus_sessions set ended_at=cut,segments=left_parts,duration_seconds=tasks_private.work_seconds(left_parts)
   where user_id=u and id=s.id returning * into strict s;
  return jsonb_build_object('row',s,'affected',2);
 end if;
 if command='edit' then
  if s.ended_at is null or length(payload->>'note')>500 then raise exception 'invalid';end if;
  ref:=(payload->>'task_id')::uuid;
  if ref is not null then
    select list_id into strict assigned from public.tasks where user_id=u and id=ref;
  end if;
  parts:=payload->'segments';
  if jsonb_typeof(parts) is distinct from 'array' or jsonb_array_length(parts)=0 then raise exception 'invalid';end if;
  update public.focus_sessions set task_id=ref,list_id=assigned,note=nullif(trim(payload->>'note'),''),
    segments=parts,started_at=(parts->0->>'start')::timestamptz,ended_at=(parts->-1->>'end')::timestamptz,
    duration_seconds=tasks_private.work_seconds(parts)
   where id=s.id and user_id=u returning * into strict s;
  return jsonb_build_object('row',s,'affected',1);
 end if;
 if s.ended_at is not null then raise exception 'conflict'; end if;
 phase:=s.segments->-1->>'kind'; stamp:=clock_timestamp(); parts:=s.segments;
 if command='tick' then
  if s.phase_ends is null or s.phase_ends>stamp then return jsonb_build_object('row',s,'affected',0);end if;
  stamp:=s.phase_ends;
  if phase='work' and s.mode in ('25/5','50/10') then
   next_kind:='break';deadline:=stamp+case when s.mode='25/5' then interval '5 minutes' else interval '10 minutes' end;
   if deadline<=clock_timestamp() then
     parts:=tasks_private.next_part(parts,stamp,'break');stamp:=deadline;deadline:=null;next_kind:='ready';
   end if;
  else next_kind:='ready';end if;
 elsif command='pause' and phase in ('work','break') and (s.phase_ends is null or s.phase_ends>stamp) then
  next_kind:='pause';remaining:=ceil(extract(epoch from s.phase_ends-stamp))::int;
 elsif command='resume' and phase='pause' then
  next_kind:=parts->-2->>'kind';deadline:=stamp+make_interval(secs=>s.remaining_seconds);
 elsif command='continue' and phase in ('ready','break') then
  next_kind:='work';deadline:=stamp+make_interval(secs=>s.goal_seconds);
 elsif command='finish' and phase='work' then
  if s.phase_ends is not null and s.phase_ends<stamp then stamp:=s.phase_ends;end if;
  if s.mode in ('25/5','50/10') then
   next_kind:='break';deadline:=stamp+case when s.mode='25/5' then interval '5 minutes' else interval '10 minutes' end;
  else next_kind:='ready';end if;
 else raise exception 'conflict';end if;
 update public.focus_sessions set segments=tasks_private.next_part(parts,stamp,next_kind),phase_ends=deadline,
 remaining_seconds=remaining where user_id=u and id=s.id returning * into strict s;
 return jsonb_build_object('row',s,'affected',1);
end $$;
revoke execute on function public.focus_control(text,jsonb) from public,anon;
grant execute on function public.focus_control(text,jsonb) to authenticated;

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
 insert into public.focus_sessions(user_id,task_id,list_id,started_at,ended_at,duration_seconds,note,segments,mode,goal_seconds,warning_minutes)
  select u,m.new_id,l.new_id,s.started_at,s.ended_at,s.duration_seconds,s.note,s.segments,coalesce(s.mode,'clock'),s.goal_seconds,coalesce(s.warning_minutes,120)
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
