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
