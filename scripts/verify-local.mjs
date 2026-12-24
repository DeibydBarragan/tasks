import { execFileSync } from "node:child_process";
const run = (command, args, options = {}) =>
  execFileSync(command, args, { shell: process.platform === "win32", stdio: "inherit", ...options });
const status = run("npx", ["--yes", "supabase@3.8.0", "status", "-o", "env"], {
  stdio: ["ignore", "pipe", "inherit"],
  encoding: "utf8",
});
const env = Object.fromEntries(
  [...status.matchAll(/^(\w+)="([^"]*)"/gm)].map(([, key, value]) => [key, value]),
);
if (env.API_URL !== "http://127.0.0.1:54321" || !env.ANON_KEY || !env.SERVICE_ROLE_KEY)
  throw Error("Local Supabase required");
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: env.API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: env.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: env.SERVICE_ROLE_KEY,
  CRON_SECRET: crypto.randomUUID(),
  NEXT_PUBLIC_VAPID_KEY: "",
  VAPID_PRIVATE_KEY: "",
  NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3317",
});
if (process.argv.includes("--render")) run("npm", ["run", "build"]);
if (process.argv.includes("--measure")) await import("./measure-views.mjs");
else for (const script of ["test:integration", "build", "test:e2e"]) run("npm", ["run", script]);
