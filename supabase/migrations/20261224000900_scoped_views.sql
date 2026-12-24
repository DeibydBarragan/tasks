create or replace function public.task_page(filters jsonb, cursor_key jsonb default null, page_size int default 100)
returns jsonb language sql stable set search_path=public,pg_temp as $$
with recursive base as (
 select t.*, jsonb_build_array(status='completed') ||
 case filters->>'sort'
 when 'due_date' then jsonb_build_array(due_date is null,due_date,coalesce(due_time,''),position)
 when 'title' then jsonb_build_array(lower(title),position)
 when 'priority' then jsonb_build_array(priority,position)
 when 'manual' then jsonb_build_array(position)
 else jsonb_build_array(created_at is null,-floor(extract(epoch from created_at)*1000000)) end || jsonb_build_array(id) as k
 from tasks_private.active_tasks t where user_id=auth.uid()
 and (coalesce(filters->>'q','')='' or strpos(lower(title),lower(filters->>'q'))>0 or strpos(lower(description),lower(filters->>'q'))>0)
 and (coalesce(filters->>'list','all')='all' or coalesce(list_id::text,'none')=filters->>'list')
 and (coalesce((filters->>'done')::boolean,true) or status='pending')
 and (not(filters?'quadrant') or (case when is_urgent then case when is_important then 'do' else 'delegate' end
    else case when is_important then 'schedule' else 'eliminate' end end)=filters->>'quadrant')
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

create or replace function public.matrix_pages(filters jsonb) returns jsonb language sql stable security invoker set search_path='' as $$
with recursive base as (
 select t.id,t.status,t.next_task_id,case when is_urgent then case when is_important then 'do' else 'delegate' end else case when is_important then 'schedule' else 'eliminate' end end as bucket, jsonb_build_array(status='completed') ||
 case filters->>'sort'
 when 'due_date' then jsonb_build_array(due_date is null,due_date,coalesce(due_time,''),position)
 when 'title' then jsonb_build_array(lower(title),position)
 when 'priority' then jsonb_build_array(priority,position)
 when 'manual' then jsonb_build_array(position)
 else jsonb_build_array(created_at is null,-floor(extract(epoch from created_at)*1000000)) end || jsonb_build_array(id) as k
 from tasks_private.active_tasks t where user_id=auth.uid()
 and (coalesce(filters->>'q','')='' or strpos(lower(title),lower(filters->>'q'))>0 or strpos(lower(description),lower(filters->>'q'))>0)
 and (coalesce(filters->>'list','all')='all' or coalesce(list_id::text,'none')=filters->>'list')
 and (coalesce((filters->>'done')::boolean,true) or status='pending')

), ranked as (
 select *,row_number() over(partition by bucket order by k) as seq from base
), page as (
 select * from ranked where seq<=20
), related(bucket,id,next_task_id) as (
 select bucket,id,next_task_id from page
 union
 select r.bucket,t.id,t.next_task_id from related r join tasks_private.active_tasks t
 on t.id=r.next_task_id or t.next_task_id=r.id where t.user_id=(select auth.uid())
), totals as (
 select bucket,count(*) as total,count(*) filter(where status='pending') as pending from base group by bucket
), payload as (
 select r.bucket,jsonb_agg(t order by p.k) filter(where p.id is not null) as items,
 jsonb_agg(t) filter(where p.id is null) as context
 from related r join tasks_private.active_tasks t on t.id=r.id and t.user_id=(select auth.uid())
 left join page p on p.id=r.id and r.bucket=p.bucket group by r.bucket
), counts as (
 select jsonb_object_agg(list_key,n) as lists from (
 select coalesce(list_id::text,'none') list_key,count(*) n from tasks_private.active_tasks
 where user_id=(select auth.uid()) and status='pending' group by 1) c
)
select jsonb_object_agg(q,jsonb_build_object(
 'items',coalesce(payload.items,'[]'),'context',coalesce(payload.context,'[]'),
 'cursor',(select k from page where bucket=q order by seq desc limit 1),
 'total',coalesce(totals.total,0),'pending',coalesce(totals.pending,0),
 'completed',coalesce(totals.total-totals.pending,0),'counts',counts.lists))
from unnest(array['do','schedule','delegate','eliminate']) q
cross join counts left join totals on totals.bucket=q left join payload on payload.bucket=q
$$;

-- Selector rows deliberately omit descriptions, checklists and private task metadata.
create function public.task_choices(term text, include_done boolean, after_id uuid default null)
returns table(id uuid,label text,sublabel text,color text,icon text)
language sql stable security invoker set search_path='' as $$
 select t.id,t.title,l.name,l.color,l.icon
 from tasks_private.active_tasks t left join public.task_lists l on l.user_id=t.user_id and l.id=t.list_id
 where t.user_id=auth.uid() and (include_done or t.status='pending')
 and (after_id is null or t.id>after_id)
 and (term='' or strpos(lower(t.title),lower(term))>0 or strpos(lower(l.name),lower(term))>0)
 order by t.id limit 31
$$;
revoke execute on function public.task_choices, public.matrix_pages from public,anon;
grant execute on function public.task_choices, public.matrix_pages to authenticated;
create index active_task_picker on public.tasks(user_id,id) where archived_at is null and deleted_at is null;
