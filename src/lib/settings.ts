import { createClient } from "@/lib/supabase/server";
import type { TeacherSettings } from "@/types/database";

export async function getTeacherSettingsWithLogo(): Promise<{
  settings: TeacherSettings | null;
  logoUrl: string | null;
  userEmail: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { settings: null, logoUrl: null, userEmail: null };
  }

  const { data } = await supabase
    .from("teacher_settings")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  let logoUrl: string | null = null;
  if (data?.college_logo_path) {
    const { data: signed } = await supabase.storage
      .from("college-assets")
      .createSignedUrl(data.college_logo_path, 3600);
    logoUrl = signed?.signedUrl ?? null;
  }

  return {
    settings: data as TeacherSettings | null,
    logoUrl,
    userEmail: user.email ?? null,
  };
}
