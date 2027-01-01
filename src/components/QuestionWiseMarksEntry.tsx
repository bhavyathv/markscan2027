"use client";

import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Save,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Camera,
  FileSpreadsheet,
  ArrowRight,
  GitBranch,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  computeDetailedStudentMarks,
  formatPartLabel,
  getOrderedParts,
} from "@/lib/marks-math";
import { isMissingOptionalColumnError } from "@/lib/validation";
import { AnswerSheetScanner } from "@/components/AnswerSheetScanner";
import { MarksManager } from "@/components/MarksManager";
import type {
  Exam,
  ExamQuestion,
  MarkRow,
  Student,
  Submission,
} from "@/types/database";

interface QuestionWiseMarksEntryProps {
  exam: Exam;
  teacherId: string;
  students: Student[];
  questions: ExamQuestion[];
  marks: MarkRow[];
  submissions: Submission[];
  initialStudentId?: string | null;
  onMarksSaved: (updatedMarks: MarkRow[], studentId: string, isAbsent: boolean) => void;
  onSubmissionSaved: (marks: MarkRow[], submission: Submission) => void;
  onExamUpdated: (exam: Exam) => void;
  onStudentsUpdated: (students: Student[]) => void;
  onGoToQuestionPaper: () => void;
  onViewMarksheet: (studentId: string) => void;
}

function buildInitialDrafts(
  marks: MarkRow[],
  studentId: string
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const m of marks) {
    if (m.student_id === studentId) {
      map[m.question_id] =
        m.mark_obtained === null || m.mark_obtained === undefined
          ? ""
          : String(m.mark_obtained);
    }
  }
  return map;
}

export function QuestionWiseMarksEntry({
  exam,
  teacherId,
  students,
  questions,
  marks,
  submissions,
  initialStudentId,
  onMarksSaved,
  onSubmissionSaved,
  onExamUpdated,
  onStudentsUpdated,
  onGoToQuestionPaper,
  onViewMarksheet,
}: QuestionWiseMarksEntryProps) {
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    initialStudentId && students.some((s) => s.id === initialStudentId)
      ? initialStudentId
      : students[0]?.id ?? ""
  );
  // Keep unsaved drafts in state per student so navigating between students NEVER loses entered marks!
  const [draftsByStudent, setDraftsByStudent] = useState<
    Record<string, Record<string, string>>
  >(() => {
    const all: Record<string, Record<string, string>> = {};
    for (const s of students) {
      all[s.id] = buildInitialDrafts(marks, s.id);
    }
    return all;
  });
  const [absentDrafts, setAbsentDrafts] = useState<Record<string, boolean>>(
    () => {
      const m: Record<string, boolean> = {};
      for (const s of students) m[s.id] = s.is_absent;
      return m;
    }
  );
  const [dirtyStudents, setDirtyStudents] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [extraTool, setExtraTool] = useState<"none" | "scanner" | "sheet">("none");

  const allowDecimals = Boolean(exam.allow_decimal_marks);

  const studentIdx = Math.max(
    0,
    students.findIndex((s) => s.id === selectedStudentId)
  );
  const activeStudent = students[studentIdx] ?? null;

  const activeDraft = useMemo(() => {
    if (!activeStudent) return {};
    return draftsByStudent[activeStudent.id] ?? buildInitialDrafts(marks, activeStudent.id);
  }, [activeStudent, draftsByStudent, marks]);

  const activeIsAbsent = activeStudent
    ? absentDrafts[activeStudent.id] ?? activeStudent.is_absent
    : false;

  const numericMarksMap = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const q of questions) {
      const raw = (activeDraft[q.id] ?? "").trim();
      if (raw === "") {
        map[q.id] = null;
      } else {
        const val = Number(raw);
        map[q.id] = Number.isFinite(val) ? val : null;
      }
    }
    return map;
  }, [activeDraft, questions]);

  const calc = useMemo(() => {
    return computeDetailedStudentMarks(
      questions,
      numericMarksMap,
      null,
      Number(exam.max_marks),
      Number(exam.pass_mark),
      activeIsAbsent
    );
  }, [questions, numericMarksMap, exam.max_marks, exam.pass_mark, activeIsAbsent]);

  const decimalErrors = useMemo(() => {
    if (allowDecimals) return [] as string[];
    const list: string[] = [];
    for (const q of questions) {
      const val = numericMarksMap[q.id];
      if (typeof val === "number" && !Number.isInteger(val)) {
        list.push(`Q${q.question_number} (${val}) — decimals disabled`);
      }
    }
    return list;
  }, [allowDecimals, questions, numericMarksMap]);

  const existingConfirmedIds = useMemo(() => {
    const s = new Set<string>();
    for (const sub of submissions) {
      if (sub.status === "confirmed" && sub.student_id) s.add(sub.student_id);
    }
    for (const m of marks) {
      if (m.mark_obtained !== null && m.mark_obtained !== undefined) {
        s.add(m.student_id);
      }
    }
    return s;
  }, [submissions, marks]);

  const orderedParts = useMemo(() => getOrderedParts(questions), [questions]);

  function setQuestionMark(questionId: string, value: string) {
    if (!activeStudent) return;
    setError(null);
    setSuccess(null);
    setDraftsByStudent((prev) => ({
      ...prev,
      [activeStudent.id]: {
        ...(prev[activeStudent.id] ?? buildInitialDrafts(marks, activeStudent.id)),
        [questionId]: value,
      },
    }));
    setDirtyStudents((prev) => new Set(prev).add(activeStudent.id));
  }

  function selectOptionalBranch(
    groupQuestions: ExamQuestion[],
    selectedBranch: string | null
  ) {
    if (!activeStudent) return;
    setDraftsByStudent((prev) => {
      const current = {
        ...(prev[activeStudent.id] ?? buildInitialDrafts(marks, activeStudent.id)),
      };
      for (const q of groupQuestions) {
        const br = (q.either_or_branch ?? "").toLowerCase();
        if (selectedBranch === null || br !== selectedBranch) {
          current[q.id] = ""; // Keep unattempted alternative EMPTY, never 0
        }
      }
      return { ...prev, [activeStudent.id]: current };
    });
    setDirtyStudents((prev) => new Set(prev).add(activeStudent.id));
  }

  function toggleAbsent() {
    if (!activeStudent) return;
    setAbsentDrafts((prev) => ({
      ...prev,
      [activeStudent.id]: !activeIsAbsent,
    }));
    setDirtyStudents((prev) => new Set(prev).add(activeStudent.id));
  }

  async function handleSaveStudent(goNext = false) {
    if (!activeStudent) return;
    setError(null);
    setSuccess(null);

    if (!activeIsAbsent) {
      if (calc.negativeQuestions.length > 0) {
        setError(`Marks cannot be negative: ${calc.negativeQuestions.join(", ")}.`);
        return;
      }
      if (calc.exceededQuestions.length > 0) {
        setError(`Marks exceed maximum allowed: ${calc.exceededQuestions.join(", ")}.`);
        return;
      }
      if (decimalErrors.length > 0) {
        setError(
          `Decimal marks are turned off for this exam (${decimalErrors.join(", ")}). Enable decimals in Exam Details or Question Paper if needed.`
        );
        return;
      }
      if (calc.bothBranchesGroups.length > 0) {
        setError(
          `Both alternatives contain marks in ${calc.bothBranchesGroups.join(", ")}. Clear the unattempted option before saving.`
        );
        return;
      }
    }

    setSaving(true);
    try {
      const supabase = createClient();

      // Persist attendance toggle
      const { error: stuErr } = await supabase
        .from("students")
        .update({ is_absent: activeIsAbsent })
        .eq("id", activeStudent.id);
      if (stuErr) throw stuErr;

      const baseRows = questions.map((q) => {
        const val = activeIsAbsent ? null : numericMarksMap[q.id];
        return {
          exam_id: exam.id,
          teacher_id: teacherId,
          student_id: activeStudent.id,
          question_id: q.id,
          mark_obtained: val,
          is_unclear: false,
        };
      });

      const withAttempted = baseRows.map((row) => ({
        ...row,
        is_attempted: row.mark_obtained !== null,
      }));

      let saveRes = await supabase
        .from("marks")
        .upsert(withAttempted, { onConflict: "student_id,question_id" })
        .select();

      if (saveRes.error && isMissingOptionalColumnError(saveRes.error, "is_attempted")) {
        saveRes = await supabase
          .from("marks")
          .upsert(baseRows, { onConflict: "student_id,question_id" })
          .select();
      }

      if (saveRes.error) throw saveRes.error;

      // Also sync confirmed submission total so any legacy views/exports stay 100% in sync!
      const totalVal = activeIsAbsent ? null : calc.overallObtained;
      const existingSub = submissions.find(
        (s) => s.student_id === activeStudent.id && s.status === "confirmed"
      );
      const subPayload = {
        exam_id: exam.id,
        teacher_id: teacherId,
        student_id: activeStudent.id,
        extracted_register_number: activeStudent.register_number,
        extracted_roll_no: activeStudent.roll_no ?? "",
        extracted_subject_code: exam.subject_code,
        extracted_subject_title: exam.subject_title,
        grand_total_numbers: totalVal,
        computed_total: totalVal,
        status: "confirmed" as const,
      };
      if (existingSub) {
        await supabase.from("submissions").update(subPayload).eq("id", existingSub.id);
      } else if (activeIsAbsent || totalVal !== null) {
        await supabase.from("submissions").insert(subPayload);
      }

      onMarksSaved(
        (saveRes.data ?? []) as MarkRow[],
        activeStudent.id,
        activeIsAbsent
      );
      setDirtyStudents((prev) => {
        const next = new Set(prev);
        next.delete(activeStudent.id);
        return next;
      });
      setSuccess(`Saved question-wise marks for ${activeStudent.name}!`);

      if (goNext && studentIdx < students.length - 1) {
        setSelectedStudentId(students[studentIdx + 1].id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save question-wise marks."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Prominent Answer Sheet Upload & Consolidated Import Strip */}
      <div className="card p-4 bg-cream/60 border-gold/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-burgundy">
          <strong>Speed up marks entry:</strong> Upload an individual
          student&apos;s scanned answer sheet (PDF / JPG / PNG, single or
          multi-page) to extract awarded marks automatically, or import a
          consolidated marksheet.
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              setExtraTool((t) => (t === "scanner" ? "none" : "scanner"))
            }
            className={`btn-primary text-xs px-4 py-2.5 ${
              extraTool === "scanner" ? "ring-2 ring-gold" : ""
            }`}
          >
            <Camera className="w-4 h-4" />
            UPLOAD INDIVIDUAL ANSWER SHEET
          </button>
          <button
            type="button"
            onClick={() =>
              setExtraTool((t) => (t === "sheet" ? "none" : "sheet"))
            }
            className={`btn-secondary text-xs px-3.5 py-2.5 ${
              extraTool === "sheet"
                ? "bg-burgundy text-white border-burgundy hover:bg-burgundy"
                : ""
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Import Consolidated Sheet
          </button>
        </div>
      </div>

      {extraTool === "scanner" && (
        <AnswerSheetScanner
          exam={exam}
          teacherId={teacherId}
          students={students}
          questions={questions}
          selectedStudent={activeStudent}
          existingConfirmedStudentIds={existingConfirmedIds}
          onSaved={(savedMarks, submission) => {
            onSubmissionSaved(savedMarks, submission);
            if (submission.student_id) {
              setDraftsByStudent((prev) => ({
                ...prev,
                [submission.student_id!]: buildInitialDrafts(
                  savedMarks,
                  submission.student_id!
                ),
              }));
            }
          }}
        />
      )}

      {extraTool === "sheet" && (
        <MarksManager
          exam={exam}
          teacherId={teacherId}
          students={students}
          initialSubmissions={submissions}
          onExamUpdated={onExamUpdated}
          onStudentsUpdated={onStudentsUpdated}
        />
      )}

      {/* Guards */}
      {questions.length === 0 ? (
        <div className="card p-8 text-center space-y-4">
          <h3 className="font-serif text-xl font-bold text-burgundy">
            No Question Structure Configured Yet
          </h3>
          <p className="text-sm text-muted max-w-md mx-auto">
            Create your sections (Part A, Part B, Part C, optional either-or
            groups) manually or upload a question paper first — then you can
            enter question-wise marks for every student.
          </p>
          <button
            type="button"
            onClick={onGoToQuestionPaper}
            className="btn-primary text-sm"
          >
            Configure Question Paper Structure
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : students.length === 0 ? (
        <div className="card p-8 text-center text-sm text-muted">
          Please import your class list first in the <strong>Class List</strong>{" "}
          tab before entering marks.
        </div>
      ) : (
        <div className="space-y-5">
          {error && (
            <div className="rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{success}</span>
            </div>
          )}

          {/* Student Switcher Bar */}
          <div className="card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={studentIdx <= 0}
                onClick={() => setSelectedStudentId(students[studentIdx - 1].id)}
                className="btn-secondary text-xs px-3 py-2"
              >
                <ChevronLeft className="w-4 h-4" />
                Prev
              </button>

              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="input-field py-2 text-sm min-w-[260px] max-w-md font-semibold"
              >
                {students.map((s, i) => {
                  const isDirty = dirtyStudents.has(s.id);
                  const hasSaved = marks.some(
                    (m) => m.student_id === s.id && m.mark_obtained !== null
                  );
                  return (
                    <option key={s.id} value={s.id}>
                      #{typeof s.serial_no === "number" ? s.serial_no : i + 1} ·{" "}
                      {s.register_number} · {s.name}
                      {isDirty ? " (unsaved)" : hasSaved ? " ✓" : ""}
                    </option>
                  );
                })}
              </select>

              <button
                type="button"
                disabled={studentIdx >= students.length - 1}
                onClick={() => setSelectedStudentId(students[studentIdx + 1].id)}
                className="btn-secondary text-xs px-3 py-2"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {activeStudent && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleAbsent}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold border cursor-pointer transition-colors ${
                    activeIsAbsent
                      ? "bg-amber-200 text-amber-950 border-amber-400"
                      : "bg-emerald-50 text-emerald-900 border-emerald-300"
                  }`}
                >
                  {activeIsAbsent ? "Marked Absent (AB)" : "Present"}
                </button>
                <button
                  type="button"
                  onClick={() => onViewMarksheet(activeStudent.id)}
                  className="btn-secondary text-xs px-3.5 py-2"
                >
                  View Marksheet
                </button>
              </div>
            )}
          </div>

          {/* Active Student Details Header */}
          {activeStudent && (
            <div className="card overflow-hidden">
              <div className="bg-burgundy text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="text-[11px] uppercase tracking-wider text-gold-light font-semibold">
                    Student Details ·{" "}
                    {dirtyStudents.has(activeStudent.id)
                      ? "Unsaved changes"
                      : "Saved in Supabase"}
                  </div>
                  <div className="font-serif text-xl font-bold">
                    {activeStudent.name}
                  </div>
                  <div className="text-xs text-white/85 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      S.No:{" "}
                      <strong>
                        {typeof activeStudent.serial_no === "number"
                          ? activeStudent.serial_no
                          : studentIdx + 1}
                      </strong>
                    </span>
                    <span className="font-mono">
                      Reg No: <strong>{activeStudent.register_number}</strong>
                    </span>
                    <span>
                      Roll No: <strong>{activeStudent.roll_no?.trim() || "-"}</strong>
                    </span>
                  </div>
                </div>

                {/* Live Overall Summary */}
                <div className="rounded-xl bg-white/10 border border-gold/40 px-4 py-2.5 text-right">
                  <div className="text-[10px] uppercase tracking-wider text-gold-light">
                    Live Overall Total
                  </div>
                  <div className="text-2xl font-bold">
                    {activeIsAbsent
                      ? "AB"
                      : calc.overallObtained !== null
                        ? `${calc.overallObtained} / ${calc.maxMarks}`
                        : `— / ${calc.maxMarks}`}
                  </div>
                  <div className="text-xs text-gold-light font-semibold">
                    {calc.percentage !== null ? `${calc.percentage}% · ` : ""}
                    {calc.result}
                  </div>
                </div>
              </div>

              {/* Warnings for either-or conflict / exceeded / negative / decimal */}
              {(calc.bothBranchesGroups.length > 0 ||
                calc.exceededQuestions.length > 0 ||
                calc.negativeQuestions.length > 0 ||
                decimalErrors.length > 0) && (
                <div className="mx-5 mt-4 rounded-xl bg-pass-edge-row border border-amber-400 p-3.5 text-xs text-amber-950 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Please fix before saving:
                  </div>
                  {calc.bothBranchesGroups.map((g) => (
                    <div key={g}>
                      Both alternatives in <strong>{g}</strong> contain marks!
                      Select only the attempted option so the other stays empty.
                    </div>
                  ))}
                  {calc.exceededQuestions.map((msg) => (
                    <div key={msg}>Exceeds maximum mark: {msg}</div>
                  ))}
                  {calc.negativeQuestions.map((msg) => (
                    <div key={msg}>Negative mark not allowed: {msg}</div>
                  ))}
                  {decimalErrors.map((msg) => (
                    <div key={msg}>{msg}</div>
                  ))}
                </div>
              )}

              {/* Question-wise sections */}
              <div className={`p-5 space-y-6 ${activeIsAbsent ? "opacity-50 pointer-events-none" : ""}`}>
                {orderedParts.map((part) => {
                  const sec = calc.sections.find((s) => s.part === part);
                  const partQs = questions.filter(
                    (q) => (q.part ?? "A").trim().toUpperCase() === part
                  );
                  const standaloneQs = partQs.filter((q) => !q.either_or_group);
                  const groupNames = Array.from(
                    new Set(
                      partQs
                        .map((q) => q.either_or_group)
                        .filter((g): g is string => Boolean(g))
                    )
                  );

                  return (
                    <div
                      key={part}
                      className="rounded-xl border border-[#DECED4] bg-cream/40 overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-gold-soft/80 border-b border-[#DECED4] flex items-center justify-between">
                        <h4 className="font-serif text-base font-bold text-burgundy">
                          {formatPartLabel(part)}
                        </h4>
                        <span className="text-sm font-bold text-burgundy">
                          {formatPartLabel(part)} Total:{" "}
                          {sec?.obtainedMarks !== null && sec?.obtainedMarks !== undefined
                            ? sec.obtainedMarks
                            : "—"}{" "}
                          / {sec?.maxMarks ?? 0}
                        </span>
                      </div>

                      <div className="p-4 space-y-4">
                        {/* Compulsory questions grid */}
                        {standaloneQs.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                            {standaloneQs.map((q) => {
                              const rawVal = activeDraft[q.id] ?? "";
                              const numVal = rawVal.trim() === "" ? null : Number(rawVal);
                              const bad =
                                numVal !== null &&
                                (!Number.isFinite(numVal) ||
                                  numVal < 0 ||
                                  numVal > Number(q.max_mark) ||
                                  (!allowDecimals && !Number.isInteger(numVal)));

                              return (
                                <div
                                  key={q.id}
                                  className={`rounded-xl border p-2.5 bg-white space-y-1 ${
                                    bad ? "border-red-400 bg-fail-row/40" : "border-[#DECED4]"
                                  }`}
                                >
                                  <label className="flex items-center justify-between text-xs font-bold text-burgundy">
                                    <span>Q{q.question_number}</span>
                                    <span className="text-muted font-medium">
                                      / {q.max_mark}
                                    </span>
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={Number(q.max_mark)}
                                    step={allowDecimals ? "0.5" : "1"}
                                    value={rawVal}
                                    onChange={(e) =>
                                      setQuestionMark(q.id, e.target.value)
                                    }
                                    placeholder="—"
                                    className="input-field py-1.5 px-2.5 text-sm font-bold text-center"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Optional Either-Or Groups */}
                        {groupNames.map((groupName) => {
                          const groupQs = partQs.filter(
                            (q) => q.either_or_group === groupName
                          );
                          const branches = Array.from(
                            new Set(
                              groupQs.map((q) => (q.either_or_branch ?? "a").toLowerCase())
                            )
                          );
                          const activeBranches = branches.filter((br) =>
                            groupQs.some(
                              (q) =>
                                (q.either_or_branch ?? "a").toLowerCase() === br &&
                                (activeDraft[q.id] ?? "").trim() !== ""
                            )
                          );
                          const isConflict = activeBranches.length > 1;

                          return (
                            <div
                              key={groupName}
                              className={`rounded-xl border p-3.5 space-y-3 ${
                                isConflict
                                  ? "border-amber-500 bg-pass-edge-row/60"
                                  : "border-[#DECED4] bg-white"
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-burgundy flex items-center gap-1.5">
                                  <GitBranch className="w-3.5 h-3.5 text-maroon" />
                                  Optional Group {groupName} (Answer any ONE)
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {branches.map((br) => {
                                    const selected =
                                      activeBranches.length === 1 &&
                                      activeBranches[0] === br;
                                    return (
                                      <button
                                        key={br}
                                        type="button"
                                        onClick={() =>
                                          selectOptionalBranch(groupQs, br)
                                        }
                                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border cursor-pointer ${
                                          selected
                                            ? "bg-maroon text-white border-maroon"
                                            : "bg-cream text-burgundy border-[#DECED4]"
                                        }`}
                                      >
                                        Attempted ({br})
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      selectOptionalBranch(groupQs, null)
                                    }
                                    className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold border border-[#DECED4] bg-white text-muted cursor-pointer hover:text-burgundy"
                                  >
                                    Clear
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                {groupQs.map((q) => {
                                  const rawVal = activeDraft[q.id] ?? "";
                                  const numVal = rawVal.trim() === "" ? null : Number(rawVal);
                                  const bad =
                                    numVal !== null &&
                                    (!Number.isFinite(numVal) ||
                                      numVal < 0 ||
                                      numVal > Number(q.max_mark) ||
                                      (!allowDecimals && !Number.isInteger(numVal)));

                                  return (
                                    <div
                                      key={q.id}
                                      className={`rounded-xl border p-2.5 space-y-1 ${
                                        bad
                                          ? "border-red-400 bg-fail-row/40"
                                          : "border-[#E5D6DC] bg-cream/30"
                                      }`}
                                    >
                                      <label className="flex items-center justify-between text-xs font-bold text-burgundy">
                                        <span>Q{q.question_number}</span>
                                        <span className="text-muted font-medium">
                                          / {q.max_mark}
                                        </span>
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={Number(q.max_mark)}
                                        step={allowDecimals ? "0.5" : "1"}
                                        value={rawVal}
                                        onChange={(e) =>
                                          setQuestionMark(q.id, e.target.value)
                                        }
                                        placeholder="Not attempted"
                                        className="input-field py-1.5 px-2.5 text-sm font-bold"
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Footer Note + Save Actions */}
              <div className="px-5 py-4 bg-cream border-t border-[#EADFE2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-muted">
                  Blank fields remain <strong>unentered / not attempted</strong>{" "}
                  (never converted to 0 silently). Type <code>0</code> explicitly
                  if a student scored zero.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveStudent(false)}
                    className="btn-secondary text-sm px-4 py-2"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    Save Marks
                  </button>
                  {studentIdx < students.length - 1 && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveStudent(true)}
                      className="btn-primary text-sm px-5 py-2"
                    >
                      Save &amp; Next Student
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
