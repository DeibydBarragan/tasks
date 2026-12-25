export function failure(error: string, field?: string) {
  return { ok: false as const, error, field, traceId: crypto.randomUUID(), affected: 0 };
}
export function success<T>(data: T, affected = 1) {
  const row = data as { updated_at?: string; revision?: number } | null;
  return {
    ok: true as const,
    error: undefined,
    data,
    affected,
    version: row?.updated_at ?? row?.revision ?? null,
  };
}
export function dbFailure(e: { message: string; code?: string } | null) {
  if (!e || e.code === "P0002") return failure("notFound");
  if (e.code === "42501") return failure("forbidden");
  const result = failure(
    ["overlap","blocks","activeFocus","cycle", "conflict", "notFound", "auth"].includes(e.message)
      ? e.message
      : e.code === "23505"
        ? "conflict"
        : "saveFail",
  );
  console.warn("mutation failed", result.traceId, e.code);
  return result;
}
