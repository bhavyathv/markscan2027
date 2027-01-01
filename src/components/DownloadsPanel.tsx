"use client";

import { useState } from "react";
import {
  FileSpreadsheet,
  FileArchive,
  FileText,
  Download,
  Share2,
  CheckCircle2,
  User,
} from "lucide-react";
import { buildExcelFilename } from "@/lib/validation";
import type { Exam, Student } from "@/types/database";

interface DownloadsPanelProps {
  exam: Exam;
  students: Student[];
}

export function DownloadsPanel({ exam, students }: DownloadsPanelProps) {
  const [selectedStudentId, setSelectedStudentId] = useState(
    students[0]?.id ?? ""
  );
  const [sharedMsg, setSharedMsg] = useState<string | null>(null);

  const consolidatedFilename = buildExcelFilename(exam);

  async function handleShare() {
    const shareText = `MarkScan Exam Results — ${exam.cat_type}: ${exam.subject_code} ${exam.subject_title} (${exam.year} ${exam.department} - ${exam.section}, Date: ${exam.exam_date})`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `${exam.cat_type} — ${exam.subject_code}`,
          text: shareText,
          url: window.location.href,
        });
        return;
      } catch {
        // User cancelled or share unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(`${shareText}\n${window.location.href}`);
      setSharedMsg("Exam link & summary copied to clipboard!");
    } catch {
      setSharedMsg("Could not copy automatically — copy the URL from your address bar.");
    }
  }

  return (
    <div className="space-y-6">
      {sharedMsg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{sharedMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Option B: All Students Consolidated Excel */}
        <div className="card p-6 space-y-4 border-gold/70">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-gold-soft text-burgundy flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-maroon">
                Option B · Complete Excel Workbook
              </div>
              <h3 className="font-serif text-xl font-bold text-burgundy">
                All Students Consolidated Excel
              </h3>
              <p className="text-xs text-muted mt-1 leading-relaxed">
                Includes ALL imported students, every question column, Part
                A/B/C/D totals, Overall, Max, %, Rank, Result, color-coded rows,
                Separate Absent tab, College Name, and signature lines.
              </p>
            </div>
          </div>
          <div className="text-[11px] font-mono text-muted bg-cream rounded-lg px-3 py-2 border border-[#E5D6DC] break-all">
            {consolidatedFilename}
          </div>
          <a
            href={`/api/exams/${exam.id}/export`}
            className="btn-gold w-full py-3 text-sm"
          >
            <Download className="w-4 h-4" />
            Download All Students Excel
          </a>
        </div>

        {/* Final Consolidated PDF */}
        <div className="card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#F9EDF1] text-maroon flex items-center justify-center shrink-0">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-maroon">
                PDF Format · Printable Sheet
              </div>
              <h3 className="font-serif text-xl font-bold text-burgundy">
                Final Marksheet as PDF
              </h3>
              <p className="text-xs text-muted mt-1 leading-relaxed">
                Landscape A4 printable PDF with college banner, exam details,
                question-wise marks, section totals, colors, ranks, summary, and
                Subject Teacher / HoD / Principal signature lines.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <a
              href={`/api/exams/${exam.id}/export/pdf`}
              className="btn-primary flex-1 py-3 text-sm"
            >
              <Download className="w-4 h-4" />
              Download All Students PDF
            </a>
          </div>
        </div>

        {/* Option A: Individual Student Excel & PDF */}
        <div className="card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
              <User className="w-6 h-6" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-maroon">
                Option A · Single Student
              </div>
              <h3 className="font-serif text-xl font-bold text-burgundy">
                Individual Student Marksheet
              </h3>
              <p className="text-xs text-muted mt-1 leading-relaxed">
                Choose any student to download their separate Excel or PDF
                marksheet with every question mark, section total, %, rank, and
                result.
              </p>
            </div>
          </div>

          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            disabled={students.length === 0}
            className="input-field py-2.5 text-sm"
          >
            {students.length === 0 ? (
              <option value="">No students imported yet</option>
            ) : (
              students.map((s, i) => (
                <option key={s.id} value={s.id}>
                  #{typeof s.serial_no === "number" ? s.serial_no : i + 1} ·{" "}
                  {s.register_number} · {s.name}
                </option>
              ))
            )}
          </select>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <a
              href={
                selectedStudentId
                  ? `/api/exams/${exam.id}/export/student/${selectedStudentId}`
                  : "#"
              }
              className={`btn-secondary py-2.5 text-xs ${
                !selectedStudentId ? "opacity-50 pointer-events-none" : ""
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              Student Excel (.xlsx)
            </a>
            <a
              href={
                selectedStudentId
                  ? `/api/exams/${exam.id}/export/pdf?studentId=${selectedStudentId}`
                  : "#"
              }
              className={`btn-primary py-2.5 text-xs ${
                !selectedStudentId ? "opacity-50 pointer-events-none" : ""
              }`}
            >
              <FileText className="w-4 h-4" />
              Student PDF (.pdf)
            </a>
          </div>
        </div>

        {/* Option C: ZIP of ALL Individual Student Excel Files + Share */}
        <div className="card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-burgundy text-gold-light flex items-center justify-center shrink-0">
              <FileArchive className="w-6 h-6" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-maroon">
                Option C · Bulk ZIP Archive
              </div>
              <h3 className="font-serif text-xl font-bold text-burgundy">
                All Individual Excels (ZIP)
              </h3>
              <p className="text-xs text-muted mt-1 leading-relaxed">
                Downloads one <code>.zip</code> file containing a separate
                formatted Excel marksheet for every single one of your{" "}
                <strong>{students.length} students</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <a
              href={`/api/exams/${exam.id}/export/zip`}
              className={`btn-primary flex-1 py-3 text-sm ${
                students.length === 0 ? "opacity-50 pointer-events-none" : ""
              }`}
            >
              <FileArchive className="w-4 h-4" />
              Download ZIP ({students.length} files)
            </a>
            <button
              type="button"
              onClick={handleShare}
              className="btn-secondary py-3 text-sm px-4"
            >
              <Share2 className="w-4 h-4" />
              Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
