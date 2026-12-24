"use server";
import { failure, success, dbFailure } from "@/lib/action-result";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { PALETTE_12 } from "@/lib/types";
import { LIST_ICON_KEYS } from "@/lib/list-icons";

const TASK_PATHS = ["/hoy", "/proximos", "/tareas", "/eisenhower", "/calendario"];

function revalidateTasks() {
  for (const p of TASK_PATHS) revalidatePath(p);
}

const listSchema = z.object({
  name: z.string().trim().min(1, "needName").max(40),
  icon: z.enum(LIST_ICON_KEYS as unknown as [string, ...string[]]),
  color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .refine(
      (v) =>
        (PALETTE_12 as readonly string[]).includes(v.toUpperCase()) ||
        (PALETTE_12 as readonly string[]).includes(v),
      "bad color",
    ),
});

export async function createList(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const parsed = listSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    icon: String(formData.get("icon") ?? "folder"),
    color: String(formData.get("color") ?? "#2563eb"),
  });
  if (!parsed.success) return failure("needName");

  // Posición al final
  const { count, error: countError } = await supabase
    .from("task_lists")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  if (countError) return dbFailure(countError);
  const { data, error } = await supabase
    .from("task_lists")
    .insert({
      user_id: user.id,
      ...parsed.data,
      color: parsed.data.color.toUpperCase(),
      position: count ?? 0,
    })
    .select()
    .single();
  if (error) {
    if (error.code === "23505") return failure("listExists");
    return failure("saveFail");
  }
  if (!data) return failure("notFound");
  revalidateTasks();
  return success(data);
}

export async function updateList(id: string, formData: FormData) {
  const supabase = await createClient();
  const parsed = listSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    icon: String(formData.get("icon") ?? "folder"),
    color: String(formData.get("color") ?? "#2563eb"),
  });
  if (!parsed.success) return failure("needName");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await supabase
    .from("task_lists")
    .update({ ...parsed.data, color: parsed.data.color.toUpperCase() })
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .maybeSingle();
  if (error) {
    if (error.code === "23505") return failure("listExists");
    return failure("saveFail");
  }
  if (!data) return failure("notFound");
  revalidateTasks();
  return success(data);
}

export async function deleteList(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await supabase
    .from("task_lists")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .maybeSingle();
  if (error || !data) return dbFailure(error);
  revalidateTasks();
  return success(data);
}
