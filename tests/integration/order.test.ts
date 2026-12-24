import { it, expect } from "vitest";
import { account, admin } from "../local";
it("preserves hidden rows, serializes concurrent moves, rebalances gaps and rejects foreign anchors", async () => {
  const a = await account(),
    b = await account();
  try {
    const { data } = await a.db
      .from("tasks")
      .insert(
        [0, 1024, 2048, 3072, 4096].map((position, i) => ({ position, title: "ABCDE"[i], user_id: a.id })),
      )
      .select();
    const [first, hidden, third, fourth, last] = data!;
    const other = (await b.db.from("tasks").insert({ title: "foreign", user_id: b.id }).select().single())
      .data!;
    const move = (s: typeof first, t: typeof first, after = true) =>
      a.db.rpc("move_relative", {
        source_id: s.id,
        anchor_id: t.id,
        source_version: s.updated_at,
        anchor_version: t.updated_at,
        place_after: after,
        sort_mode: "manual",
      });
    const rows = async () => (await a.db.from("tasks").select().order("position").order("id")).data!;
    expect((await move(last, other)).error).toBeTruthy();
    const results = await Promise.all([move(last, first), move(last, third)]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    expect(results.find((r) => !r.error)?.data).toBe(1);
    expect((await rows()).filter((t) => t.id !== last.id).map((t) => t.title)).toEqual(["A", "B", "C", "D"]);
    expect((await rows()).find((t) => t.id === hidden.id)?.updated_at).toBe(hidden.updated_at);
    await a.db.from("tasks").update({ position: 1 }).eq("id", hidden.id);
    expect((await move(fourth, first)).data).toBeGreaterThan(1);
    const ordered = await rows();
    expect(ordered.slice(0, 3).map((t) => t.title)).toEqual(["A", "D", "B"]);
    expect((await move(ordered.at(-1)!, ordered[0], false)).data).toBe(1);
    expect((await rows())[0].id).toBe(ordered.at(-1)!.id);
  } finally {
    for (const user of [a, b]) await admin.auth.admin.deleteUser(user.id);
  }
});
