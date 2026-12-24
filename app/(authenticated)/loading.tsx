import { getLang } from "@/lib/i18n/server";
export default async function Loading() {
  return (
    <p role="status" className="py-10 text-center text-muted">
      {(await getLang()) === "es" ? "Cargando…" : "Loading…"}
    </p>
  );
}
