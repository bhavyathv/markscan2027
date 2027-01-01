"use client";

import { useMemo, useState } from "react";
import {
  Upload,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  FileSpreadsheet,
  ArrowUpDown,
  Pencil,
  Check,
  X,
  Users,
  Trophy,
  BarChart3,
  Trash2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { normalizeRegisterNumber } from "@/lib/validation";
import type { Exam, Student, Submission } from "@/types/database";

interface MarksManagerProps {
  exam: Exam;
  teacherId: string;
  students: Student[];
  initialSubmissions: Submission[];
  onExamUpdated?: (exam: Exam) => void;
  onStudentsUpdated?: (students: Student[]) => void;
}

type MatchKind = "reg_match" | "roll_match" | "conflict" | "unmatched";

interface ReviewMarkRow {
  rowKey: string;
  rowNumber: number;
  extracted_register_number: string;
  extracted_roll_no: string;
  extracted_name: string;
  matched_student_id: string;
  match_kind: MatchKind;
  match_note: string | null;
  marks_input: string;
  is_absent: boolean;
  uncertain_reason: string | null;
  confirmed: boolean;
  skipped: boolean;
}

function normRoll(val: string | null | undefined): string {
  return (val ?? "").toLowerCase().replace(/[\s-]/g, "");
}

function formatRoll(val: string | null | undefined): string {
  const t = (val ?? "").trim();
  return t.length > 0 ? t : "-";
}

function matchExtractedRowToStudent(
  regRaw: string,
  rollRaw: string,
  students: Student[]
): { studentId: string; kind: MatchKind; note: string | null } {
  const reg = normalizeRegisterNumber(regRaw);
  const roll = normRoll(rollRaw);

  const byReg = reg
    ? students.find((s) => normalizeRegisterNumber(s.register_number) === reg)
    : undefined;

  const rollMatches = roll
    ? students.filter((s) => normRoll(s.roll_no) === roll && roll.length > 0)
    : [];
  const byRoll = rollMatches.length === 1 ? rollMatches[0] : undefined;

  if (byReg && byRoll && byReg.id !== byRoll.id) {
    return {
      studentId: "",
      kind: "conflict",
      note: `Conflict: Register No matches ${byReg.name}, but Roll No matches ${byRoll.name}. Select the correct student manually.`,
    };
  }
  if (byReg) {
    return { studentId: byReg.id, kind: "reg_match", note: null };
  }
  if (byRoll) {
    return {
      studentId: byRoll.id,
      kind: "roll_match",
      note: "Matched by Roll Number — please double-check student name.",
    };
  }
  if (rollMatches.length > 1) {
    return {
      studentId: "",
      kind: "conflict",
      note: "Multiple students share this Roll Number. Select manually.",
    };
  }
  return {
    studentId: "",
    kind: "unmatched",
    note: "No matching student in imported class list. Pick manually or skip row.",
  };
}

export function MarksManager({
  exam,
  teacherId,
  students,
  initialSubmissions,
  onExamUpdated,
  onStudentsUpdated,
}: MarksManagerProps) {
  const [submissions, setSubmissions] = useState<Submission[]>(
    initialSubmissions
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Review state
  const [reviewFilename, setReviewFilename] = useState<string | null>(null);
  const [subjectCode, setSubjectCode] = useState(exam.subject_code);
  const [subjectName, setSubjectName] = useState(exam.subject_title);
  const [subjectUncertain, setSubjectUncertain] = useState(false);
  const [reviewRows, setReviewRows] = useState<ReviewMarkRow[] | null>(null);

  // Results table state
  const [sortByRank, setSortByRank] = useState(false);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editMarkValue, setEditMarkValue] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const orderedStudents = useMemo(() => {
    return [...students].sort((a, b) => {
      const sa =
        typeof a.serial_no === "number" ? a.serial_no : Number.MAX_SAFE_INTEGER;
      const sb =
        typeof b.serial_no === "number" ? b.serial_no : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return a.register_number.localeCompare(b.register_number);
    });
  }, [students]);

  const studentById = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students) map.set(s.id, s);
    return map;
  }, [students]);

  const confirmedSubmissionByStudent = useMemo(() => {
    const map = new Map<string, Submission>();
    for (const sub of submissions) {
      if (sub.status === "confirmed" && sub.student_id) {
        map.set(sub.student_id, sub);
      }
    }
    return map;
  }, [submissions]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (students.length === 0) {
      setError("Please import the class list in Step 1 before uploading marks.");
      return;
    }

    setError(null);
    setSuccess(null);
    setUploading(true);
    setReviewRows(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/marksheet/parse", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not read the uploaded marksheet.");
        return;
      }

      const extractedRows = (json.rows ?? []) as Array<{
        rowNumber: number;
        register_number: string;
        roll_no: string;
        extracted_name: string;
        marks: number | null;
        is_absent: boolean;
        uncertain_reason: string | null;
      }>;

      if (extractedRows.length === 0) {
        setError("No marks rows could be extracted from this file.");
        return;
      }

      setReviewFilename(json.filename);
      setSubjectCode(json.subject_code || exam.subject_code);
      setSubjectName(json.subject_name || exam.subject_title);
      setSubjectUncertain(Boolean(json.subject_uncertain));

      const prepared: ReviewMarkRow[] = extractedRows.map((r, idx) => {
        const match = matchExtractedRowToStudent(
          r.register_number,
          r.roll_no,
          students
        );
        return {
          rowKey: `${r.rowNumber}-${idx}-${Date.now()}`,
          rowNumber: r.rowNumber,
          extracted_register_number: r.register_number,
          extracted_roll_no: r.roll_no,
          extracted_name: r.extracted_name,
          matched_student_id: match.studentId,
          match_kind: match.kind,
          match_note: match.note,
          marks_input:
            !r.is_absent && typeof r.marks === "number" ? String(r.marks) : "",
          is_absent: r.is_absent,
          uncertain_reason: r.uncertain_reason,
          confirmed: false,
          skipped: false,
        };
      });

      setReviewRows(prepared);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to extract marksheet."
      );
    } finally {
      setUploading(false);
    }
  }

  function updateReviewRow(
    rowKey: string,
    updater: (row: ReviewMarkRow) => ReviewMarkRow
  ) {
    setReviewRows((prev) => {
      if (!prev) return prev;
      return prev.map((r) => (r.rowKey === rowKey ? updater(r) : r));
    });
  }

  function getRowIssues(row: ReviewMarkRow, allRows: ReviewMarkRow[]): string[] {
    if (row.skipped) return [];
    const issues: string[] = [];

    if (!row.matched_student_id) {
      issues.push(
        row.match_kind === "conflict"
          ? row.match_note || "Student match conflict — choose manually."
          : "Unmatched student — choose from class list."
      );
    } else {
      const dupCount = allRows.filter(
        (other) =>
          !other.skipped && other.matched_student_id === row.matched_student_id
      ).length;
      if (dupCount > 1) {
        issues.push("Duplicate student entry in this marksheet.");
      }
    }

    if (!row.is_absent) {
      const trimmed = row.marks_input.trim();
      if (!trimmed) {
        issues.push("Marks missing — enter marks or mark Absent (AB).");
      } else {
        const val = Number(trimmed);
        if (!Number.isFinite(val)) {
          issues.push("Invalid marks value.");
        } else if (val < 0) {
          issues.push("Marks cannot be negative.");
        } else if (val > exam.max_marks) {
          issues.push(`Marks exceed maximum (${exam.max_marks}).`);
        }
      }
    }

    return issues;
  }

  const reviewStats = useMemo(() => {
    if (!reviewRows) {
      return {
        active: 0,
        confirmed: 0,
        unmatched: 0,
        duplicates: 0,
        issues: 0,
        readyToSave: false,
      };
    }

    const activeRows = reviewRows.filter((r) => !r.skipped);
    const idCounts = new Map<string, number>();
    for (const r of activeRows) {
      if (r.matched_student_id) {
        idCounts.set(
          r.matched_student_id,
          (idCounts.get(r.matched_student_id) ?? 0) + 1
        );
      }
    }

    let confirmed = 0;
    let unmatched = 0;
    let duplicates = 0;
    let issueRows = 0;

    for (const r of activeRows) {
      if (!r.matched_student_id) unmatched += 1;
      if (r.matched_student_id && (idCounts.get(r.matched_student_id) ?? 0) > 1) {
        duplicates += 1;
      }
      const issues = getRowIssues(r, reviewRows);
      if (issues.length > 0) issueRows += 1;
      if (r.confirmed && issues.length === 0) confirmed += 1;
    }

    return {
      active: activeRows.length,
      confirmed,
      unmatched,
      duplicates,
      issues: issueRows,
      readyToSave:
        activeRows.length > 0 &&
        confirmed === activeRows.length &&
        issueRows === 0 &&
        subjectCode.trim().length > 0 &&
        subjectName.trim().length > 0,
    };
  }, [reviewRows, subjectCode, subjectName, exam.max_marks]);

  async function refreshSubmissions() {
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from("submissions")
      .select("*")
      .eq("exam_id", exam.id)
      .order("updated_at", { ascending: false });

    if (!fetchErr && data) {
      setSubmissions(data as Submission[]);
    }
  }

  async function handleSaveVerifiedMarks() {
    if (!reviewRows || !reviewStats.readyToSave) return;

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const supabase = createClient();
      const activeRows = reviewRows.filter((r) => !r.skipped);
      const cleanCode = subjectCode.trim().toUpperCase();
      const cleanName = subjectName.trim();

      const updatedStudentsMap = new Map(students.map((s) => [s.id, s]));

      for (const row of activeRows) {
        const student = studentById.get(row.matched_student_id);
        if (!student) continue;

        const numericMark = row.is_absent ? null : Number(row.marks_input.trim());

        // Update student's absent status if marked AB in the verified marksheet
        if (student.is_absent !== row.is_absent) {
          await supabase
            .from("students")
            .update({ is_absent: row.is_absent })
            .eq("id", student.id);
          updatedStudentsMap.set(student.id, {
            ...student,
            is_absent: row.is_absent,
          });
        }

        const existingSub = confirmedSubmissionByStudent.get(student.id);
        const payload = {
          exam_id: exam.id,
          teacher_id: teacherId,
          student_id: student.id,
          original_filename: reviewFilename,
          extracted_register_number: student.register_number,
          extracted_roll_no: student.roll_no ?? "",
          extracted_subject_code: cleanCode,
          extracted_subject_title: cleanName,
          grand_total_numbers: numericMark,
          computed_total: numericMark,
          status: "confirmed" as const,
          warnings: [],
          unclear_fields: [],
          raw_ai_response: {
            source: "consolidated_marksheet",
            filename: reviewFilename,
            is_absent: row.is_absent,
            extracted_name: row.extracted_name,
          },
        };

        if (existingSub) {
          const { error: updErr } = await supabase
            .from("submissions")
            .update(payload)
            .eq("id", existingSub.id);
          if (updErr) throw updErr;
        } else {
          const { error: insErr } = await supabase
            .from("submissions")
            .insert(payload);
          if (insErr) throw insErr;
        }
      }

      // Sync exam subject code/title if teacher confirmed different values
      if (cleanCode !== exam.subject_code || cleanName !== exam.subject_title) {
        const { data: updatedExam } = await supabase
          .from("exams")
          .update({ subject_code: cleanCode, subject_title: cleanName })
          .eq("id", exam.id)
          .select()
          .single();
        if (updatedExam) {
          onExamUpdated?.(updatedExam as Exam);
        }
      }

      onStudentsUpdated?.(Array.from(updatedStudentsMap.values()));
      await refreshSubmissions();
      setReviewRows(null);
      setReviewFilename(null);
      setSuccess(
        `Saved verified marks for ${activeRows.length} student${activeRows.length === 1 ? "" : "s"}!`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save verified marks to Supabase."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveInlineEdit(student: Student) {
    const trimmed = editMarkValue.trim();
    const isAbsent = trimmed.toUpperCase() === "AB";
    const numVal = isAbsent ? null : Number(trimmed);

    if (!isAbsent && (trimmed === "" || !Number.isFinite(numVal) || numVal! < 0 || numVal! > exam.max_marks)) {
      setError(`Enter a number between 0 and ${exam.max_marks}, or AB for absent.`);
      return;
    }

    setEditSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      const existingSub = confirmedSubmissionByStudent.get(student.id);

      await supabase
        .from("students")
        .update({ is_absent: isAbsent })
        .eq("id", student.id);

      const payload = {
        exam_id: exam.id,
        teacher_id: teacherId,
        student_id: student.id,
        extracted_register_number: student.register_number,
        extracted_roll_no: student.roll_no ?? "",
        extracted_subject_code:
          existingSub?.extracted_subject_code || exam.subject_code,
        extracted_subject_title:
          existingSub?.extracted_subject_title || exam.subject_title,
        grand_total_numbers: numVal,
        computed_total: numVal,
        status: "confirmed" as const,
      };

      if (existingSub) {
        const { error: updErr } = await supabase
          .from("submissions")
          .update(payload)
          .eq("id", existingSub.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase
          .from("submissions")
          .insert(payload);
        if (insErr) throw insErr;
      }

      onStudentsUpdated?.(
        students.map((s) =>
          s.id === student.id ? { ...s, is_absent: isAbsent } : s
        )
      );
      await refreshSubmissions();
      setEditingStudentId(null);
      setSuccess(`Updated marks for ${student.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update marks.");
    } finally {
      setEditSaving(false);
    }
  }

  // Compute results, competition ranks (1, 2, 2, 4), stats & row colors
  const resultsData = useMemo(() => {
    const entries = orderedStudents.map((s, idx) => {
      const sub = confirmedSubmissionByStudent.get(s.id);
      const rawMark = sub?.grand_total_numbers ?? sub?.computed_total ?? null;
      const hasMark =
        !s.is_absent && typeof rawMark === "number" && Number.isFinite(rawMark);
      return {
        student: s,
        serialNo: typeof s.serial_no === "number" ? s.serial_no : idx + 1,
        subjectCode: sub?.extracted_subject_code || exam.subject_code,
        subjectName: sub?.extracted_subject_title || exam.subject_title,
        mark: hasMark ? rawMark : null,
        hasSubmission: Boolean(sub),
      };
    });

    const scoredMarks = entries
      .filter((e): e is typeof e & { mark: number } => e.mark !== null)
      .map((e) => e.mark)
      .sort((a, b) => b - a);

    const rankByMark = new Map<number, number>();
    scoredMarks.forEach((m, i) => {
      if (!rankByMark.has(m)) rankByMark.set(m, i + 1);
    });

    const withRank = entries.map((e) => ({
      ...e,
      rank: e.mark !== null ? rankByMark.get(e.mark) ?? null : null,
    }));

    const passed = withRank.filter(
      (e) => e.mark !== null && e.mark >= exam.pass_mark
    ).length;
    const avg =
      scoredMarks.length > 0
        ? scoredMarks.reduce((a, b) => a + b, 0) / scoredMarks.length
        : null;
    const topMark = scoredMarks.length > 0 ? scoredMarks[0] : null;
    const topScorers =
      topMark !== null
        ? withRank
            .filter((e) => e.mark === topMark)
            .map((e) => e.student.name)
            .join(", ")
        : null;
    const absentOrPending = withRank.filter((e) => e.mark === null);

    const displayed = sortByRank
      ? [...withRank].sort((a, b) => {
          if (a.rank === null && b.rank === null) return a.serialNo - b.serialNo;
          if (a.rank === null) return 1;
          if (b.rank === null) return -1;
          if (a.rank !== b.rank) return a.rank - b.rank;
          return a.student.register_number.localeCompare(
            b.student.register_number
          );
        })
      : withRank;

    return {
      rows: displayed,
      scoredCount: scoredMarks.length,
      passedCount: passed,
      passPct:
        scoredMarks.length > 0
          ? Math.round((passed / scoredMarks.length) * 1000) / 10
          : null,
      average: avg !== null ? Math.round(avg * 10) / 10 : null,
      topMark,
      topScorers,
      absentOrPending,
    };
  }, [orderedStudents, confirmedSubmissionByStudent, exam, sortByRank]);

  const subjectDiffers =
    subjectCode.trim().toUpperCase() !== exam.subject_code.toUpperCase() ||
    subjectName.trim().toLowerCase() !== exam.subject_title.toLowerCase();

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
          <span>{success}</span>
        </div>
      )}

      {/* Upload Marksheet Card */}
      <div className="card p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-xl font-bold text-burgundy">
              Upload Examination Marksheet
            </h2>
            <p className="text-sm text-muted mt-1">
              Upload a consolidated Excel, CSV, PDF, or scanned image
              marksheet. MarkScan extracts Subject Code, Subject Name, student
              identifiers &amp; marks, matches against your{" "}
              <strong>{students.length} imported students</strong>, and lets you
              verify every row before saving.
            </p>
          </div>
          <label
            className={`btn-primary text-sm whitespace-nowrap shrink-0 ${
              students.length === 0 ? "opacity-60 pointer-events-none" : ""
            }`}
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {uploading ? "Extracting..." : "Upload Marksheet"}
            <input
              type="file"
              accept=".xlsx,.csv,.pdf,image/png,image/jpeg,image/webp"
              onChange={handleFileSelect}
              disabled={uploading || students.length === 0}
              className="hidden"
            />
          </label>
        </div>

        {/* Review & Verification Screen before saving */}
        {reviewRows && (
          <div className="rounded-xl border-2 border-gold bg-cream p-4 sm:p-5 space-y-4 animate-fade-in">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-burgundy">
                  Verify Extracted Marks ({reviewFilename})
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  Confirmed:{" "}
                  <strong className="text-ink">
                    {reviewStats.confirmed} / {reviewStats.active}
                  </strong>
                  {reviewStats.unmatched > 0 && (
                    <span className="text-red-800 font-semibold">
                      {" "}
                      · {reviewStats.unmatched} unmatched
                    </span>
                  )}
                  {reviewStats.duplicates > 0 && (
                    <span className="text-red-800 font-semibold">
                      {" "}
                      · {reviewStats.duplicates} duplicate
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReviewRows(null);
                    setReviewFilename(null);
                  }}
                  className="btn-secondary text-xs px-3 py-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveVerifiedMarks}
                  disabled={saving || !reviewStats.readyToSave}
                  className="btn-primary text-xs px-4 py-2"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  {saving
                    ? "Saving..."
                    : `Save Verified Marks (${reviewStats.confirmed}/${reviewStats.active})`}
                </button>
              </div>
            </div>

            {/* Editable Subject Info */}
            <div
              className={`rounded-xl border p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 ${
                subjectUncertain || subjectDiffers
                  ? "bg-pass-edge-row border-amber-400"
                  : "bg-white border-[#DECED4]"
              }`}
            >
              <div>
                <label className="block text-xs font-semibold text-burgundy mb-1">
                  Extracted Subject Code
                </label>
                <input
                  type="text"
                  value={subjectCode}
                  onChange={(e) => setSubjectCode(e.target.value.toUpperCase())}
                  className="input-field py-2 text-sm uppercase font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-burgundy mb-1">
                  Extracted Subject Name
                </label>
                <input
                  type="text"
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  className="input-field py-2 text-sm font-semibold"
                />
              </div>
              {(subjectUncertain || subjectDiffers) && (
                <div className="sm:col-span-2 text-xs text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {subjectUncertain
                    ? "Subject code or name was missing/unclear in the file — please verify before saving."
                    : `Differs from exam header (${exam.subject_code} — ${exam.subject_title}). Saving will update the exam subject details.`}
                </div>
              )}
            </div>

            {/* Rows Verification Table */}
            <div className="max-h-[520px] overflow-auto rounded-xl border border-[#DECED4] bg-white">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-burgundy text-white text-xs sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2.5">Extracted Info</th>
                    <th className="px-3 py-2.5 min-w-[230px]">
                      Matched Class Student
                    </th>
                    <th className="px-3 py-2.5 w-40">
                      Marks (/{exam.max_marks})
                    </th>
                    <th className="px-3 py-2.5 w-44">Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EADFE2] align-top">
                  {reviewRows.map((row) => {
                    const issues = getRowIssues(row, reviewRows);
                    const hasIssue = issues.length > 0;
                    const isConfirmed = row.confirmed && !hasIssue && !row.skipped;

                    return (
                      <tr
                        key={row.rowKey}
                        className={
                          row.skipped
                            ? "bg-cream-dark opacity-60"
                            : hasIssue
                              ? "bg-fail-row/70"
                              : isConfirmed
                                ? "bg-emerald-50/40"
                                : row.uncertain_reason ||
                                    row.match_kind === "roll_match"
                                  ? "bg-pass-edge-row/50"
                                  : "bg-white"
                        }
                      >
                        <td className="px-3 py-3 text-xs space-y-0.5">
                          <div className="font-mono font-semibold text-ink">
                            Reg: {row.extracted_register_number || "-"}
                          </div>
                          <div>Roll: {row.extracted_roll_no || "-"}</div>
                          {row.extracted_name && (
                            <div className="text-muted">
                              Name: {row.extracted_name}
                            </div>
                          )}
                          {row.uncertain_reason && (
                            <div className="text-amber-900 font-medium pt-0.5">
                              {row.uncertain_reason}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 space-y-1.5">
                          <select
                            disabled={row.skipped}
                            value={row.matched_student_id}
                            onChange={(e) =>
                              updateReviewRow(row.rowKey, (r) => ({
                                ...r,
                                matched_student_id: e.target.value,
                                match_kind: e.target.value
                                  ? "reg_match"
                                  : "unmatched",
                                match_note: null,
                                confirmed: false,
                              }))
                            }
                            className="input-field py-1.5 px-2 text-xs"
                          >
                            <option value="">— Select Student —</option>
                            {orderedStudents.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.register_number} · {formatRoll(s.roll_no)} ·{" "}
                                {s.name}
                              </option>
                            ))}
                          </select>
                          {row.match_note && !row.skipped && (
                            <div className="text-[11px] text-amber-900">
                              {row.match_note}
                            </div>
                          )}
                          {issues.map((msg) => (
                            <div
                              key={msg}
                              className="text-[11px] text-red-900 font-semibold"
                            >
                              {msg}
                            </div>
                          ))}
                        </td>

                        <td className="px-3 py-3 space-y-1.5">
                          <input
                            type="text"
                            disabled={row.skipped || row.is_absent}
                            value={row.is_absent ? "AB" : row.marks_input}
                            onChange={(e) =>
                              updateReviewRow(row.rowKey, (r) => ({
                                ...r,
                                marks_input: e.target.value,
                                confirmed: false,
                              }))
                            }
                            placeholder={`0 - ${exam.max_marks}`}
                            className="input-field py-1.5 px-2.5 text-sm font-semibold"
                          />
                          <button
                            type="button"
                            disabled={row.skipped}
                            onClick={() =>
                              updateReviewRow(row.rowKey, (r) => ({
                                ...r,
                                is_absent: !r.is_absent,
                                confirmed: false,
                              }))
                            }
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold border cursor-pointer ${
                              row.is_absent
                                ? "bg-amber-200 text-amber-950 border-amber-400"
                                : "bg-white text-muted border-[#D9C6CC] hover:bg-cream"
                            }`}
                          >
                            {row.is_absent ? "Marked Absent (AB)" : "Mark Absent"}
                          </button>
                        </td>

                        <td className="px-3 py-3 space-y-1.5">
                          {!row.skipped && (
                            <button
                              type="button"
                              disabled={hasIssue}
                              onClick={() =>
                                updateReviewRow(row.rowKey, (r) => ({
                                  ...r,
                                  confirmed: !r.confirmed,
                                }))
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                isConfirmed
                                  ? "bg-emerald-700 text-white border-emerald-700"
                                  : "bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50"
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                              {isConfirmed ? "Confirmed" : "Confirm"}
                            </button>
                          )}
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                updateReviewRow(row.rowKey, (r) => ({
                                  ...r,
                                  skipped: !r.skipped,
                                }))
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-burgundy cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              {row.skipped ? "Restore row" : "Skip row"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-muted">Pass Percentage</div>
            <div className="text-xl font-bold text-ink">
              {resultsData.passPct !== null ? `${resultsData.passPct}%` : "-"}
            </div>
          </div>
        </div>
        <div className="card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gold-soft text-burgundy flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-muted">Class Average</div>
            <div className="text-xl font-bold text-ink">
              {resultsData.average !== null
                ? `${resultsData.average} / ${exam.max_marks}`
                : "-"}
            </div>
          </div>
        </div>
        <div className="card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F9EDF1] text-maroon flex items-center justify-center shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted">Top Scorer</div>
            <div className="text-sm font-bold text-ink truncate">
              {resultsData.topMark !== null
                ? `${resultsData.topMark} (${resultsData.topScorers})`
                : "-"}
            </div>
          </div>
        </div>
        <div className="card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-900 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-muted">Absent / Pending</div>
            <div className="text-xl font-bold text-ink">
              {resultsData.absentOrPending.length}
            </div>
          </div>
        </div>
      </div>

      {/* Examination Results Table */}
      <div className="card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#EADFE2] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-burgundy">
              Examination Results
            </h3>
            <p className="text-xs text-muted">
              Below pass ({exam.pass_mark}) = light red · Exact pass = yellow ·
              Click marks to edit quickly
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSortByRank((v) => !v)}
              className={`btn-secondary text-xs px-3.5 py-2 ${
                sortByRank ? "bg-burgundy text-white border-burgundy hover:bg-burgundy" : ""
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              {sortByRank ? "Sorted Rank-wise" : "Rank-wise"}
            </button>
            <a
              href={`/api/exams/${exam.id}/export`}
              className="btn-gold text-xs px-4 py-2"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Complete &amp; Download Excel
            </a>
          </div>
        </div>

        {resultsData.rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">
            Import your class list first, then upload the marksheet above to see
            results.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[540px]">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="bg-maroon text-white text-xs uppercase tracking-wider sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 w-14">S.No</th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    Register Number
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">Roll Number</th>
                  <th className="px-4 py-3 min-w-[180px]">Student Name</th>
                  <th className="px-4 py-3 whitespace-nowrap">Subject Code</th>
                  <th className="px-4 py-3 min-w-[170px]">Subject Name</th>
                  <th className="px-4 py-3 whitespace-nowrap">Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EADFE2]">
                {resultsData.rows.map((r) => {
                  const rowBg =
                    r.mark === null
                      ? "bg-cream-dark/60 text-muted"
                      : r.mark < exam.pass_mark
                        ? "bg-fail-row"
                        : r.mark === exam.pass_mark
                          ? "bg-pass-edge-row"
                          : "bg-white";
                  const isEditing = editingStudentId === r.student.id;

                  return (
                    <tr key={r.student.id} className={rowBg}>
                      <td className="px-4 py-3 text-xs font-semibold">
                        {r.serialNo}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-ink whitespace-nowrap">
                        {r.student.register_number}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatRoll(r.student.roll_no)}
                      </td>
                      <td className="px-4 py-3 font-medium text-ink">
                        {r.student.name}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-semibold text-burgundy">
                        {r.subjectCode}
                      </td>
                      <td className="px-4 py-3 text-ink">{r.subjectName}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={editMarkValue}
                              onChange={(e) => setEditMarkValue(e.target.value)}
                              placeholder={`0-${exam.max_marks} or AB`}
                              className="input-field py-1 px-2 text-xs w-20"
                            />
                            <button
                              type="button"
                              disabled={editSaving}
                              onClick={() => handleSaveInlineEdit(r.student)}
                              className="p-1.5 rounded-md bg-maroon text-white hover:bg-burgundy cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingStudentId(null)}
                              className="p-1.5 rounded-md border border-[#D9C6CC] bg-white cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-ink">
                              {r.student.is_absent
                                ? "AB"
                                : r.mark !== null
                                  ? `${r.mark} / ${exam.max_marks}`
                                  : "-"}
                              {r.rank !== null && (
                                <span className="ml-2 text-[11px] font-semibold text-burgundy">
                                  (#{r.rank})
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStudentId(r.student.id);
                                setEditMarkValue(
                                  r.student.is_absent
                                    ? "AB"
                                    : r.mark !== null
                                      ? String(r.mark)
                                      : ""
                                );
                              }}
                              className="p-1 rounded text-muted hover:text-burgundy hover:bg-white/70 cursor-pointer"
                              aria-label={`Edit marks for ${r.student.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Absent / Not-Yet-Scanned List */}
      {resultsData.absentOrPending.length > 0 && (
        <div className="card p-5 space-y-2.5">
          <h4 className="font-semibold text-burgundy text-sm">
            Absent / Not Yet Scanned ({resultsData.absentOrPending.length})
          </h4>
          <div className="flex flex-wrap gap-2">
            {resultsData.absentOrPending.map((e) => (
              <span
                key={e.student.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DECED4] bg-cream px-3 py-1 text-xs"
              >
                <span className="font-mono font-semibold text-ink">
                  {e.student.register_number}
                </span>
                <span className="text-muted">· {e.student.name}</span>
                <span
                  className={`font-bold ${
                    e.student.is_absent ? "text-amber-800" : "text-muted"
                  }`}
                >
                  ({e.student.is_absent ? "AB" : "Pending"})
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
