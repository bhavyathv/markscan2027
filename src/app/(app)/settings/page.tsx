import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getTeacherSettingsWithLogo } from "@/lib/settings";
import { SettingsForm } from "@/components/SettingsForm";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { settings, logoUrl } = await getTeacherSettingsWithLogo();

  return (
    <SettingsForm
      userId={user.id}
      initialSettings={settings}
      initialLogoUrl={logoUrl}
    />
  );
}
