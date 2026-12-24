import { createClient } from "@supabase/supabase-js";
export const url = "http://127.0.0.1:54321";
if (process.env.NEXT_PUBLIC_SUPABASE_URL !== url) throw Error("Local Supabase only");
export const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});
export async function account() {
  const password = crypto.randomUUID();
  const email = password + "@example.test";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });
  const login = await db.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  return { id: data.user.id, email, password, db };
}
