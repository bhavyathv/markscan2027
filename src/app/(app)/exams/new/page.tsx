import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getTeacherSettingsWithLogo } from "@/lib/settings";
import { ExamForm } from "@/components/ExamForm";

export default async function NewExamPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { settings } = await getTeacherSettingsWithLogo();

  return (
    <div className="max-w-3xl animate-fade-in">
      <ExamForm
        teacherId={user.id}
        mode="create"
        defaultMaxMarks={settings?.default_max_marks ?? 50}
        defaultPassMark={settings?.default_pass_mark ?? 25}
      />
    </div>
  );
}
