-- A stale completion must never interrupt a newer session on another device.
create function public.advance_focus(finished uuid, completed timestamptz, session_id uuid, session_version bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); successor uuid;
begin
 if u is null then raise exception 'auth';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 perform pg_advisory_xact_lock(hashtextextended(u::text,1));
 select t.next_task_id into successor from public.tasks t where t.id=finished and t.user_id=u
 and t.status='completed' and t.completed_at=completed and t.archived_at is null and t.deleted_at is null for update;
 if not found or not exists(select from public.focus_sessions s where s.user_id=u and s.id=session_id
   and s.revision=session_version and s.ended_at is null and s.task_id=finished) then return 'changed';end if;
 perform public.focus_transition('stop',null,session_id,session_version);
 if successor is null or not exists(select from tasks_private.active_tasks where user_id=u and id=successor and status='pending')
 then return 'stopped';end if;
 begin
   perform public.focus_transition('start',successor);
   return 'continued';
 exception when others then
   -- Roll back only the new start. The closed interval is already valid.
   return 'startFailed';
 end;
end $$;
revoke execute on function public.advance_focus from public,anon;
grant execute on function public.advance_focus to authenticated;
