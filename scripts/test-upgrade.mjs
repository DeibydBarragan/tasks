import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";

const docker = (args, input) =>
  execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
const container = docker([
  "run",
  "--rm",
  "-d",
  "--network",
  "none",
  "-e",
  "POSTGRES_HOST_AUTH_METHOD=trust",
  "postgres:16-alpine",
]);
const query = (sql, database = "postgres") =>
  docker(
    [
      "exec",
      "-i",
      container,
      "psql",
      "-XqAt",
      "-d",
      database,
      "-1",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    sql,
  );
try {
  docker(["exec", container, "sh", "-c", "until pg_isready -h 127.0.0.1 -U postgres; do sleep 1; done"]);
  query("create role anon;create role authenticated;create role service_role bypassrls;");
  const auth = `
 create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
 create function auth.uid() returns uuid language sql as $$ select current_setting('app.user_id',true)::uuid $$;`;
  query(auth);
  const read = (name) => readFileSync("supabase/" + name + ".sql", "utf8");
  for (const source of [
    "schema",
    "migration_focus",
    "migration_checklist",
    "migration_estimated_hours",
    "migration_push",
    "migration_push_cron",
    "migration_push_prefs",
  ])
    query(read(source));
  query(`insert into auth.users select gen_random_uuid(),'trial@example.test','{}';
 insert into tasks(user_id,title) select id,'preserved' from auth.users;
 insert into focus_sessions(user_id) select id from auth.users cross join generate_series(1,2);`);
  const migrations = readdirSync("supabase/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort()
    .slice(1)
    .map((n) => readFileSync("supabase/migrations/" + n, "utf8"));
  assert.throws(() => query(migrations[0]), /Duplicate active sessions/);
  assert.equal(query("select count(*) from focus_sessions"), "2");
  query(
    "update focus_sessions set ended_at=started_at,duration_seconds=0 where id=(select id from focus_sessions limit 1)",
  );
  for (const migration of migrations) {
    if (migration.includes("add column scheduled_date date")) {
      query(
        "insert into tasks(user_id,title,due_date,due_time) select id,'dated','2026-12-24','09:20' from auth.users",
      );
      query(migration);
      assert.equal(
        query(
          "select count(*) from tasks where title='dated' and scheduled_date=due_date and scheduled_time=due_time and due_date='2026-12-24' and due_time='09:20' and schedule_source='legacy_due'",
        ),
        "1",
      );
      assert.equal(
        query(
          "select count(*) from tasks where title='preserved' and scheduled_date is null and scheduled_time is null and schedule_source is null",
        ),
        "1",
      );
      query("delete from tasks where title='dated'");
    } else if (migration.includes("add column segments jsonb")) {
      query(
        "update focus_sessions set ended_at=started_at+interval '2 hours',duration_seconds=7200 where ended_at is not null",
      );
      query(migration);
      assert.equal(
        query(
          "select count(*) from focus_sessions where jsonb_array_length(segments)=1 and segments->0->>'kind'='work' and (segments->0->>'start')::timestamptz=started_at and (segments->0->>'end')::timestamptz is not distinct from ended_at",
        ),
        "2",
      );
      assert.equal(query("select duration_seconds from focus_sessions where ended_at is not null"), "7200");
      query("update focus_sessions set note='reviewed' where ended_at is not null");
      assert.equal(
        query(
          "select count(*) from tasks_private.focus_history where prior->>'duration_seconds'='7200' and action='UPDATE'",
        ),
        "1",
      );
    } else query(migration);
  }
  assert.equal(query("select title from tasks"), "preserved");
  assert.equal(query("select count(*) from focus_sessions"), "2");
  assert.throws(
    () => query("insert into focus_sessions(user_id) select id from auth.users"),
    /focus_one_active/,
  );
  assert.throws(
    () => query("update focus_sessions set ended_at=started_at-interval '1 second'"),
    /focus_consistent/,
  );
  docker(["exec", container, "createdb", "-U", "postgres", "clean"]);
  query(auth, "clean");
  for (const name of readdirSync("supabase/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    query(readFileSync("supabase/migrations/" + name, "utf8"), "clean");
  }
  const schema = (database) =>
    docker(["exec", container, "pg_dump", "-U", "postgres", "--schema-only", database])
      .replaceAll("\r\n", "\n")
      .split("\n")
      .filter((line) => !line.startsWith("\\restrict") && !line.startsWith("\\unrestrict"))
      .join("\n");
  assert.equal(
    schema("clean"),
    schema("postgres"),
    "Clean installation and upgrade must produce the same schema",
  );
  query("update tasks set deleted_at=now()-interval '31 days'");
  assert.equal(query("select public.purge_expired_tasks()"), "1");
  assert.equal(query("select public.purge_expired_tasks()"), "0");
  assert.equal(query("select count(*) from task_events where task_id is null"), "3");
  console.log("Legacy upgrade, preflight and constraints passed");
} finally {
  docker(["stop", "-t", "1", container]);
}
