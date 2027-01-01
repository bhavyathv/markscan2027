import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/env";
import { getTeacherSettingsWithLogo } from "@/lib/settings";
import { SetupRequiredCard } from "@/components/SetupRequiredCard";
import { AppHeader } from "@/components/AppHeader";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequiredCard />;
  }

  const { settings, logoUrl, userEmail } = await getTeacherSettingsWithLogo();

  if (!userEmail) {
    redirect("/login");
  }

  return (
    <div className="min-h-screen flex flex-col bg-cream">
      <AppHeader
        collegeName={settings?.college_name}
        logoUrl={logoUrl}
        userEmail={userEmail}
      />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
