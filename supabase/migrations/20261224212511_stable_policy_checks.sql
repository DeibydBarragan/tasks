-- Keep the existing roles, commands, ownership predicates and expiration gate.
-- Uncorrelated scalar subqueries allow Postgres to evaluate auth.uid() once per statement.
alter policy "own profile" on public.profiles
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
alter policy "own task_lists" on public.task_lists
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "own tasks" on public.tasks
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "own focus" on public.focus_sessions
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "own push_subs" on public.push_subscriptions
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "own reminders" on public.task_reminders
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy read_own_snapshot on public.export_chunks
  using (owner_id = (select auth.uid()) and expires_at > now());
alter policy remove_own_snapshot on public.export_chunks using (owner_id = (select auth.uid()));
alter policy own_events on public.task_events using (user_id = (select auth.uid()));
alter policy owned_chains on public.task_chains using (user_id = (select auth.uid()));
alter policy owned_members on public.chain_items using (user_id = (select auth.uid()));

-- Application tables and auth helpers in these bodies are already schema-qualified.
alter function public.order_keys(uuid[]) set search_path = '';
alter function public.handle_new_user() set search_path = '';
alter function tasks_private.touch_session() set search_path = '';
alter function public.activity_days() set search_path = '';
alter function public.read_reminders(uuid) set search_path = '';
alter function public.recovery_page(uuid) set search_path = '';
