import { useLang } from "@/components/language";
import { summarizeTime } from "./estimates";
import { formatElapsed } from "./elapsed";
import type { FocusSessionRow } from "./focus-week";

export function EstimateReport({ sessions }: { sessions: FocusSessionRow[] }) {
  const {
    t: { focus: f },
    lang,
  } = useLang();
  const { tasks, free, provisional } = summarizeTime(sessions);
  const percent = new Intl.NumberFormat(lang, { maximumFractionDigits: 1, signDisplay: "exceptZero" });
  return (
    <details className="rounded-2xl border border-border bg-surface p-4 min-w-0">
      <summary className="cursor-pointer text-sm font-semibold">{f.comparison}</summary>
      <div className="mt-3 overflow-x-auto">
        {tasks.length > 0 && (
          <table className="w-full text-sm text-left tabular-nums">
            <thead className="text-xs text-muted">
              <tr>
                {[f.pickTask, f.period, f.lifetime, f.estimated, f.variance].map((label) => (
                  <th key={label} scope="col" className="py-2 pr-4">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tasks.map(({ id, title, period, total, delta }) => (
                <tr key={id} className="border-t border-border">
                  <th scope="row" className="py-2 pr-4 font-medium break-words">
                    {title || f.noTask}
                  </th>
                  <td className="pr-4">{formatElapsed(period)}</td>
                  <td className="pr-4">{formatElapsed(total)}</td>
                  <td className="pr-4">{delta ? formatElapsed(delta.estimate) : "—"}</td>
                  <td className="whitespace-nowrap">
                    {delta ? (
                      <>
                        {delta.difference > 0 ? "+" : delta.difference < 0 ? "−" : ""}
                        {formatElapsed(Math.abs(delta.difference))} ({percent.format(delta.percent)} %)
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-muted mt-2 tabular-nums">
        {f.freeTitle} · {formatElapsed(free)}　{f.provisional} · {formatElapsed(provisional)}
      </p>
    </details>
  );
}
