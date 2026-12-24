"use client";
import { useState, useTransition } from "react";
import { Button, toast } from "@heroui/react";
import { useRouter } from "next/navigation";
import { restoreTask, archiveList, emptyTrash, recoveryPage } from "@/actions/tasks";
import { saveRegionalPreferences } from "@/actions/account";
import { useLang } from "@/components/language";
import { readBackup, maxBackupSize } from "@/lib/backup";

export function Recovery({ zone, retention }: { zone: string; retention: number }) {
  const { lang, t } = useLang();
  const es = lang === "es";
  const router = useRouter();
  const [busy, run] = useTransition();
  const [data, setData] = useState<Awaited<ReturnType<typeof recoveryPage>>>();
  const [previewTime, setPreviewTime] = useState(0);
  const [file, setFile] = useState<ReturnType<typeof readBackup>>();
  const [message, setMessage] = useState("");
  async function reload(more = false) {
    const next = await recoveryPage(more ? data?.trash.at(-1)?.id : undefined);
    if (more && data) next.trash = [...data.trash, ...next.trash];
    setData(next);
  }
  function execute(job: () => Promise<void>) {
    run(async () => {
      try {
        await job();
      } catch {
        toast.danger(t.task.saveFail);
      }
    });
  }
  const fields = "rounded-xl glass-input p-2 text-sm text-foreground min-w-0";
  return (
    <section className="mt-4 flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5">
      <h2 className="font-semibold">{es ? "Zona horaria y recuperación" : "Time zone and recovery"}</h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const fd = new FormData(event.currentTarget);
          execute(async () => {
            if (!(await saveRegionalPreferences(String(fd.get("zone")), Number(fd.get("days")))).ok)
              throw Error();
            toast.success(es ? "Preferencias guardadas" : "Preferences saved");
            router.refresh();
          });
        }}
      >
        <label className="grid gap-1 text-sm">
          {es ? "Zona horaria" : "Time zone"}
          <input name="zone" required defaultValue={zone || "UTC"} className={fields} list="zones" />
          <datalist id="zones">
            {Intl.supportedValuesOf("timeZone").map((z) => (
              <option key={z}>{z}</option>
            ))}
          </datalist>
        </label>
        <button
          type="button"
          className="text-sm text-accent"
          onClick={(e) => {
            const input = e.currentTarget.form?.elements.namedItem("zone") as HTMLInputElement;
            input.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
          }}
        >
          {es ? "Usar la del dispositivo" : "Use device zone"}
        </button>
        <label className="grid gap-1 text-sm">
          {es ? "Días en papelera" : "Days in Trash"}
          <input
            type="number"
            required
            name="days"
            className={fields}
            defaultValue={retention}
            min={1}
            max={365}
          />
        </label>
        <Button type="submit" size="sm" isDisabled={busy}>
          {es ? "Guardar" : "Save"}
        </Button>
      </form>
      <details
        onToggle={(e) => {
          if (e.currentTarget.open) execute(() => reload());
        }}
      >
        <summary className="cursor-pointer font-medium">
          {es ? "Papelera y listas archivadas" : "Trash and archived lists"}
        </summary>
        {data && (
          <div className="mt-3 grid gap-2">
            <p className="text-sm text-muted">
              {data.total} {es ? "tareas en la papelera" : "tasks in Trash"}
            </p>
            {[
              ...data.archives.map((l) => ({ id: l.id, label: l.name, list: true })),
              ...data.trash.map((x) => ({ id: x.id, label: x.title, list: false })),
            ].map((x) => (
              <div key={x.id} className="flex justify-between gap-3 items-center">
                <span className="truncate">{x.label}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={busy}
                  onPress={() =>
                    execute(async () => {
                      let result = x.list ? await archiveList(x.id, false) : await restoreTask(x.id);
                      if (!result.ok && result.error === "conflict" && !x.list) {
                        if (
                          !confirm(
                            es
                              ? "Cambió la cadena o la lista. ¿Restaurar sin encadenar?"
                              : "The list or chain changed. Restore as a standalone task?",
                          )
                        )
                          return;
                        result = await restoreTask(x.id, true);
                      }
                      if (!result.ok) throw Error();
                      await reload();
                    })
                  }
                >
                  {x.list ? (es ? "Desarchivar" : "Unarchive") : es ? "Restaurar" : "Restore"}
                </Button>
              </div>
            ))}
            {data.total > data.trash.length && (
              <Button isDisabled={busy} onPress={() => execute(() => reload(true))}>
                {t.all.showMore}
              </Button>
            )}
            {data.total > 0 && (
              <Button
                isDisabled={busy}
                variant="danger"
                onPress={() =>
                  execute(async () => {
                    if (
                      !confirm(
                        es
                          ? "¿Eliminar definitivamente todas las tareas de la papelera?"
                          : "Permanently delete all tasks in Trash?",
                      )
                    )
                      return;
                    if (!(await emptyTrash("empty")).ok) throw Error();
                    await reload();
                  })
                }
              >
                {es ? "Vaciar papelera" : "Empty Trash"}
              </Button>
            )}
          </div>
        )}
      </details>
      <label className="grid gap-2 text-sm font-medium">
        {es ? "Restaurar copia JSON" : "Restore JSON backup"}
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            const source = e.target.files?.[0];
            e.target.value = "";
            setFile(undefined);
            setMessage("");
            if (!source) return;
            execute(async () => {
              try {
                if (source.size > maxBackupSize) throw Error();
                const parsed = JSON.parse(await source.text());
                if (!parsed.version) {
                  setMessage(
                    es
                      ? "Copia antigua incompleta. Se necesita una copia v1 o v2."
                      : "Incomplete legacy backup. A v1 or v2 backup is required.",
                  );
                  return;
                }
                setPreviewTime(Date.now());
                setFile(readBackup(parsed));
              } catch {
                setMessage(
                  es ? "Copia inválida o mayor de 32 MiB." : "Invalid backup or larger than 32 MiB.",
                );
              }
            });
          }}
        />
      </label>
      {file && (
        <div className="grid gap-2 text-sm">
          <p>
            {file.tasks.length} {es ? "tareas" : "tasks"} · {file.lists.length} {es ? "listas" : "lists"} ·{" "}
            {file.sessions.filter((s) => s.ended_at).length} {es ? "sesiones cerradas" : "closed sessions"} ·{" "}
            {file.reminders.length} {es ? "avisos" : "reminders"}
          </p>
          <p>
            {file.sessions.filter((s) => !s.ended_at).length}{" "}
            {es ? "sesiones abiertas omitidas" : "open sessions skipped"} ·{" "}
            {file.reminders.filter((r) => !r.sent && Date.parse(r.remind_at) > previewTime).length}{" "}
            {es ? "avisos por programar" : "reminders to schedule"}
          </p>
          {file.version === 1 && (
            <p>
              {es
                ? "La versión 1 solo permite inferir finalizaciones conservadas. No incluye el historial de cambios."
                : "Version 1 preserves current completions only. Change history is unavailable."}
            </p>
          )}
          <p>
            {es
              ? "Se crearán listas separadas. Se omiten las sesiones abiertas y las preferencias actuales se conservan. Solo se programan avisos futuros pendientes."
              : "Separate lists will be created. Open sessions are omitted and preferences are preserved. Only pending future reminders will be scheduled."}
          </p>
          <Button
            isDisabled={busy}
            onPress={() =>
              execute(async () => {
                const res = await fetch("/api/restore", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", "X-Tasks-Restore": "confirm" },
                  body: JSON.stringify(file),
                });
                if (!res.ok) throw Error();
                const result = await res.json();
                setMessage(
                  result.duplicate
                    ? es
                      ? "Esta copia ya se importó."
                      : "Already imported."
                    : es
                      ? "Restauración completada."
                      : "Restore complete.",
                );
                setFile(undefined);
                router.refresh();
                await reload();
              })
            }
          >
            {es ? "Confirmar importación" : "Confirm import"}
          </Button>
        </div>
      )}
      <p role="status" className="text-sm">
        {message}
      </p>
    </section>
  );
}
