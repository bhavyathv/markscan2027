import Link from "next/link";
import { redirect } from "next/navigation";
import {
  PlusCircle,
  BookOpen,
  Users,
  CheckCircle2,
  Calendar,
  ArrowRight,
  Settings,
  ClipboardList,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getTeacherSettingsWithLogo } from "@/lib/settings";
import { formatClassLabel } from "@/lib/validation";
import { DemoExamButton } from "@/components/DemoExamButton";
import type { Exam } from "@/types/database";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { settings } = await getTeacherSettingsWithLogo();

  const { data: examsData } = await supabase
    .from("exams")
    .select("*")
    .order("created_at", { ascending: false });

  const exams = (examsData ?? []) as Exam[];

  const { data: studentCountsRaw } = await supabase
    .from("students")
    .select("exam_id");

  const countByExam = new Map<string, number>();
  for (const row of studentCountsRaw ?? []) {
    countByExam.set(row.exam_id, (countByExam.get(row.exam_id) ?? 0) + 1);
  }

  const totalStudents = studentCountsRaw?.length ?? 0;
  const completedExams = exams.filter((e) => e.status === "completed").length;
  const defaultMax = settings?.default_max_marks ?? 50;
  const defaultPass = settings?.default_pass_mark ?? 25;

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Hero Banner */}
      <section className="relative rounded-2xl bg-gradient-to-r from-burgundy-dark via-burgundy to-maroon text-white p-6 sm:p-8 lg:p-10 shadow-lg overflow-hidden">
        <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full border border-gold/25" />
        <div className="pointer-events-none absolute -bottom-24 right-20 w-52 h-52 rounded-full bg-gold/10" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-gold-light">
              Phase 1 Ready · Exam &amp; Class List Manager
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-bold">
              {settings?.college_name?.trim()
                ? settings.college_name
                : "Welcome to MarkScan"}
            </h1>
            <p className="text-white/85 text-sm sm:text-base">
              Create your CAT exams, upload class lists with 12-digit register
              numbers preserved as text, and prepare for AI answer-sheet
              scanning.
            </p>
          </div>

          <div className="flex flex-wrap items-start gap-3">
            <Link href="/exams/new" className="btn-secondary text-sm sm:text-base">
              <PlusCircle className="w-4 h-4" />
              Create New Exam
            </Link>
            <DemoExamButton
              teacherId={user.id}
              defaultMaxMarks={defaultMax}
              defaultPassMark={defaultPass}
            />
          </div>
        </div>
      </section>

      {/* Reminder banner if college name isn't set yet */}
      {!settings?.college_name?.trim() && (
        <div className="rounded-2xl bg-gold-soft border border-gold/60 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-burgundy-dark">
            <strong>Tip:</strong> Add your college name and optional logo in{" "}
            <strong>Settings</strong> so they appear on the header and in your
            Excel downloads.
          </div>
          <Link
            href="/settings"
            className="btn-secondary text-xs sm:text-sm whitespace-nowrap"
          >
            <Settings className="w-4 h-4" />
            Open Settings
          </Link>
        </div>
      )}

      {/* Stat Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: "Total Exams",
            value: exams.length,
            icon: BookOpen,
            accent: "text-maroon bg-[#F9EDF1]",
          },
          {
            label: "Total Students",
            value: totalStudents,
            icon: Users,
            accent: "text-burgundy bg-gold-soft",
          },
          {
            label: "Completed",
            value: completedExams,
            icon: CheckCircle2,
            accent: "text-emerald-800 bg-emerald-50",
          },
          {
            label: "Default Pass Mark",
            value: `${defaultPass} / ${defaultMax}`,
            icon: ClipboardList,
            accent: "text-amber-900 bg-amber-50",
          },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="card p-5 flex items-center gap-4">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${stat.accent}`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-muted truncate">
                  {stat.label}
                </div>
                <div className="text-xl sm:text-2xl font-bold text-ink mt-0.5">
                  {stat.value}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Exams List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-burgundy">
            Your CAT Exams
          </h2>
          {exams.length > 0 && (
            <Link
              href="/exams/new"
              className="text-sm font-semibold text-maroon hover:text-burgundy inline-flex items-center gap-1"
            >
              <PlusCircle className="w-4 h-4" />
              Add Exam
            </Link>
          )}
        </div>

        {exams.length === 0 ? (
          <div className="card p-10 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-gold-soft text-burgundy flex items-center justify-center mx-auto">
              <BookOpen className="w-8 h-8" />
            </div>
            <div className="max-w-md mx-auto">
              <h3 className="font-serif text-xl font-bold text-ink">
                No exams created yet
              </h3>
              <p className="text-sm text-muted mt-1.5">
                Create your first CAT exam or click{" "}
                <strong>Try Demo Exam</strong> above to load a sample exam with
                10 students right away.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link href="/exams/new" className="btn-primary">
                <PlusCircle className="w-4 h-4" />
                Create First Exam
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {exams.map((exam) => {
              const studentCount = countByExam.get(exam.id) ?? 0;
              return (
                <Link
                  key={exam.id}
                  href={`/exams/${exam.id}`}
                  className="card p-5 flex flex-col justify-between gap-4 hover:border-maroon/40 hover:-translate-y-0.5 transition-all group"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-full bg-maroon text-white text-xs font-bold px-3 py-1">
                        {exam.cat_type}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                          exam.status === "completed"
                            ? "bg-emerald-100 text-emerald-900"
                            : exam.status === "ready"
                              ? "bg-gold-soft text-burgundy"
                              : "bg-cream-dark text-muted"
                        }`}
                      >
                        {exam.status}
                      </span>
                    </div>

                    <div>
                      <div className="text-xs font-semibold text-maroon uppercase tracking-wider">
                        {exam.subject_code} · Sem {exam.semester}
                      </div>
                      <h3 className="font-serif text-lg font-bold text-ink mt-0.5 line-clamp-2">
                        {exam.subject_title}
                      </h3>
                      <p className="text-sm text-muted mt-1">
                        {formatClassLabel(exam)}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#EADFE2] space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {exam.exam_date}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-ink">
                        <Users className="w-3.5 h-3.5 text-maroon" />
                        {studentCount} students
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted">
                        Pass: <strong className="text-ink">{exam.pass_mark}</strong>{" "}
                        / {exam.max_marks}
                      </span>
                      <span className="text-xs font-semibold text-maroon inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                        Open Exam <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
