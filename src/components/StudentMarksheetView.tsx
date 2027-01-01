"use client";

import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Pencil,
} from "lucide-react";
import {
  computeCompetitionRanks,
  computeDetailedStudentMarks,
} from "@/lib/marks-math";
import type {
  Exam,
  ExamQuestion,
  MarkRow,
  Student,
  Submission,
} from "@/types/database";

interface StudentMarksheetViewProps {
  exam: Exam;
  collegeName?: string | null;
  students: Student[];
  questions: ExamQuestion[];
  marks: MarkRow[];
  submissions: Submission[];
  initialStudentId?: string | null;
  onEditStudent: (studentId: string) => void;
}

export function StudentMarksheetView({
  exam,
  collegeName,
  students,
  questions,
  marks,
  submissions,
  initialStudentId,
  onEditStudent,
}: StudentMarksheetViewProps) {
  const [selectedId, setSelectedId] = useState(
    initialStudentId && students.some((s) => s.id === initialStudentId)
      ? initialStudentId
      : students[0]?.id ?? ""
  );

  const computedList = useMemo(() => {
    const marksByStu = new Map<string, Record<string, number | null>>();
    for (const m of marks) {
      if (!marksByStu.has(m.student_id)) marksByStu.set(m.student_id, {});
      marksByStu.get(m.student_id)![m.question_id] = m.mark_obtained;
    }

    const subByStu = new Map<string, Submission>();
    for (const sub of submissions) {
      if (sub.status === "confirmed" && sub.student_id) {
        subByStu.set(sub.student_id, sub);
      }
    }

    const raw = students.map((student, idx) => {
      const qMarks = marksByStu.get(student.id) ?? {};
      const sub = subByStu.get(student.id);
      const fallback = sub?.grand_total_numbers ?? sub?.computed_total ?? null;
      const calc = computeDetailedStudentMarks(
        questions,
        qMarks,
        fallback,
        Number(exam.max_marks),
        Number(exam.pass_mark),
        student.is_absent
      );
      return {
        student,
        serialNo: typeof student.serial_no === "number" ? student.serial_no : idx + 1,
        qMarks,
        calc,
      };
    });

    const rankMap = computeCompetitionRanks(
      raw.map((r) => ({
        id: r.student.id,
        total: r.calc.result === "REVIEW" ? null : r.calc.overallObtained,
        isAbsent: r.student.is_absent,
      }))
    );

    return raw.map((r) => ({
      ...r,
      rank: rankMap.get(r.student.id) ?? null,
    }));
  }, [students, questions, marks, submissions, exam]);

  if (students.length === 0) {
    return (
      <div className="card p-10 text-center text-sm text-muted">
        No students imported yet. Add your class list first.
      </div>
    );
  }

  const idx = Math.max(
    0,
    computedList.findIndex((r) => r.student.id === selectedId)
  );
  const current = computedList[idx];

  return (
    <div className="space-y-5">
      {/* Navigation bar */}
      <div className="card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={idx <= 0}
            onClick={() => setSelectedId(computedList[idx - 1].student.id)}
            className="btn-secondary text-xs px-3 py-2"
          >
            <ChevronLeft className="w-4 h-4" />
            Prev
          </button>
          <select
            value={current.student.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="input-field py-2 text-sm min-w-[260px] max-w-md font-semibold"
          >
            {computedList.map((r) => (
              <option key={r.student.id} value={r.student.id}>
                #{r.serialNo} · {r.student.register_number} · {r.student.name} (
                {r.calc.overallObtained ?? "-"} / {r.calc.maxMarks})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={idx >= computedList.length - 1}
            onClick={() => setSelectedId(computedList[idx + 1].student.id)}
            className="btn-secondary text-xs px-3 py-2"
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onEditStudent(current.student.id)}
            className="btn-secondary text-xs px-3.5 py-2"
          >
            <Pencil className="w-3.5 h-3.5" />
            Edit Marks
          </button>
          <a
            href={`/api/exams/${exam.id}/export/student/${current.student.id}`}
            className="btn-gold text-xs px-3.5 py-2"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Download Excel
          </a>
          <a
            href={`/api/exams/${exam.id}/export/pdf?studentId=${current.student.id}`}
            className="btn-primary text-xs px-3.5 py-2"
          >
            <FileText className="w-3.5 h-3.5" />
            Download PDF
          </a>
        </div>
      </div>

      {/* Individual Marksheet Card */}
      <div className="card overflow-hidden">
        <div className="bg-gradient-to-r from-burgundy-dark via-burgundy to-maroon text-white p-6 text-center space-y-1">
          <div className="font-serif text-xl sm:text-2xl font-bold">
            {collegeName?.trim() || "College Name (Set in Settings)"}
          </div>
          <div className="text-xs text-gold-light uppercase tracking-wider font-semibold">
            {exam.cat_type} — Individual Student Marksheet
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Student & Exam Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl bg-cream border border-[#E5D6DC] p-4 text-sm">
            <div>
              <div className="text-[11px] text-muted font-semibold">Student Name</div>
              <div className="font-bold text-ink">{current.student.name}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted font-semibold">Register Number</div>
              <div className="font-mono font-bold text-ink">
                {current.student.register_number}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted font-semibold">Roll Number</div>
              <div className="font-bold text-ink">
                {current.student.roll_no?.trim() || "-"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted font-semibold">Subject</div>
              <div className="font-bold text-ink">
                {exam.subject_code} — {exam.subject_title}
              </div>
            </div>
          </div>

          {/* Question-wise breakdown */}
          {current.calc.sections.length === 0 ? (
            <div className="text-sm text-muted text-center py-6">
              No question-wise structure configured yet. Overall total:{" "}
              <strong>{current.calc.overallObtained ?? "-"}</strong> /{" "}
              {current.calc.maxMarks}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#DECED4]">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-maroon text-white text-xs">
                  <tr>
                    <th className="px-4 py-2.5">Section</th>
                    <th className="px-4 py-2.5">Question</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Max Marks</th>
                    <th className="px-4 py-2.5">Marks Obtained</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EADFE2]">
                  {current.calc.sections.map((sec) => (
                    <>
                      {sec.questions.map((q) => {
                        const val = current.qMarks[q.id];
                        return (
                          <tr key={q.id} className="bg-white">
                            <td className="px-4 py-2 text-xs text-muted">
                              {sec.sectionLabel}
                            </td>
                            <td className="px-4 py-2 font-semibold text-ink">
                              Q{q.question_number}
                            </td>
                            <td className="px-4 py-2 text-xs">
                              {q.either_or_group
                                ? `Optional (${q.either_or_group})`
                                : "Compulsory"}
                            </td>
                            <td className="px-4 py-2">{q.max_mark}</td>
                            <td className="px-4 py-2 font-bold">
                              {typeof val === "number" && Number.isFinite(val)
                                ? val
                                : "Not Attempted"}
                            </td>
                          </tr>
                        );
                      })}
                      <tr key={`total-${sec.part}`} className="bg-gold-soft/70 font-bold text-burgundy">
                        <td className="px-4 py-2" colSpan={3}>
                          {sec.sectionLabel} Total
                        </td>
                        <td className="px-4 py-2">{sec.maxMarks}</td>
                        <td className="px-4 py-2">
                          {sec.obtainedMarks !== null ? sec.obtainedMarks : "-"}
                        </td>
                      </tr>
                    </>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Overall Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl border border-[#DECED4] bg-cream p-3 text-center">
              <div className="text-[11px] text-muted font-semibold">Obtained</div>
              <div className="text-xl font-bold text-burgundy">
                {current.calc.overallObtained ?? "-"}
              </div>
            </div>
            <div className="rounded-xl border border-[#DECED4] bg-cream p-3 text-center">
              <div className="text-[11px] text-muted font-semibold">Maximum</div>
              <div className="text-xl font-bold text-ink">
                {current.calc.maxMarks}
              </div>
            </div>
            <div className="rounded-xl border border-[#DECED4] bg-cream p-3 text-center">
              <div className="text-[11px] text-muted font-semibold">Percentage</div>
              <div className="text-xl font-bold text-ink">
                {current.calc.percentage !== null ? `${current.calc.percentage}%` : "-"}
              </div>
            </div>
            <div className="rounded-xl border border-[#DECED4] bg-cream p-3 text-center">
              <div className="text-[11px] text-muted font-semibold">Rank</div>
              <div className="text-xl font-bold text-burgundy">
                {current.rank ?? "-"}
              </div>
            </div>
            <div
              className={`rounded-xl border p-3 text-center col-span-2 sm:col-span-1 ${
                current.calc.result === "FAIL"
                  ? "bg-fail-row border-red-300 text-red-900"
                  : current.calc.result === "PASS"
                    ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                    : "bg-pass-edge-row border-amber-300 text-amber-950"
              }`}
            >
              <div className="text-[11px] font-semibold">Result</div>
              <div className="text-xl font-bold">{current.calc.result}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
