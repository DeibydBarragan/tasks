import type { Dictionary } from "@/lib/i18n/dictionaries";

export function taskSaveError(code: string, t: Dictionary) {
  if (code.startsWith("invalid.")) {
    const field = code.slice(8);
    if (Object.hasOwn(t.validation, field)) return t.validation[field as keyof typeof t.validation];
  }
  switch (code) {
    case "blocks":
      return t.planning.noDate;
    case "overlap":
      return t.planning.collision;
    case "conflict":
      return t.task.editConflict;
    case "cycle":
      return t.task.cycle;
    case "needTitle":
      return t.task.needTitle;
    case "auth":
      return t.errors.auth;
    case "forbidden":
      return t.errors.forbidden;
    case "notFound":
      return t.errors.missing;
    case "network":
      return t.errors.network;
    case "offline":
      return t.errors.offline;
    default:
      return t.task.saveFail;
  }
}
