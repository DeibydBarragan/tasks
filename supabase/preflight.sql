-- Read-only diagnostics. Run on an authorized copy before applying the integrity migration.
select user_id,id,started_at,ended_at,duration_seconds
from public.focus_sessions
where (ended_at is null and duration_seconds is not null)
 or (ended_at is not null and (ended_at<started_at or duration_seconds is distinct from
  case when to_jsonb(focus_sessions)?'segments' then
   (select coalesce(sum(floor(extract(epoch from (p->>'end')::timestamptz-(p->>'start')::timestamptz))),0)
    from jsonb_array_elements(to_jsonb(focus_sessions)->'segments') p where p->>'kind'='work')
  else floor(extract(epoch from ended_at-started_at)) end))
 or (ended_at is null and user_id in (select user_id from public.focus_sessions where ended_at is null group by user_id having count(*)>1));

select user_id,next_task_id,count(*) as predecessors from public.tasks
where next_task_id is not null group by user_id,next_task_id having count(*)>1;

select t.id from public.tasks t join public.tasks n on t.next_task_id=n.id where t.user_id<>n.user_id;
select t.id from public.tasks t join public.task_lists l on t.list_id=l.id where t.user_id<>l.user_id;
select s.id from public.focus_sessions s join public.tasks t on s.task_id=t.id where s.user_id<>t.user_id;
select s.id from public.focus_sessions s join public.task_lists l on s.list_id=l.id where s.user_id<>l.user_id;
select r.id from public.task_reminders r join public.tasks t on r.task_id=t.id where r.user_id<>t.user_id;
with recursive reachable as (
 select t.id,t.next_task_id from public.tasks t where t.next_task_id is not null
 and not exists(select from public.tasks p where p.user_id=t.user_id and p.next_task_id=t.id)
 union
 select t.id,t.next_task_id from public.tasks t join reachable r on t.id=r.next_task_id
)
select id as cycle_candidate from public.tasks t where next_task_id is not null and not exists(select from reachable r where r.id=t.id);

-- Review legacy deadlines before enabling independent schedules. Never infer an absent date.
select id as invalid_deadline from public.tasks where due_time is not null
 and (due_date is null or due_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
