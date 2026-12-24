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
      if (size === 50) {
        for (const route of [
          "ajustes",
          "hoy",
          "proximos",
          "calendario",
          "tareas",
          "enfoque/semana",
          "enfoque/informes",
          "enfoque/calendario",
        ]) {
          calls = [];
          const response = await fetch(base + "/" + route, { headers: { cookie }, redirect: "manual" });
          assert.equal(response.status, 200, route);
          const html = await response.text();
          const count = (path) => calls.filter((entry) => entry.path === path).length;
          assert.equal(count("/auth/v1/user"), 2, route);
          assert.equal(count("/rest/v1/profiles"), 1, route);
          assert.equal(count("/rest/v1/tasks"), 0, route);
          assert.equal(
            count("/rest/v1/rpc/task_page"),
            ["hoy", "proximos", "calendario", "tareas"].includes(route) ? 1 : 0,
            route,
          );
          if (route === "ajustes") {
            assert.ok(!html.includes("Synthetic "));
            assert.equal(
              count("/rest/v1/rpc/task_choices") +
                count("/rest/v1/rpc/matrix_pages") +
                count("/rest/v1/rpc/recovery_page"),
              0,
            );
          }
          console.log(
            JSON.stringify({ route, calls: calls.length, taskPages: count("/rest/v1/rpc/task_page") }),
          );
        }
      }
      const times = [],
        proxy = [],
        renderAuth = [];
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
      console.log(
        JSON.stringify({
          size,
          mode: "render",
          bytes,
          proxyAuthP95: p95(proxy),
          renderAuthP95: p95(renderAuth),
          htmlP95: p95(times),
        }),
      );
    },
    async close() {
      events.unsubscribe(track);
      headers.unsubscribe(finish);
      server.close();
      await app.close();
    },
  };
}
