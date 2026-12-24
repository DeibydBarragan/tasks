-- Replace single-column links, preserving exactly one PostgREST relationship per pair.
alter table public.task_lists add unique(user_id,id);
alter table public.tasks add unique(user_id,id);
alter table public.tasks
 drop constraint tasks_list_id_fkey, drop constraint tasks_next_task_id_fkey,
 add constraint tasks_list_id_fkey foreign key(user_id,list_id) references public.task_lists(user_id,id) on delete set null(list_id),
 add constraint tasks_next_task_id_fkey foreign key(user_id,next_task_id) references public.tasks(user_id,id) on delete set null(next_task_id);
alter table public.focus_sessions
 drop constraint focus_sessions_list_id_fkey,drop constraint focus_sessions_task_id_fkey,
 add constraint focus_sessions_list_id_fkey foreign key(user_id,list_id) references public.task_lists(user_id,id) on delete set null(list_id),
 add constraint focus_sessions_task_id_fkey foreign key(user_id,task_id) references public.tasks(user_id,id) on delete set null(task_id);
alter table public.task_reminders drop constraint task_reminders_task_id_fkey,
 add constraint task_reminders_task_id_fkey foreign key(user_id,task_id) references public.tasks(user_id,id) on delete cascade;

alter table public.profiles add column time_zone text;
update public.profiles set time_zone=notify_tz where notify_tz in(select name from pg_timezone_names);
create function tasks_private.profile_zone() returns trigger language plpgsql set search_path='' as $$
begin
 if new.time_zone is not null and not exists(select from pg_timezone_names where name=new.time_zone) then raise exception 'Invalid timezone';end if;
 if new.time_zone is not null then new.notify_tz:=new.time_zone;end if;
 return new;
end $$;
create trigger profile_timezone before insert or update of time_zone,notify_tz on public.profiles for each row execute function tasks_private.profile_zone();

create table public.task_events(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users on delete cascade,
 task_id uuid,kind text not null check(kind in ('created','completed','reopened','postponed','deleted','restored')),
 occurred_at timestamptz not null,
 local_day date not null,zone text not null,
 operation_id uuid not null default gen_random_uuid(),metadata jsonb not null default '{}',
 unique(user_id,operation_id),
 foreign key(user_id,task_id) references public.tasks(user_id,id) on delete set null(task_id)
);
create index event_day on public.task_events(user_id,local_day) where kind='completed';
alter table public.task_events enable row level security;
revoke all on public.task_events from anon,authenticated,public;
grant select on public.task_events to authenticated;
create policy own_events on public.task_events for select using(user_id=auth.uid());

insert into public.task_events(user_id,task_id,kind,occurred_at,local_day,zone,metadata)
select t.user_id,t.id,v.kind,v.instant,(v.instant at time zone coalesce(p.time_zone,'UTC'))::date,
 coalesce(p.time_zone,'UTC'),'{"inferred":true}'
from public.tasks t left join public.profiles p on p.id=t.user_id
cross join lateral (values('created',t.created_at),('completed',t.completed_at)) v(kind,instant)
where v.instant is not null and (v.kind='created' or status='completed');

alter table public.tasks add column deleted_at timestamptz,add column archived_at timestamptz;
alter table public.task_lists add column archived_at timestamptz;
create index task_active on public.tasks(user_id,status,due_date) where deleted_at is null and archived_at is null;
create function tasks_private.log_task() returns trigger language plpgsql security definer set search_path='' as $$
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
 elsif new.due_date>old.due_date then event:='postponed';
 else return new;end if;
 select time_zone into tz from public.profiles where id=new.user_id;
 tz:=coalesce(tz,'UTC');
 insert into public.task_events(user_id,task_id,kind,occurred_at,local_day,zone)
 values(new.user_id,new.id,event,stamp,(stamp at time zone tz)::date,tz);
 return new;
end $$;
create trigger log_task after insert or update of status,due_date,deleted_at on public.tasks for each row execute function tasks_private.log_task();

create or replace function public.activity_days() returns jsonb language sql stable as $$
 select jsonb_build_object('today',(now() at time zone coalesce((select time_zone from public.profiles where id=auth.uid()),'UTC'))::date,
 'dates',coalesce((select jsonb_agg(distinct local_day) from public.task_events where user_id=auth.uid() and kind='completed'),'[]'))
$$;
