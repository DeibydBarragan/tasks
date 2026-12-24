-- Keep legacy links readable while comparing the normalized representation.
create table public.task_chains(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users on delete cascade,
 name text,description text,scheduled_time text,version bigint not null default 1,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(user_id,id)
);
create table public.chain_items(
 user_id uuid not null, chain_id uuid not null, task_id uuid not null, position int not null check(position>0),
 primary key(user_id,task_id),unique(chain_id,position),
 foreign key(user_id,chain_id) references public.task_chains(user_id,id) on delete cascade,
 foreign key(user_id,task_id) references public.tasks(user_id,id) on delete cascade
);
alter table public.task_chains enable row level security;
alter table public.chain_items enable row level security;
create policy owned_chains on public.task_chains for select using(user_id=auth.uid());
create policy owned_members on public.chain_items for select using(user_id=auth.uid());
revoke all on public.task_chains,public.chain_items from public,anon,authenticated;
grant select on public.task_chains,public.chain_items to authenticated;

create function tasks_private.sync_chains(u uuid) returns void language plpgsql security definer set search_path='' as $$
declare flow record; cid uuid; active_ids uuid[]:='{}'; expected int;
begin
 if auth.uid() is not null and auth.uid()<>u then raise exception 'auth'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 -- Prefer an existing identity with the greatest overlap, even when the head changes.
 for flow in
 with recursive path as (
  select id as head,id,next_task_id,1 n from public.tasks t
   where t.user_id=u and next_task_id is not null and t.deleted_at is null
   and not exists(select from public.tasks p where p.user_id=u and p.next_task_id=t.id)
  union all
  select p.head,t.id,t.next_task_id,n+1 from path p join public.tasks t on t.id=p.next_task_id
   where t.user_id=u and t.deleted_at is null
 ) select head,array_agg(id order by n) members from path group by head order by count(*) desc,head
 loop
   select chain_id into cid from public.chain_items where user_id=u and task_id=any(flow.members)
   and not(chain_id=any(active_ids)) group by chain_id order by count(*) desc,chain_id limit 1;
   if cid is null then
     insert into public.task_chains(user_id,name,scheduled_time)
       select u,chain_name,chain_time from public.tasks where id=flow.head returning id into cid;
   elsif (select array_agg(task_id order by position) from public.chain_items where chain_id=cid) is distinct from flow.members
     or exists(select from public.task_chains c,public.tasks t where c.id=cid and t.id=flow.head and
       (c.name,c.scheduled_time) is distinct from (t.chain_name,t.chain_time)) then
     update public.task_chains c set name=t.chain_name,scheduled_time=t.chain_time,updated_at=now(),version=c.version+1
       from public.tasks t where c.id=cid and t.id=flow.head;
   else active_ids:=array_append(active_ids,cid); continue; end if;
   active_ids:=array_append(active_ids,cid);
   delete from public.chain_items where user_id=u and (chain_id=cid or task_id=any(flow.members));
   insert into public.chain_items select u,cid,k,ord from unnest(flow.members) with ordinality a(k,ord);
 end loop;
 delete from public.task_chains where user_id=u and not(id=any(active_ids));
 select count(*) into expected from public.tasks where user_id=u and next_task_id is not null;
 if expected<>(select count(*) from public.chain_items where user_id=u and position>1)
 then raise exception 'chain parity';end if;
end $$;
revoke execute on function tasks_private.sync_chains from public,anon;
grant execute on function tasks_private.sync_chains to authenticated;
do $$ declare owner_id uuid;
begin for owner_id in select distinct user_id from public.tasks where next_task_id is not null loop
 perform tasks_private.sync_chains(owner_id);
end loop;end $$;

alter table public.profiles add column trash_days integer not null default 30 check(trash_days between 1 and 365);
alter table public.tasks add column trash_context jsonb;
create function tasks_private.trash(task uuid,stop_active boolean) returns void language plpgsql set search_path=public,pg_temp as $$
declare u uuid:=auth.uid(); s tasks; f focus_sessions; prev uuid; stamp timestamptz:=clock_timestamp();
begin
 select * into strict s from tasks where user_id=u and id=task and deleted_at is null for update;
 select * into f from focus_sessions where user_id=u and task_id=task and ended_at is null for update;
 if found then
   if not coalesce(stop_active,false) then raise exception 'activeFocus'; end if;
   perform focus_transition('stop',null,f.id,f.revision);
 end if;
 select id into prev from tasks where user_id=u and next_task_id=task;
 if prev is not null or s.next_task_id is not null then perform tasks_private.splice(task,null,'detach');end if;
 update tasks set deleted_at=stamp,updated_at=stamp,
 trash_context=jsonb_build_object('prev',prev,'next',s.next_task_id,'name',s.chain_name,'time',s.chain_time,'list',s.list_id)
 where id=task and user_id=u;
end $$;

alter function public.task_change(text,jsonb) set schema tasks_private;
create function public.task_change(op text,args jsonb) returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare u uuid:=auth.uid(); src uuid:=(args->>'id')::uuid; s tasks; prev uuid; successor uuid; answer jsonb; n int:=0;
begin
 if u is null then raise exception 'auth'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 if op in ('delete','clear','restore') then perform pg_advisory_xact_lock(hashtextextended(u::text,1)); end if;
 if op='delete' then
   select * into strict s from tasks where user_id=u and id=src for update;
   if args?'version' and (args->>'version')::timestamptz is distinct from s.updated_at then raise exception 'conflict'; end if;
   perform tasks_private.trash(src,(args->>'stopActive')::boolean);
   select jsonb_build_object('row',t,'affected',1) into answer from tasks t where id=src;
 elsif op='clear' then
   for src in select id from tasks where user_id=u and status='completed' and deleted_at is null and archived_at is null order by id loop
     perform tasks_private.trash(src,false);n:=n+1;
   end loop;
   answer:=jsonb_build_object('affected',n);
 elsif op='restore' then
   select * into strict s from tasks where user_id=u and id=src and deleted_at is not null for update;
   prev:=(s.trash_context->>'prev')::uuid; successor:=(s.trash_context->>'next')::uuid;
   if not coalesce((args->>'standalone')::boolean,false) and (
     (prev is not null and not exists(select from tasks where id=prev and user_id=u and next_task_id is not distinct from successor and deleted_at is null))
     or (successor is not null and not exists(select from tasks where id=successor and user_id=u and deleted_at is null))
     or (prev is null and successor is not null and exists(select from tasks where next_task_id=successor and user_id=u))
     or (s.trash_context->>'list')::uuid is distinct from s.list_id
   ) then raise exception 'conflict';end if;
   update tasks set deleted_at=null,trash_context=null,updated_at=clock_timestamp() where id=src;
   if not coalesce((args->>'standalone')::boolean,false) then
     if prev is not null then perform tasks_private.splice(src,prev,'after');
     elsif successor is not null then perform tasks_private.splice(src,successor,'before');end if;
   end if;
   select jsonb_build_object('row',t,'affected',1) into answer from tasks t where id=src;
 elsif op='archive_list' then
   update task_lists set archived_at=case when (args->>'archive')::boolean then now() end where user_id=u and id=src;
   if not found then raise exception 'notFound';end if;
   update tasks set archived_at=case when (args->>'archive')::boolean then now() end,updated_at=clock_timestamp() where user_id=u and list_id=src;
   answer:=jsonb_build_object('affected',1);
 elsif op='empty' then
   if args->>'confirm' is distinct from 'empty' then raise exception 'invalid'; end if;
   delete from tasks where user_id=u and deleted_at is not null;
   get diagnostics n=row_count;
   answer:=jsonb_build_object('affected',n);
 else
   if exists(select from tasks where user_id=u and id in (src,(args->>'target')::uuid,(args->>'previous')::uuid) and (deleted_at is not null or archived_at is not null))
   then raise exception 'conflict';end if;
   answer:=tasks_private.task_change(op,args);
 end if;
 if op in ('move','delete','restore','clear','metadata') or (op in ('edit','create') and (args?'previous' or args?'target')) then
  perform tasks_private.sync_chains(u);
 end if;
 return answer;
end $$;
revoke execute on function public.task_change from public,anon;
grant execute on function public.task_change to authenticated;

create function tasks_private.guard_active() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if tg_table_name='focus_sessions' then
   if new.ended_at is null and exists(select from tasks where id=new.task_id and (deleted_at is not null or archived_at is not null)) then raise exception 'conflict';end if;
 elsif new.list_id is distinct from old.list_id then
   new.archived_at:=(select archived_at from task_lists where id=new.list_id);
 end if;
 return new;
end $$;
create trigger active_session before insert or update of task_id on public.focus_sessions for each row execute function tasks_private.guard_active();
create trigger archive_membership before insert or update of list_id on public.tasks for each row execute function tasks_private.guard_active();

-- Only schedule after the restore drill, never on installation.
create function public.purge_expired_tasks() returns bigint language sql security definer set search_path='' as $$
 with removed as (
 delete from public.tasks t using public.profiles p where p.id=t.user_id
 and t.deleted_at<now()-make_interval(days=>p.trash_days) returning t.id
 ) select count(*) from removed
$$;
revoke execute on function public.purge_expired_tasks from public,anon,authenticated;
grant execute on function public.purge_expired_tasks to service_role;
