"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  Users,
  Trophy,
  BarChart3,
  AlertTriangle,
  Eye,
  Pencil,
  FileSpreadsheet,
  FileText,
} from "lucide-react";
import {
  computeCompetitionRanks,
  computeDetailedStudentMarks,
  getRowBgClass,
  getRowResultKind,
} from "@/lib/marks-math";
import type {
  Exam,
  ExamQuestion,
  MarkRow,
  Student,
  Submission,
} from "@/types/database";

interface ResultsOverviewProps {
  exam: Exam;
  students: Student[];
  questions: ExamQuestion[];
  marks: MarkRow[];
  submissions: Submission[];
  onViewMarksheet: (studentId: string) => void;
  onEditStudent: (studentId: string) => void;
}

export function ResultsOverview({
  exam,
  students,
  questions,
  marks,
  submissions,
  onViewMarksheet,
  onEditStudent,
}: ResultsOverviewProps) {
  const [sortByRank, setSortByRank] = useState(false);

  const data = useMemo(() => {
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

    const withRank = raw.map((r) => ({
      ...r,
      rank: rankMap.get(r.student.id) ?? null,
    }));

    const scored = withRank.filter(
      (r) =>
        !r.student.is_absent &&
        r.calc.overallObtained !== null &&
        r.calc.result !== "REVIEW"
    );
    const passed = scored.filter((r) => r.calc.result === "PASS").length;
    const avg =
      scored.length > 0
        ? Math.round(
            (scored.reduce((a, b) => a + (b.calc.overallObtained ?? 0), 0) /
              scored.length) *
              10
          ) / 10
        : null;
    const topMark =
      scored.length > 0
        ? Math.max(...scored.map((r) => r.calc.overallObtained ?? 0))
        : null;
    const topScorers =
      topMark !== null
        ? scored
            .filter((r) => r.calc.overallObtained === topMark)
            .map((r) => r.student.name)
            .join(", ")
        : null;
    const absentOrPending = withRank.filter(
      (r) => r.student.is_absent || r.calc.overallObtained === null
    );

    const sorted = sortByRank
      ? [...withRank].sort((a, b) => {
          if (a.rank === null && b.rank === null) return a.serialNo - b.serialNo;
          if (a.rank === null) return 1;
          if (b.rank === null) return -1;
          if (a.rank !== b.rank) return a.rank - b.rank;
          return a.student.register_number.localeCompare(
            b.student.register_number
          );
        })
      : [...withRank].sort((a, b) =>
          a.student.register_number.localeCompare(b.student.register_number)
        );

    return {
      rows: sorted,
      sectionHeaders:
        raw[0]?.calc.sections.map((s) => ({
          part: s.part,
          label: s.sectionLabel,
          max: s.maxMarks,
        })) ?? [],
      passPct:
        scored.length > 0
          ? Math.round((passed / scored.length) * 1000) / 10
          : null,
      average: avg,
      topMark,
      topScorers,
      absentOrPending,
    };
  }, [students, questions, marks, submissions, exam, sortByRank]);

  return (
    <div className="space-y-6">
      {/* Analytics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-muted">Pass Percentage</div>
            <div className="text-xl font-bold text-ink">
              {data.passPct !== null ? `${data.passPct}%` : "-"}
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
              {data.average !== null
                ? `${data.average} / ${exam.max_marks}`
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
              {data.topMark !== null
                ? `${data.topMark} (${data.topScorers})`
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
              {data.absentOrPending.length}
            </div>
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#EADFE2] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-burgundy">
              Consolidated Question-Wise Results
            </h3>
            <p className="text-xs text-muted">
              Below pass ({exam.pass_mark}) = light red · Exact pass (
              {exam.pass_mark}) = yellow · Default order: Register Number
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSortByRank((v) => !v)}
              className={`btn-secondary text-xs px-3.5 py-2 ${
                sortByRank
                  ? "bg-burgundy text-white border-burgundy hover:bg-burgundy"
                  : ""
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              {sortByRank ? "Switch to Reg No Order" : "Rank-wise"}
            </button>
            <a
              href={`/api/exams/${exam.id}/export`}
              className="btn-gold text-xs px-3.5 py-2"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel
            </a>
            <a
              href={`/api/exams/${exam.id}/export/pdf`}
              className="btn-primary text-xs px-3.5 py-2"
            >
              <FileText className="w-3.5 h-3.5" />
              PDF
            </a>
          </div>
        </div>

        {data.rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">
            Import students and enter marks to see results.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[560px]">
            <table className="w-full text-xs sm:text-sm text-left border-collapse">
              <thead className="bg-maroon text-white text-xs sticky top-0 z-20">
                <tr>
                  <th className="px-3 py-3 sticky left-0 bg-maroon z-30">S.No</th>
                  <th className="px-3 py-3 whitespace-nowrap sticky left-[46px] bg-maroon z-30">
                    Reg No
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">Roll No</th>
                  <th className="px-3 py-3 min-w-[160px]">Name</th>
                  {questions.map((q) => (
                    <th key={q.id} className="px-2.5 py-3 text-center whitespace-nowrap">
                      Q{q.question_number}
                      <div className="text-[10px] font-normal text-gold-light">
                        /{q.max_mark}
                      </div>
                    </th>
                  ))}
                  {data.sectionHeaders.map((sh) => (
                    <th
                      key={sh.part}
                      className="px-3 py-3 text-center whitespace-nowrap bg-burgundy"
                    >
                      {sh.label}
                      <div className="text-[10px] font-normal text-gold-light">
                        /{sh.max}
                      </div>
                    </th>
                  ))}
                  <th className="px-3 py-3 text-center whitespace-nowrap">
                    Total
                  </th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">%</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">
                    Rank
                  </th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">
                    Result
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EADFE2]">
                {data.rows.map((r) => {
                  const rowKind = getRowResultKind(
                    r.calc.overallObtained,
                    Number(exam.pass_mark),
                    r.student.is_absent
                  );
                  const rowBg = getRowBgClass(rowKind);

                  return (
                    <tr key={r.student.id} className={rowBg}>
                      <td className={`px-3 py-2.5 font-semibold sticky left-0 z-10 ${rowBg}`}>
                        {r.serialNo}
                      </td>
                      <td className={`px-3 py-2.5 font-mono font-semibold whitespace-nowrap sticky left-[46px] z-10 ${rowBg}`}>
                        {r.student.register_number}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {r.student.roll_no?.trim() || "-"}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-ink whitespace-nowrap">
                        {r.student.name}
                      </td>
                      {questions.map((q) => {
                        const val = r.qMarks[q.id];
                        return (
                          <td key={q.id} className="px-2.5 py-2.5 text-center">
                            {typeof val === "number" && Number.isFinite(val)
                              ? val
                              : ""}
                          </td>
                        );
                      })}
                      {r.calc.sections.map((s) => (
                        <td
                          key={s.part}
                          className="px-3 py-2.5 text-center font-bold text-burgundy"
                        >
                          {s.obtainedMarks !== null ? s.obtainedMarks : "-"}
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-center font-bold text-ink whitespace-nowrap">
                        {r.calc.overallObtained !== null
                          ? `${r.calc.overallObtained}/${r.calc.maxMarks}`
                          : "-"}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {r.calc.percentage !== null ? `${r.calc.percentage}%` : "-"}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-burgundy">
                        {r.rank ?? "-"}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold whitespace-nowrap">
                        {r.calc.result}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onViewMarksheet(r.student.id)}
                            className="p-1.5 rounded-lg text-burgundy hover:bg-white/80 cursor-pointer"
                            title="View individual marksheet"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditStudent(r.student.id)}
                            className="p-1.5 rounded-lg text-burgundy hover:bg-white/80 cursor-pointer"
                            title="Edit marks"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Absent / Pending List */}
      {data.absentOrPending.length > 0 && (
        <div className="card p-5 space-y-2.5">
          <h4 className="font-semibold text-burgundy text-sm">
            Absent / Not Yet Entered ({data.absentOrPending.length})
          </h4>
          <div className="flex flex-wrap gap-2">
            {data.absentOrPending.map((r) => (
              <span
                key={r.student.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DECED4] bg-cream px-3 py-1 text-xs"
              >
                <span className="font-mono font-semibold text-ink">
                  {r.student.register_number}
                </span>
                <span className="text-muted">· {r.student.name}</span>
                <span
                  className={`font-bold ${
                    r.student.is_absent ? "text-amber-800" : "text-muted"
                  }`}
                >
                  ({r.student.is_absent ? "AB" : "Pending"})
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
