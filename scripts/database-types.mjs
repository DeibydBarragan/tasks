import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { format } from "prettier";
const path = "lib/database.types.ts";
const raw = execSync("npx --yes supabase@3.8.0 gen types typescript --local --schema public", {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
if (!raw.includes("export type Database")) throw Error("Unexpected schema output");
const types = await format(raw.trim(), { parser: "typescript", printWidth: 110 });
if (process.argv.includes("--check")) {
  if (readFileSync(path, "utf8").replaceAll("\r\n", "\n") !== types)
    throw Error("Schema changed. Run npm run db:types");
} else writeFileSync(path, types);
