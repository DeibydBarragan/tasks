create function public.read_reminders(task uuid) returns jsonb language sql stable as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'sent',sent,'remind_at',remind_at) order by remind_at),'[]')
 from public.task_reminders where user_id=auth.uid() and task_id=task
$$;

create function public.order_keys(ids uuid[]) returns jsonb language sql stable as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'status',status,'due_date',due_date,
 'due_time',due_time,'priority',priority,'created_at',created_at) order by ord),'[]')
 from unnest(ids) with ordinality a(k,ord) join public.tasks on id=k and user_id=auth.uid()
$$;

create function public.activity_days() returns jsonb language sql stable as $$
 with zone as (select coalesce((select notify_tz from public.profiles where id=auth.uid()
 and notify_tz in (select name from pg_timezone_names)),'UTC') tz)
 select jsonb_build_object('today',(now() at time zone tz)::date,'dates',
   (select coalesce(jsonb_agg(distinct (completed_at at time zone tz)::date),'[]')
   from public.tasks where user_id=auth.uid() and status='completed' and completed_at is not null))
 from zone
$$;

-- Array keys have fixed length per sort, explicit null ordering and a unique final component.
create function public.task_page(filters jsonb, cursor_key jsonb default null, page_size int default 100)
returns jsonb language sql stable set search_path=public,pg_temp as $$
with recursive base as (
 select t.*, jsonb_build_array(status='completed') ||
 case filters->>'sort'
 when 'due_date' then jsonb_build_array(due_date is null,due_date,coalesce(due_time,''),case when due_date is null then -floor(extract(epoch from created_at)*1000000) else position end)
 when 'title' then jsonb_build_array(lower(title),position)
 when 'priority' then jsonb_build_array(priority,position,-floor(extract(epoch from created_at)*1000000))
 when 'manual' then jsonb_build_array(position,-floor(extract(epoch from created_at)*1000000))
 else jsonb_build_array(created_at is null,-floor(extract(epoch from created_at)*1000000)) end || jsonb_build_array(id) as k
 from tasks t where user_id=auth.uid()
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
 select t.id,t.next_task_id from related r join tasks t on (t.id=r.next_task_id or t.next_task_id=r.id)
 where user_id=auth.uid()
)
select jsonb_build_object(
 'items',coalesce((select jsonb_agg(to_jsonb(p)-'k' order by k) from page p),'[]'),
 'context',coalesce((select jsonb_agg(t) from tasks t join related using(id) where t.user_id=auth.uid() and t.id not in (select id from page)),'[]'),
 'cursor',(select k from page order by k desc limit 1),
 'total',(select count(*) from base),'pending',(select count(*) from base where status='pending'),
 'completed',(select count(*) from tasks where user_id=auth.uid() and status='completed'),
 'counts',(select jsonb_object_agg(bucket,n) from (select coalesce(list_id::text,'none') bucket,count(*) n from tasks where user_id=auth.uid() and status='pending' group by 1) c)
)
$$;

-- Single statement snapshot. Chunks are only readable by their owner, and expire even if a download is interrupted.
create table public.export_chunks(
 owner_id uuid not null references auth.users on delete cascade,
 token uuid not null, part int not null, content text not null,
 expires_at timestamptz not null default now()+interval '15 minutes',
 primary key(owner_id,token,part)
);
alter table public.export_chunks enable row level security;
revoke all on public.export_chunks from public,anon,authenticated;
grant select,delete on public.export_chunks to authenticated;
create policy read_own_snapshot on public.export_chunks for select using(owner_id=auth.uid() and expires_at>now());
create policy remove_own_snapshot on public.export_chunks for delete using(owner_id=auth.uid());
create function public.prepare_export() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); ticket uuid:=gen_random_uuid(); payload jsonb; body text; n int; counts jsonb;
begin
 if u is null then raise exception 'auth'; end if;
 delete from public.export_chunks where expires_at<=now();
 select jsonb_build_object(
 'app','tasks','version',1,'exportedAt',statement_timestamp(),
 'preferences',(select jsonb_build_object('name',name,'notify_overdue',notify_overdue,'notify_reminders',notify_reminders,
 'quiet_start',quiet_start,'quiet_end',quiet_end,'notify_tz',notify_tz) from public.profiles where id=u),
 'lists',coalesce((select jsonb_agg(l order by id) from public.task_lists l where user_id=u),'[]'),
 'tasks',coalesce((select jsonb_agg(t order by id) from public.tasks t where user_id=u),'[]'),
 'sessions',coalesce((select jsonb_agg(s order by id) from public.focus_sessions s where user_id=u),'[]'),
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
