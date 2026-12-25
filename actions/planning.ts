"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionUser } from "@/lib/queries";
import type { Planning } from "@/lib/planning";

async function client() {
  const { user, supabase } = await getSessionUser();
  if (!user) throw Error("auth");
  return supabase;
}
export async function getPlanning(first: string, last: string) {
  const db = await client();
  const { data, error } = await db.rpc("planning_window", {
    first_day: z.iso.date().parse(first),
    last_day: z.iso.date().parse(last),
  });
  if (error || !data) throw Error("Planning unavailable");
  return data as Planning;
}
export async function planTask(id: string) {
  const db = await client();
  const { data, error } = await db
    .from("tasks")
    .select("id,title,estimated_hours")
    .eq("id", z.uuid().parse(id))
    .eq("status", "pending")
    .is("deleted_at", null)
    .is("archived_at", null)
    .single();
  if (error || !data) throw Error("Task unavailable");
  return data as { id: string; title: string; estimated_hours: number | null };
}
const key = { id: z.uuid(), version: z.number().int().positive() };
const block = z.union([
  z.object({ ...key, remove: z.literal(true) }),
  z
    .object({
      id: z.uuid().optional(),
      version: z.number().int().positive().optional(),
      kind: z.enum(["work", "break"]),
      task_id: z.uuid().nullable(),
      starts_at: z.iso.datetime(),
      ends_at: z.iso.datetime(),
      all: z.boolean(),
      allow_overlap: z.boolean(),
    })
    .refine((x) => Date.parse(x.ends_at) > Date.parse(x.starts_at) && (!x.id || !!x.version)),
]);
export async function changeBlock(value: unknown) {
  const db = await client();
  const parsed = block.safeParse(value);
  if (!parsed.success) return "invalid";
  const { error } = await db.rpc("change_block", { payload: parsed.data });
  if (error)
    return error.message === "overlap" ? "overlap" : error.message === "conflict" ? "conflict" : "invalid";
  revalidatePath("/(authenticated)", "layout");
  return "ok";
}
const minutes = z.number().int().min(0).max(1440);
export async function saveAvailability(value: unknown) {
  const db = await client();
  const parsed = z
    .object({
      week_day: z.number().int().min(0).max(6),
      hours_minutes: z.array(minutes).length(7),
      special: z.iso.date().nullable(),
      override_minutes: minutes.nullable(),
    })
    .safeParse(value);
  if (!parsed.success) return false;
  const { error } = await db.rpc("set_capacity", parsed.data);
  if (error) return false;
  revalidatePath("/(authenticated)", "layout");
  return true;
}
