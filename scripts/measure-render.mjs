import { createServer } from "node:http";
import { once } from "node:events";
import { channel } from "node:diagnostics_channel";
import { createServerClient } from "@supabase/ssr";
import assert from "node:assert/strict";
import next from "next";

// Run only in the isolated benchmark process. Never record URLs, cookies or request bodies.
export async function startRenderProbe(login) {
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.equal(origin, "http://127.0.0.1:54321");
  const jar = new Map();
  const auth = createServerClient(origin, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  assert.equal((await auth.auth.signInWithPassword(login)).error, null);
  const cookie = [...jar].map(([name, value]) => name + "=" + value).join("; ");
  const app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  const server = createServer(app.getRequestHandler());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const events = channel("undici:request:create");
  const headers = channel("undici:request:headers");
  const started = new WeakMap();
  let calls = [];
  function track({ request }) {
    if (String(request.origin) !== origin) return;
    const path = request.path.split("?")[0];
    const entry = { path, start: performance.now() };
    started.set(request, entry);
    calls.push(entry);
  }
  function finish({ request }) {
    const entry = started.get(request);
    if (entry) entry.ms = performance.now() - entry.start;
  }
  events.subscribe(track);
  headers.subscribe(finish);
  const p95 = (values) => +values.sort((a, b) => a - b)[18].toFixed(1);
  return {
    async measure(size) {
      const times = [], proxy = [], renderAuth = [];
      let bytes;
      for (let i = 0; i <= 20; i++) {
        calls = [];
        const start = performance.now();
        const response = await fetch(base + "/eisenhower", { headers: { cookie }, redirect: "manual" });
        assert.equal(response.status, 200);
        const html = await response.text();
        const elapsed = performance.now() - start;
        assert.ok(html.includes("Synthetic "), "Missing rendered task");
        bytes = Buffer.byteLength(html);
        const users = calls.filter(({ path }) => path === "/auth/v1/user");
        assert.equal(users.length, 2, "Expected one proxy check and one shared render check");
        assert.equal(calls.filter(({ path }) => path === "/rest/v1/profiles").length, 1);
        assert.equal(calls.filter(({ path }) => path === "/rest/v1/rpc/matrix_pages").length, 1);
        if (i) {
          times.push(elapsed);
          proxy.push(users[0].ms);
          renderAuth.push(users[1].ms);
        }
      }
      console.log(JSON.stringify({ size, mode: "render", bytes, proxyAuthP95: p95(proxy),
        renderAuthP95: p95(renderAuth), htmlP95: p95(times) }));
    },
    async close() {
      events.unsubscribe(track);
      headers.unsubscribe(finish);
      server.close();
      await app.close();
    },
  };
}
