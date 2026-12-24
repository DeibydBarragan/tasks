import type { Dictionary } from "@/lib/i18n/dictionaries";

export function taskSaveError(code: string, t: Dictionary) {
  switch (code) {
    case "conflict": return t.task.editConflict;
    case "cycle": return t.task.cycle;
    case "needTitle": return t.task.needTitle;
    case "auth": return t.errors.auth;
    case "forbidden": return t.errors.forbidden;
    case "notFound": return t.errors.missing;
    case "network": return t.errors.network;
    case "offline": return t.errors.offline;
    default: return t.task.saveFail;
  }
}
