import { redirect } from "next/navigation";
import { getUserAndProfile } from "@/lib/queries";
import { Recovery } from "@/components/recovery";
import { SettingsClient } from "@/components/settings-client";
import { FadeIn } from "@/components/ui/animated";

export default async function AjustesPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const providers = (user.app_metadata?.providers ?? []) as string[];

  return (
    <>
      <FadeIn>
        <SettingsClient
          name={profile?.name ?? null}
          email={user.email ?? null}
          hasPassword={providers.includes("email")}
        />
        <Recovery zone={profile?.hasZone ? profile.zone : ""} retention={profile?.retention ?? 30} />
      </FadeIn>
    </>
  );
}
