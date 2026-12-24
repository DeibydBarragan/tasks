"use server";
import { failure, success, dbFailure } from "@/lib/action-result";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function updateProfile(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return failure("needName");
  const { data, error } = await supabase
    .from("profiles")
    .update({ name })
    .eq("id", user.id)
    .select()
    .maybeSingle();
  if (!data) return dbFailure(error);
  if (error) return failure("saveFail");
  revalidatePath("/ajustes");
  return success(data);
}

export async function deleteAccount() {
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_my_account");
  if (error) return failure("deleteFail");
  const result = await supabase.auth.signOut({ scope: "local" });
  if (result.error) console.warn("Local sign-out failed after deletion");
  redirect("/login");
}

/** Crea o cambia la contraseña del usuario logueado (p. ej. cuentas de Google). */
export async function setPassword(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const password = String(formData.get("password") ?? "");
  if (password.length < 6) return failure("needPassword");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    console.error("setPassword failed:", error.message);
    return { ...failure("saveFail"), detail: error.message };
  }
  return success(null);
}
