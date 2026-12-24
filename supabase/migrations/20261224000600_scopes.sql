create view tasks_private.active_tasks with (security_invoker=true) as
 select * from public.tasks where deleted_at is null and archived_at is null;
grant select on tasks_private.active_tasks to authenticated;

create or replace function public.task_page(filters jsonb, cursor_key jsonb default null, page_size int default 100)
returns jsonb language sql stable set search_path=public,pg_temp as $$
with recursive base as (
 select t.*, jsonb_build_array(status='completed') ||
 case filters->>'sort'
 when 'due_date' then jsonb_build_array(due_date is null,due_date,coalesce(due_time,''),case when due_date is null then -floor(extract(epoch from created_at)*1000000) else position end)
 when 'title' then jsonb_build_array(lower(title),position)
 when 'priority' then jsonb_build_array(priority,position,-floor(extract(epoch from created_at)*1000000))
 when 'manual' then jsonb_build_array(position,-floor(extract(epoch from created_at)*1000000))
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


create or replace function public.queue_notifications() returns void language plpgsql security definer
set search_path=tasks_private,public,pg_temp as $$
begin
 delete from export_chunks where expires_at<=now();
 delete from deliveries where summary_day<current_date-2 or (state='sent' and available_at<now()-interval '30 days');
 delete from summaries where day<current_date-2;
 insert into deliveries(device,reminder)
 select p.device,r.id from task_reminders r join recipients p on p.user_id=r.user_id
 join tasks_private.active_tasks t on t.id=r.task_id and t.user_id=r.user_id
 where t.status='pending' and not r.sent and r.remind_at<=now() and p.notify_reminders
 on conflict do nothing;
 with daily as (
 insert into summaries(user_id,day)
 select distinct p.user_id,p.day from recipients p where local_clock>=time '08:00' and notify_overdue and not quiet
 and exists(select from tasks_private.active_tasks where user_id=p.user_id and due_date<p.day and status='pending')
 on conflict do nothing returning *
 )
 insert into deliveries(device,summary_day)
 select s.id,d.day from daily d join push_subscriptions s using(user_id) on conflict do nothing;
end $$;

create or replace function public.claim_notifications(batch int default 20) returns jsonb language sql security definer
set search_path=tasks_private,public,pg_temp as $$
with candidates as (
 select d.id from deliveries d join recipients p on p.device=d.device
 left join task_reminders r on r.id=d.reminder and r.user_id=p.user_id
 left join tasks_private.active_tasks t on t.id=r.task_id and t.user_id=p.user_id
 where d.state='pending' and d.available_at<=now() and not p.quiet and
 ((p.notify_overdue and d.summary_day=p.day and exists(select from tasks_private.active_tasks where user_id=p.user_id and due_date<p.day and status='pending'))
 or (p.notify_reminders and r.remind_at<=now() and t.status='pending'))
 order by d.available_at,d.id limit greatest(1,least(batch,100)) for update of d skip locked
), claimed as (
 update deliveries set lease=gen_random_uuid(),available_at=now()+interval '2 minutes',attempts=attempts+1
 where id in(select id from candidates) returning *
)
select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'lease',d.lease,'attempts',attempts,
 'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'title',t.title,'reminder',d.reminder,
 'day',d.summary_day,'due',r.remind_at,
 'total',case when d.summary_day is not null then
 (select count(*) from tasks_private.active_tasks where user_id=s.user_id and due_date<d.summary_day and status='pending') end)),'[]')
 from claimed d join push_subscriptions s on s.id=d.device
 left join task_reminders r on r.id=d.reminder left join tasks_private.active_tasks t on t.id=r.task_id
$$;
