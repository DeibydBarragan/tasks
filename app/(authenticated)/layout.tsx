import { redirect } from "next/navigation";
import { getDictionary } from "@/lib/i18n/server";
import { getUserAndProfile, getStreak } from "@/lib/queries";
import { AppShell } from "@/components/app-shell";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const [{ lang }, streak] = await Promise.all([getDictionary(), getStreak()]);
  return (
    <AppShell key={user.id} lang={lang} name={profile?.name} streak={streak}>
      {children}
    </AppShell>
  );
}
