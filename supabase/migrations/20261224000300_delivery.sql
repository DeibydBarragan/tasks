-- Private outbox. Never store subscription keys or message text here.
create table tasks_private.deliveries(
 id uuid primary key default gen_random_uuid(),
 device uuid not null references public.push_subscriptions on delete cascade,
 reminder uuid references public.task_reminders on delete cascade,
 summary_day date,
 state text not null default 'pending' check(state in ('pending','sent','dead')),
 attempts int not null default 0,
 available_at timestamptz not null default now(),
 lease uuid,
 check ((reminder is null)<>(summary_day is null)),
 unique(device,reminder), unique(device,summary_day)
);
create index delivery_ready on tasks_private.deliveries(available_at,id) where state='pending';
create table tasks_private.summaries(
 user_id uuid references auth.users on delete cascade,day date,primary key(user_id,day)
);
create view tasks_private.recipients as
 select s.id device,s.user_id,p.notify_overdue,p.notify_reminders,
 local_time::date as day,local_time::time local_clock,
 case when quiet_start is null or quiet_end is null then false
 when quiet_start<=quiet_end then hh>=quiet_start and hh<quiet_end
 else hh>=quiet_start or hh<quiet_end end quiet
 from public.push_subscriptions s join public.profiles p on p.id=s.user_id
 left join pg_timezone_names z on z.name=p.notify_tz
 cross join lateral (select now() at time zone coalesce(z.name,'UTC') local_time) a
 cross join lateral (select to_char(local_time,'HH24:MI') hh) b;

create function public.queue_notifications() returns void language plpgsql security definer
set search_path=tasks_private,public,pg_temp as $$
begin
 delete from export_chunks where expires_at<=now();
 delete from deliveries where summary_day<current_date-2 or (state='sent' and available_at<now()-interval '30 days');
 delete from summaries where day<current_date-2;
 insert into deliveries(device,reminder)
 select p.device,r.id from task_reminders r join recipients p on p.user_id=r.user_id
 join tasks t on t.id=r.task_id and t.user_id=r.user_id
 where t.status='pending' and not r.sent and r.remind_at<=now() and p.notify_reminders
 on conflict do nothing;
 with daily as (
 insert into summaries(user_id,day)
 select distinct p.user_id,p.day from recipients p where local_clock>=time '08:00' and notify_overdue and not quiet
 and exists(select from tasks where user_id=p.user_id and due_date<p.day and status='pending')
 on conflict do nothing returning *
 )
 insert into deliveries(device,summary_day)
 select s.id,d.day from daily d join push_subscriptions s using(user_id) on conflict do nothing;
end $$;

create function public.claim_notifications(batch int default 20) returns jsonb language sql security definer
set search_path=tasks_private,public,pg_temp as $$
with candidates as (
 select d.id from deliveries d join recipients p on p.device=d.device
 left join task_reminders r on r.id=d.reminder and r.user_id=p.user_id
 left join tasks t on t.id=r.task_id and t.user_id=p.user_id
 where d.state='pending' and d.available_at<=now() and not p.quiet and
 ((p.notify_overdue and d.summary_day=p.day and exists(select from tasks where user_id=p.user_id and due_date<p.day and status='pending'))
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
 (select count(*) from tasks where user_id=s.user_id and due_date<d.summary_day and status='pending') end)),'[]')
 from claimed d join push_subscriptions s on s.id=d.device
 left join task_reminders r on r.id=d.reminder left join tasks t on t.id=r.task_id
$$;

create function public.finish_notification(job uuid,ticket uuid,outcome text) returns boolean language plpgsql security definer
set search_path=tasks_private,public,pg_temp as $$
declare d deliveries;
begin
 select * into d from deliveries where id=job and lease=ticket and state='pending' for update;
 if not found then return false; end if;
 if outcome='gone' then delete from push_subscriptions where id=d.device;return true; end if;
 if outcome='sent' and d.reminder is not null then update task_reminders set sent=true where id=d.reminder; end if;
 update deliveries set lease=null,state=case when outcome='sent' then 'sent'
 when outcome='retry' and attempts<5 then 'pending' else 'dead' end,
 available_at=now()+interval '5 minutes'*power(2,least(attempts-1,5)) where id=job;
 return true;
end $$;
revoke all on function public.queue_notifications,public.claim_notifications,public.finish_notification from public,anon,authenticated;
grant execute on function public.queue_notifications,public.claim_notifications,public.finish_notification to service_role;
