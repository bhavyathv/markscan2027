import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getTeacherSettingsWithLogo } from "@/lib/settings";
import { isMissingSerialNoColumnError } from "@/lib/validation";
import { ExamWorkspace } from "@/components/ExamWorkspace";
import type {
  Exam,
  ExamQuestion,
  MarkRow,
  Student,
  Submission,
} from "@/types/database";

export default async function ExamDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: exam } = await supabase
    .from("exams")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!exam) {
    notFound();
  }

  const { settings } = await getTeacherSettingsWithLogo();

  // Preserve sequential S.No order; detect missing serial_no cleanly
  let students: Student[] = [];
  let missingSerialNoColumn = false;

  const orderedRes = await supabase
    .from("students")
    .select("*")
    .eq("exam_id", id)
    .order("serial_no", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true })
    .order("register_number", { ascending: true });

  if (orderedRes.error && isMissingSerialNoColumnError(orderedRes.error)) {
    missingSerialNoColumn = true;
    const fallbackRes = await supabase
      .from("students")
      .select("*")
      .eq("exam_id", id)
      .order("created_at", { ascending: true })
      .order("register_number", { ascending: true });
    students = (fallbackRes.data ?? []) as Student[];
  } else {
    students = (orderedRes.data ?? []) as Student[];
  }

  const [{ data: questions }, { data: marks }, { data: submissions }] =
    await Promise.all([
      supabase
        .from("exam_questions")
        .select("*")
        .eq("exam_id", id)
        .order("display_order", { ascending: true }),
      supabase.from("marks").select("*").eq("exam_id", id),
      supabase
        .from("submissions")
        .select("*")
        .eq("exam_id", id)
        .order("updated_at", { ascending: false }),
    ]);

  return (
    <ExamWorkspace
      teacherId={user.id}
      collegeName={settings?.college_name}
      initialExam={exam as Exam}
      initialStudents={students}
      initialQuestions={(questions ?? []) as ExamQuestion[]}
      initialMarks={(marks ?? []) as MarkRow[]}
      initialSubmissions={(submissions ?? []) as Submission[]}
      missingSerialNoColumn={missingSerialNoColumn}
    />
  );
}
