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
  revalidatePath("/", "layout");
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

export async function saveRegionalPreferences(zone:string,retention:number){
 const db=await createClient()
 const {data:{user}}=await db.auth.getUser()
 if(!user)return failure("auth")
 if(!Number.isInteger(retention)||retention<1||retention>365)return failure("invalid")
 try{new Intl.DateTimeFormat("es",{timeZone:zone})}catch{return failure("invalid")}
 const {data,error}=await db.from("profiles").update({time_zone:zone,trash_days:retention}).eq("id",user.id).select("time_zone,trash_days").single()
 if(error||!data)return dbFailure(error)
 revalidatePath("/","layout")
 return success(data)
}
