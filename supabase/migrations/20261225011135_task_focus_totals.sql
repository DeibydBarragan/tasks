-- Aggregate closed sessions once per task, independently of planning rows.
create function public.task_focus_totals(ids uuid[]) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(task_id,seconds),'{}') from (
  select task_id,sum(duration_seconds) as seconds
  from public.focus_sessions
  where user_id=(select auth.uid()) and task_id=any(ids) and ended_at is not null
  group by task_id
 ) totals
$$;
revoke execute on function public.task_focus_totals(uuid[]) from public,anon;
grant execute on function public.task_focus_totals(uuid[]) to authenticated;
