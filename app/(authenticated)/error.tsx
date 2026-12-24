"use client";
import { useLang } from "@/components/language";
export default function PageError({ retry }: { retry: () => void }) {
  const { lang } = useLang();
  const es = lang === "es";
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  return (
    <section role="alert" className="mx-auto py-12 text-center">
      <h1 className="font-semibold">
        {offline
          ? es
            ? "Sin conexión"
            : "Offline"
          : es
            ? "No se pudo cargar esta vista"
            : "Could not load this view"}
      </h1>
      <button className="mt-4 rounded-xl border border-border px-4 py-2" onClick={retry}>
        {es ? "Reintentar" : "Retry"}
      </button>
    </section>
  );
}
