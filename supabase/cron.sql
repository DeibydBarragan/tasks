-- Run only after configuring the production endpoint, Vault and both push keys.
-- Requires pg_cron, pg_net and a Vault secret named tasks_cron_secret matching CRON_SECRET.
do $$
begin
 if not exists(select 1 from vault.decrypted_secrets where name='tasks_cron_secret' and length(decrypted_secret)>=32)
 then raise exception 'Missing tasks_cron_secret'; end if;
 perform cron.schedule('tasks-notifications','*/5 * * * *',$job$
 select net.http_get(
   url:='https://tasks-black-delta.vercel.app/api/cron/reminders',
   headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='tasks_cron_secret')),
   timeout_milliseconds:=60000
 );
 $job$);
end $$;
