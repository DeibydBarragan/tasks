import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import assert from "node:assert/strict";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(url, "http://127.0.0.1:54321");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, options);
const sql = new Client({
  host: "127.0.0.1",
  port: 54322,
  user: "postgres",
  password: "postgres",
  database: "postgres",
});
const login = { email: crypto.randomUUID() + "@example.test", password: crypto.randomUUID() };
const {
  data: { user },
  error,
} = await admin.auth.admin.createUser({ ...login, email_confirm: true });
if (error) throw error;
let probe;
try {
  await sql.connect();
  if (process.argv.includes("--render")) {
    const { startRenderProbe } = await import("./measure-render.mjs");
    probe = await startRenderProbe(login);
  }
  assert.equal((await client.auth.signInWithPassword(login)).error, null);
  let count = 0;
  for (const size of [50, 500, 5000]) {
    await sql.query(
      `insert into public.tasks(user_id,title,is_urgent,is_important,position)
    select $1,'Synthetic '||i,i%2=0,i%4<2,i*1024 from generate_series($2::int,$3::int) i`,
      [user.id, count + 1, size],
    );
    count = size;
    if (process.argv.includes("--plans")) {
      if (size === 5000) await reviewPlans(sql, user.id);
      continue;
    }
    if (probe) {
      await probe.measure(size);
      continue;
    }
    for (const mode of process.argv.includes("--matrix-only") ? ["matrix"] : ["full", "matrix", "choices"]) {
      const samples = [];
      for (let iteration = 0; iteration < 21; iteration++) {
        let bytes = 0,
          calls = 0,
          rows = 0;
        const rpc = async (name, args) => {
          const { data, error } = await client.rpc(name, args);
          if (error) throw error;
          bytes += Buffer.byteLength(JSON.stringify(data));
          calls++;
          return data;
        };
        const start = performance.now();
        if (mode === "full") {
          let cursor = null;
          while (rows < size) {
            const page = await rpc("task_page", { filters: {}, cursor_key: cursor, page_size: 200 });
            assert(page.items.length);
            rows += page.items.length;
            cursor = page.cursor;
          }
        } else if (mode === "matrix") {
          const pages = Object.values(
            await rpc("matrix_pages", { filters: { done: false, sort: "priority" } }),
          );
          assert.equal(
            pages.reduce((sum, p) => sum + p.total, 0),
            size,
          );
          rows = pages.reduce((sum, p) => sum + p.items.length, 0);
        } else {
          rows = (await rpc("task_choices", { term: "", include_done: false, after_id: null })).length;
        }
        const ms = performance.now() - start;
        if (iteration) samples.push(ms);
        if (iteration === 20)
          console.log(
            JSON.stringify({
              size,
              mode,
              calls,
              rows,
              bytes,
              p95: Math.round(samples.sort((a, b) => a - b)[18] * 10) / 10,
            }),
          );
      }
    }
  }
} finally {
  await probe?.close().catch(console.error);
  await sql.end();
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw error;
}

// Use the same active view and RLS role as the application. Never persist synthetic data.
async function reviewPlans(db, owner) {
  await db.query("begin");
  try {
    await db.query(
      `update public.tasks set due_date = date '2026-01-01' + ((position / 1024) % 365)
      where user_id = $1`,
      [owner],
    );
    await db.query("analyze public.tasks");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [owner]);
    await db.query("set local role authenticated");
    const queries = {
      today:
        "select id from tasks_private.active_tasks where user_id = auth.uid() and status = 'pending' and due_date = date '2026-01-04'",
      calendar:
        "select id from tasks_private.active_tasks where user_id = auth.uid() and due_date between date '2026-02-23' and date '2026-04-05'",
      neighbor:
        "select id from tasks_private.active_tasks where user_id = auth.uid() and status = 'pending' and position > 1024000 order by position, id limit 1",
      options:
        "select id,title from tasks_private.active_tasks where user_id = auth.uid() order by id limit 31",
    };
    for (const [name, query] of Object.entries(queries)) {
      const { rows } = await db.query("explain (analyze, buffers, format json) " + query);
      const plan = rows[0]["QUERY PLAN"][0];
      const indexes = [];
      const inspect = (node) => {
        if (node["Index Name"]) indexes.push(node["Index Name"]);
        node.Plans?.forEach(inspect);
      };
      inspect(plan.Plan);
      assert.ok(plan.Plan["Actual Rows"] > 0);
      console.log(
        JSON.stringify({ name, rows: plan.Plan["Actual Rows"], indexes, ms: plan["Execution Time"] }),
      );
    }
  } finally {
    await db.query("rollback");
  }
}
