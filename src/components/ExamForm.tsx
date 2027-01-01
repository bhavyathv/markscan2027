"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Save, ArrowLeft, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { examSchema, buildExcelFilename } from "@/lib/validation";
import type { Exam } from "@/types/database";

interface ExamFormProps {
  teacherId: string;
  mode: "create" | "edit";
  initialExam?: Exam;
  defaultMaxMarks?: number;
  defaultPassMark?: number;
  onSaved?: (exam: Exam) => void;
}

const CAT_PRESETS = ["CAT 1", "CAT 2", "CAT 3", "Model Examination"];
const YEAR_OPTIONS = ["I", "II", "III", "IV"];
const SEM_OPTIONS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

export function ExamForm({
  teacherId,
  mode,
  initialExam,
  defaultMaxMarks = 50,
  defaultPassMark = 25,
  onSaved,
}: ExamFormProps) {
  const router = useRouter();
  const [catType, setCatType] = useState<string>(
    initialExam?.cat_type ?? "CAT 1"
  );
  const [year, setYear] = useState(initialExam?.year ?? "III");
  const [department, setDepartment] = useState(initialExam?.department ?? "");
  const [section, setSection] = useState(initialExam?.section ?? "A");
  const [subjectCode, setSubjectCode] = useState(
    initialExam?.subject_code ?? ""
  );
  const [subjectTitle, setSubjectTitle] = useState(
    initialExam?.subject_title ?? ""
  );
  const [semester, setSemester] = useState(initialExam?.semester ?? "V");
  const [examDate, setExamDate] = useState(
    initialExam?.exam_date ?? new Date().toISOString().slice(0, 10)
  );
  const [maxMarks, setMaxMarks] = useState(
    String(initialExam?.max_marks ?? defaultMaxMarks)
  );
  const [passMark, setPassMark] = useState(
    String(initialExam?.pass_mark ?? defaultPassMark)
  );
  const [allowDecimals, setAllowDecimals] = useState(
    Boolean(initialExam?.allow_decimal_marks)
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const previewFilename = buildExcelFilename({
    cat_type: catType,
    subject_code: subjectCode || "SUBCODE",
    year: year || "YR",
    department: department || "DEPT",
    section: section || "SEC",
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = examSchema.safeParse({
      cat_type: catType,
      year,
      department,
      section,
      subject_code: subjectCode.toUpperCase(),
      subject_title: subjectTitle,
      semester,
      exam_date: examDate,
      max_marks: maxMarks,
      pass_mark: passMark,
      allow_decimal_marks: allowDecimals,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Please check your inputs.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const basePayload = {
        cat_type: parsed.data.cat_type,
        year: parsed.data.year,
        department: parsed.data.department,
        section: parsed.data.section,
        subject_code: parsed.data.subject_code,
        subject_title: parsed.data.subject_title,
        semester: parsed.data.semester,
        exam_date: parsed.data.exam_date,
        max_marks: parsed.data.max_marks,
        pass_mark: parsed.data.pass_mark,
      };

      if (mode === "create") {
        let res = await supabase
          .from("exams")
          .insert({
            teacher_id: teacherId,
            ...basePayload,
            allow_decimal_marks: allowDecimals,
          })
          .select()
          .single();

        // Fallback if migration 003 hasn't been run yet
        if (
          res.error &&
          (res.error.code === "PGRST204" || res.error.code === "42703") &&
          res.error.message?.includes("allow_decimal_marks")
        ) {
          res = await supabase
            .from("exams")
            .insert({
              teacher_id: teacherId,
              ...basePayload,
            })
            .select()
            .single();
        }

        if (res.error || !res.data) {
          setError(
            res.error?.message?.includes("exams_cat_type_check")
              ? "To save custom exam names (like Model Examination), run supabase/migrations/003_question_wise_marks.sql in Supabase SQL Editor first."
              : res.error?.message || "Could not create exam."
          );
          return;
        }

        if (onSaved) {
          onSaved(res.data as Exam);
        } else {
          router.push(`/exams/${res.data.id}`);
          router.refresh();
        }
      } else if (initialExam) {
        let res = await supabase
          .from("exams")
          .update({
            ...basePayload,
            allow_decimal_marks: allowDecimals,
          })
          .eq("id", initialExam.id)
          .select()
          .single();

        if (
          res.error &&
          (res.error.code === "PGRST204" || res.error.code === "42703") &&
          res.error.message?.includes("allow_decimal_marks")
        ) {
          res = await supabase
            .from("exams")
            .update(basePayload)
            .eq("id", initialExam.id)
            .select()
            .single();
        }

        if (res.error || !res.data) {
          setError(
            res.error?.message?.includes("exams_cat_type_check")
              ? "To save custom exam names (like Model Examination), run supabase/migrations/003_question_wise_marks.sql in Supabase SQL Editor first."
              : res.error?.message || "Could not update exam."
          );
          return;
        }

        setSuccess("Exam details updated!");
        if (onSaved) onSaved(res.data as Exam);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {mode === "create" && (
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="btn-secondary text-sm px-3 py-2"
            aria-label="Back to dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </Link>
          <div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-burgundy">
              Create New CAT Exam
            </h1>
            <p className="text-sm text-muted">
              Fill in the exam details. You can edit any of these later.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900">
          {success}
        </div>
      )}

      <div className="card p-6 space-y-5">
        {/* Exam Name / Type (flexible presets + custom name) */}
        <div className="space-y-2.5">
          <label
            htmlFor="catTypeInput"
            className="block text-sm font-semibold text-ink"
          >
            Examination Name
          </label>
          <div className="flex flex-wrap gap-2">
            {CAT_PRESETS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setCatType(option)}
                className={`py-2 px-3.5 rounded-xl font-bold text-xs border transition-all cursor-pointer ${
                  catType === option
                    ? "bg-maroon text-white border-maroon shadow-sm"
                    : "bg-cream text-burgundy border-[#D9C6CC] hover:border-maroon"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <input
            id="catTypeInput"
            type="text"
            required
            value={catType}
            onChange={(e) => setCatType(e.target.value)}
            placeholder="CAT 1, CAT 2, Model Examination, etc."
            className="input-field max-w-md"
          />
          <p className="text-xs text-muted">
            No question paper upload is required — you can configure questions
            manually in Step 2.
          </p>
        </div>

        {/* Class info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="year" className="block text-sm font-semibold text-ink mb-1.5">
              Year
            </label>
            <select
              id="year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="input-field"
            >
              {YEAR_OPTIONS.map((y) => (
                <option key={y} value={y}>
                  {y} Year
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="department"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Department
            </label>
            <input
              id="department"
              type="text"
              required
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="e.g., CSE, ECE, MECH"
              className="input-field"
            />
          </div>

          <div>
            <label
              htmlFor="section"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Section
            </label>
            <input
              id="section"
              type="text"
              required
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="e.g., A"
              className="input-field"
            />
          </div>
        </div>

        {/* Subject info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="subjectCode"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Subject Code
            </label>
            <input
              id="subjectCode"
              type="text"
              required
              value={subjectCode}
              onChange={(e) => setSubjectCode(e.target.value.toUpperCase())}
              placeholder="e.g., CS3501"
              className="input-field uppercase"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="subjectTitle"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Subject Title
            </label>
            <input
              id="subjectTitle"
              type="text"
              required
              value={subjectTitle}
              onChange={(e) => setSubjectTitle(e.target.value)}
              placeholder="e.g., Compiler Design"
              className="input-field"
            />
          </div>
        </div>

        {/* Semester, Date, Max & Pass Marks */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="semester"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Semester
            </label>
            <select
              id="semester"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="input-field"
            >
              {SEM_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  Sem {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="examDate"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Exam Date
            </label>
            <input
              id="examDate"
              type="date"
              required
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label
              htmlFor="maxMarks"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Maximum Marks
            </label>
            <input
              id="maxMarks"
              type="number"
              required
              min={1}
              max={500}
              step="0.5"
              value={maxMarks}
              onChange={(e) => setMaxMarks(e.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label
              htmlFor="passMark"
              className="block text-sm font-semibold text-ink mb-1.5"
            >
              Pass Mark
            </label>
            <input
              id="passMark"
              type="number"
              required
              min={0}
              max={500}
              step="0.5"
              value={passMark}
              onChange={(e) => setPassMark(e.target.value)}
              className="input-field"
            />
          </div>
        </div>

        {/* Decimal marks toggle */}
        <label className="inline-flex items-center gap-2.5 text-sm text-ink cursor-pointer select-none">
          <input
            type="checkbox"
            checked={allowDecimals}
            onChange={(e) => setAllowDecimals(e.target.checked)}
            className="w-4 h-4 accent-maroon rounded"
          />
          <span>
            Allow decimal marks (e.g., <code>1.5</code>, <code>6.5</code>)
          </span>
        </label>

        {/* Excel filename preview */}
        <div className="rounded-xl bg-cream border border-[#E5D6DC] px-4 py-3 text-xs text-muted flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <span>Excel export filename preview:</span>
          <code className="font-mono font-semibold text-burgundy break-all">
            {previewFilename}
          </code>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="btn-primary px-6 py-2.5"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saving
              ? "Saving..."
              : mode === "create"
                ? "Create Exam & Add Class List"
                : "Save Changes"}
          </button>
        </div>
      </div>
    </form>
  );
}
