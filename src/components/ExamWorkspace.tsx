"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Users,
  Settings2,
  Trash2,
  FileScan,
  ClipboardEdit,
  FileText,
  Table2,
  Download,
  Calendar,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatClassLabel } from "@/lib/validation";
import { ClassListManager } from "@/components/ClassListManager";
import { QuestionPaperManager } from "@/components/QuestionPaperManager";
import { QuestionWiseMarksEntry } from "@/components/QuestionWiseMarksEntry";
import { StudentMarksheetView } from "@/components/StudentMarksheetView";
import { ResultsOverview } from "@/components/ResultsOverview";
import { DownloadsPanel } from "@/components/DownloadsPanel";
import { ExamForm } from "@/components/ExamForm";
import type {
  Exam,
  ExamQuestion,
  MarkRow,
  Student,
  Submission,
} from "@/types/database";

type TabId =
  | "details"
  | "students"
  | "questions"
  | "entry"
  | "marksheets"
  | "results"
  | "downloads";

interface ExamWorkspaceProps {
  teacherId: string;
  collegeName?: string | null;
  initialExam: Exam;
  initialStudents: Student[];
  initialQuestions: ExamQuestion[];
  initialMarks: MarkRow[];
  initialSubmissions: Submission[];
  missingSerialNoColumn?: boolean;
}

export function ExamWorkspace({
  teacherId,
  collegeName,
  initialExam,
  initialStudents,
  initialQuestions,
  initialMarks,
  initialSubmissions,
  missingSerialNoColumn = false,
}: ExamWorkspaceProps) {
  const router = useRouter();
  const [exam, setExam] = useState<Exam>(initialExam);
  const [students, setStudents] = useState<Student[]>(initialStudents);
  const [questions, setQuestions] = useState<ExamQuestion[]>(initialQuestions);
  const [marks, setMarks] = useState<MarkRow[]>(initialMarks);
  const [submissions, setSubmissions] = useState<Submission[]>(
    initialSubmissions
  );
  const [focusStudentId, setFocusStudentId] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>(
    initialStudents.length === 0
      ? "students"
      : initialQuestions.length === 0
        ? "questions"
        : "entry"
  );
  const [deleting, setDeleting] = useState(false);

  async function handleDeleteExam() {
    const ok = window.confirm(
      `Delete "${exam.cat_type} — ${exam.subject_code} ${exam.subject_title}" and all its students/marks? This cannot be undone.`
    );
    if (!ok) return;

    setDeleting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("exams").delete().eq("id", exam.id);
      if (!error) {
        router.push("/");
        router.refresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  function mergeMarks(updated: MarkRow[]) {
    setMarks((prev) => {
      const map = new Map(prev.map((m) => [`${m.student_id}:${m.question_id}`, m]));
      for (const row of updated) {
        map.set(`${row.student_id}:${row.question_id}`, row);
      }
      return Array.from(map.values());
    });
  }

  function handleJumpToEdit(studentId: string) {
    setFocusStudentId(studentId);
    setTab("entry");
  }

  function handleJumpToMarksheet(studentId: string) {
    setFocusStudentId(studentId);
    setTab("marksheets");
  }

  const tabs: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "details", label: "1. Exam Details", icon: Settings2 },
    { id: "students", label: `Class List (${students.length})`, icon: Users },
    {
      id: "questions",
      label: `2. Question Structure (${questions.length})`,
      icon: FileScan,
    },
    { id: "entry", label: "3. Marks Entry", icon: ClipboardEdit },
    { id: "marksheets", label: "4. Marksheets", icon: FileText },
    { id: "results", label: "5. Results", icon: Table2 },
    { id: "downloads", label: "6. Excel & PDF", icon: Download },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Exam Header Banner */}
      <div className="card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1 text-xs font-semibold text-maroon hover:text-burgundy mr-2"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                All Exams
              </Link>
              <span className="inline-flex items-center rounded-full bg-maroon text-white text-xs font-bold px-3 py-0.5">
                {exam.cat_type}
              </span>
              <span className="text-xs font-semibold text-burgundy bg-gold-soft px-2.5 py-0.5 rounded-full">
                {exam.subject_code}
              </span>
            </div>

            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-burgundy">
              {exam.subject_title}
            </h1>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
              <span>{formatClassLabel(exam)}</span>
              <span>Semester {exam.semester}</span>
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                {exam.exam_date}
              </span>
              <span>
                Pass Mark:{" "}
                <strong className="text-ink">
                  {exam.pass_mark} / {exam.max_marks}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/exams/${exam.id}/export`}
              className="btn-gold text-xs px-4 py-2"
            >
              <Download className="w-3.5 h-3.5" />
              Excel
            </a>
            <a
              href={`/api/exams/${exam.id}/export/pdf`}
              className="btn-primary text-xs px-4 py-2"
            >
              <FileText className="w-3.5 h-3.5" />
              PDF
            </a>
          </div>
        </div>

        {/* Clean Responsive Tab Strip */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 border-t border-[#EADFE2] pt-4">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  active
                    ? "bg-burgundy text-white shadow-sm"
                    : "bg-cream text-burgundy border border-[#DECED4] hover:border-maroon"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      {tab === "details" && (
        <div className="space-y-6 max-w-3xl">
          <ExamForm
            teacherId={teacherId}
            mode="edit"
            initialExam={exam}
            onSaved={(updated) => setExam(updated)}
          />

          <div className="card p-6 border-red-200 bg-fail-row/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-semibold text-red-950">Delete This Exam</h3>
              <p className="text-xs text-red-900/80 mt-0.5">
                Permanently removes this exam, its class list, and any saved
                marks.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDeleteExam}
              disabled={deleting}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-red-800 text-white text-sm font-semibold hover:bg-red-900 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? "Deleting..." : "Delete Exam"}
            </button>
          </div>
        </div>
      )}

      {tab === "students" && (
        <ClassListManager
          examId={exam.id}
          teacherId={teacherId}
          initialStudents={students}
          missingSerialNoColumn={missingSerialNoColumn}
          onStudentsChange={setStudents}
          onNextStep={() => setTab("questions")}
        />
      )}

      {tab === "questions" && (
        <QuestionPaperManager
          exam={exam}
          teacherId={teacherId}
          initialQuestions={questions}
          onQuestionsConfirmed={(qs, updatedExam) => {
            setQuestions(qs);
            setExam(updatedExam);
          }}
          onNextStep={() => setTab("entry")}
        />
      )}

      {tab === "entry" && (
        <QuestionWiseMarksEntry
          key={focusStudentId ?? "entry-default"}
          exam={exam}
          teacherId={teacherId}
          students={students}
          questions={questions}
          marks={marks}
          submissions={submissions}
          initialStudentId={focusStudentId}
          onMarksSaved={(savedMarks, studentId, isAbsent) => {
            mergeMarks(savedMarks);
            setStudents((prev) =>
              prev.map((s) =>
                s.id === studentId ? { ...s, is_absent: isAbsent } : s
              )
            );
          }}
          onSubmissionSaved={(savedMarks, submission) => {
            mergeMarks(savedMarks);
            setSubmissions((prev) => [
              submission,
              ...prev.filter((s) => s.id !== submission.id),
            ]);
          }}
          onExamUpdated={setExam}
          onStudentsUpdated={setStudents}
          onGoToQuestionPaper={() => setTab("questions")}
          onViewMarksheet={handleJumpToMarksheet}
        />
      )}

      {tab === "marksheets" && (
        <StudentMarksheetView
          key={focusStudentId ?? "ms-default"}
          exam={exam}
          collegeName={collegeName}
          students={students}
          questions={questions}
          marks={marks}
          submissions={submissions}
          initialStudentId={focusStudentId}
          onEditStudent={handleJumpToEdit}
        />
      )}

      {tab === "results" && (
        <ResultsOverview
          exam={exam}
          students={students}
          questions={questions}
          marks={marks}
          submissions={submissions}
          onViewMarksheet={handleJumpToMarksheet}
          onEditStudent={handleJumpToEdit}
        />
      )}

      {tab === "downloads" && (
        <DownloadsPanel exam={exam} students={students} />
      )}
    </div>
  );
}
