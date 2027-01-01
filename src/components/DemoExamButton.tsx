"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { DEMO_EXAM_TEMPLATE, DEMO_STUDENTS } from "@/lib/demo-data";
import { isMissingSerialNoColumnError } from "@/lib/validation";

export function DemoExamButton({
  teacherId,
  defaultMaxMarks,
  defaultPassMark,
}: {
  teacherId: string;
  defaultMaxMarks: number;
  defaultPassMark: number;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateDemo() {
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();

      const { data: exam, error: examError } = await supabase
        .from("exams")
        .insert({
          teacher_id: teacherId,
          ...DEMO_EXAM_TEMPLATE,
          max_marks: defaultMaxMarks,
          pass_mark: Math.min(defaultPassMark, defaultMaxMarks),
        })
        .select()
        .single();

      if (examError || !exam) {
        setError(examError?.message || "Could not create demo exam.");
        return;
      }

      const studentRows = DEMO_STUDENTS.map((s, idx) => ({
        exam_id: exam.id,
        teacher_id: teacherId,
        serial_no: idx + 1,
        register_number: s.register_number,
        roll_no: s.roll_no,
        name: s.name,
      }));

      let { error: studentsError } = await supabase
        .from("students")
        .insert(studentRows);

      if (isMissingSerialNoColumnError(studentsError)) {
        const fallbackRows = DEMO_STUDENTS.map((s) => ({
          exam_id: exam.id,
          teacher_id: teacherId,
          register_number: s.register_number,
          roll_no: s.roll_no,
          name: s.name,
        }));
        const fallbackRes = await supabase
          .from("students")
          .insert(fallbackRows);
        studentsError = fallbackRes.error;
      }

      if (studentsError) {
        setError(studentsError.message);
        return;
      }

      router.push(`/exams/${exam.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load demo exam.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handleCreateDemo}
        disabled={loading}
        className="btn-gold text-sm sm:text-base"
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Sparkles className="w-4 h-4" />
        )}
        {loading ? "Loading Demo..." : "Try Demo Exam"}
      </button>
      {error && <span className="text-xs text-red-200">{error}</span>}
    </div>
  );
}
