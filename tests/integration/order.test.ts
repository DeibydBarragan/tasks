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

it("rebalances only collisions, preserves distant versions and handles the integer boundary", async () => {
  const user = await account();
  try {
    const { data, error } = await user.db
      .from("tasks")
      .insert(
        [-9000, 0, 1, 9000, 13000, 2147483647].map((position, i) => ({
          user_id: user.id,
          title: String(i),
          position,
        })),
      )
      .select();
    expect(error).toBeNull();
    const [before, anchor, dense, distant, source, end] = data!;
    const move = (row: typeof before, target: typeof anchor) =>
      user.db.rpc("move_relative", {
        source_id: row.id,
        anchor_id: target.id,
        source_version: row.updated_at,
        anchor_version: target.updated_at,
        place_after: true,
        sort_mode: "manual",
      });
    expect((await move(source, anchor)).data).toBe(2);
    const read = async () => (await user.db.from("tasks").select().order("position")).data!;
    const updated = await read();
    expect(updated.map((t) => t.position)).toEqual([-9000, 0, 1024, 2048, 9000, 2147483647]);
    expect(updated[3].id).toBe(dense.id);
    for (const row of [before, anchor, distant, end])
      expect(updated.find((t) => t.id === row.id)?.updated_at).toBe(row.updated_at);
    expect((await move(before, end)).error).toBeNull();
    const last = (await read()).slice(-2);
    expect(last.map((t) => t.id)).toEqual([end.id, before.id]);
    expect(last[1].position - last[0].position).toBe(1024);
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
