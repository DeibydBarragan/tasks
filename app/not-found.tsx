import Link from "next/link";
import { getLang } from "@/lib/i18n/server";
export default async function NotFound() {
  const es = (await getLang()) === "es";
  return (
    <main className="mx-auto py-16 text-center">
      <h1 className="text-xl font-semibold">{es ? "Página no encontrada" : "Page not found"}</h1>
      <Link className="mt-4 inline-block text-accent" href="/hoy">
        {es ? "Volver a Hoy" : "Back to Today"}
      </Link>
    </main>
  );
}
