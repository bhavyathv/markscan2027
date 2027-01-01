"use client";

import { useMemo, useState } from "react";
import {
  Upload,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  ArrowRight,
  FileScan,
  Layers,
  GitBranch,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  computeQuestionsMaxMarks,
  formatPartLabel,
  getOrderedParts,
} from "@/lib/marks-math";
import { isMissingOptionalColumnError } from "@/lib/validation";
import type { Exam, ExamQuestion } from "@/types/database";

interface EditableQuestion {
  tempId: string;
  part: string;
  question_number: string;
  label: string;
  either_or_group: string;
  either_or_branch: string;
  parent_question: string;
  is_compulsory: boolean;
  max_mark: string;
}

interface QuestionPaperManagerProps {
  exam: Exam;
  teacherId: string;
  initialQuestions: ExamQuestion[];
  onQuestionsConfirmed: (questions: ExamQuestion[], updatedExam: Exam) => void;
  onNextStep?: () => void;
}

function toEditable(q: ExamQuestion): EditableQuestion {
  return {
    tempId: q.id,
    part: q.part,
    question_number: q.question_number,
    label: q.label,
    either_or_group: q.either_or_group ?? "",
    either_or_branch: q.either_or_branch ?? "",
    parent_question: q.parent_question ?? "",
    is_compulsory: q.is_compulsory ?? !q.either_or_group,
    max_mark: String(q.max_mark),
  };
}

const PRESET_STANDARD_50: Omit<EditableQuestion, "tempId">[] = [
  ...Array.from({ length: 10 }, (_, i) => ({
    part: "A",
    question_number: String(i + 1),
    label: `Q${i + 1}`,
    either_or_group: "",
    either_or_branch: "",
    parent_question: "",
    is_compulsory: true,
    max_mark: "2",
  })),
  { part: "B", question_number: "11(a)", label: "11(a)", either_or_group: "Q11", either_or_branch: "a", parent_question: "11", is_compulsory: false, max_mark: "8" },
  { part: "B", question_number: "11(b)", label: "11(b)", either_or_group: "Q11", either_or_branch: "b", parent_question: "11", is_compulsory: false, max_mark: "8" },
  { part: "B", question_number: "12(a)", label: "12(a)", either_or_group: "Q12", either_or_branch: "a", parent_question: "12", is_compulsory: false, max_mark: "8" },
  { part: "B", question_number: "12(b)", label: "12(b)", either_or_group: "Q12", either_or_branch: "b", parent_question: "12", is_compulsory: false, max_mark: "8" },
  { part: "C", question_number: "13(a)", label: "13(a)", either_or_group: "Q13", either_or_branch: "a", parent_question: "13", is_compulsory: false, max_mark: "14" },
  { part: "C", question_number: "13(b)", label: "13(b)", either_or_group: "Q13", either_or_branch: "b", parent_question: "13", is_compulsory: false, max_mark: "14" },
];

export function QuestionPaperManager({
  exam,
  teacherId,
  initialQuestions,
  onQuestionsConfirmed,
  onNextStep,
}: QuestionPaperManagerProps) {
  const [savedQuestions, setSavedQuestions] = useState<ExamQuestion[]>(
    initialQuestions
  );
  const [drafts, setDrafts] = useState<EditableQuestion[]>(
    initialQuestions.map(toEditable)
  );
  const [passMark, setPassMark] = useState(String(exam.pass_mark));
  const [allowDecimals, setAllowDecimals] = useState(
    Boolean(exam.allow_decimal_marks)
  );
  const [extractedSubjectCode, setExtractedSubjectCode] = useState(
    exam.subject_code
  );
  const [extractedSubjectName, setExtractedSubjectName] = useState(
    exam.subject_title
  );

  // Manual Section Generator state
  const [secName, setSecName] = useState("A");
  const [secStart, setSecStart] = useState("1");
  const [secEnd, setSecEnd] = useState("10");
  const [secMarks, setSecMarks] = useState("2");
  const [secCompulsory, setSecCompulsory] = useState(true);

  // Manual Optional / Either-Or Group Generator state
  const [optPart, setOptPart] = useState("B");
  const [optGroupQNo, setOptGroupQNo] = useState("6");
  const [optBranches, setOptBranches] = useState("a, b");
  const [optMarks, setOptMarks] = useState("8");

  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const calculatedMaxMarks = useMemo(() => {
    return computeQuestionsMaxMarks(
      drafts.map((d) => ({
        question_number: d.question_number,
        either_or_group: d.either_or_group || null,
        either_or_branch: d.either_or_branch || null,
        max_mark: Number(d.max_mark) || 0,
      }))
    );
  }, [drafts]);

  const sectionBreakdown = useMemo(() => {
    const parts = getOrderedParts(drafts);
    return parts.map((part) => {
      const pQs = drafts.filter((d) => d.part.trim().toUpperCase() === part);
      const max = computeQuestionsMaxMarks(
        pQs.map((d) => ({
          question_number: d.question_number,
          either_or_group: d.either_or_group || null,
          either_or_branch: d.either_or_branch || null,
          max_mark: Number(d.max_mark) || 0,
        }))
      );
      return { part, label: formatPartLabel(part), count: pQs.length, max };
    });
  }, [drafts]);

  function handleGenerateSection() {
    setError(null);
    const part = secName.trim().replace(/^part\s*/i, "").toUpperCase();
    const start = Number.parseInt(secStart, 10);
    const end = Number.parseInt(secEnd, 10);
    const mark = Number(secMarks);

    if (!part) {
      setError("Enter a section name (e.g., A, B, C, or D).");
      return;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end - start > 50) {
      setError("Enter a valid start and end question number (e.g., 1 to 10).");
      return;
    }
    if (!Number.isFinite(mark) || mark <= 0) {
      setError("Marks per question must be greater than 0.");
      return;
    }

    const existingNums = new Set(
      drafts.map((d) => d.question_number.trim().toLowerCase())
    );
    const added: EditableQuestion[] = [];
    const skipped: string[] = [];

    for (let n = start; n <= end; n++) {
      const qNo = String(n);
      if (existingNums.has(qNo.toLowerCase())) {
        skipped.push(qNo);
        continue;
      }
      existingNums.add(qNo.toLowerCase());
      added.push({
        tempId: `sec-${part}-${qNo}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        part,
        question_number: qNo,
        label: `Q${qNo}`,
        either_or_group: "",
        either_or_branch: "",
        parent_question: "",
        is_compulsory: secCompulsory,
        max_mark: String(mark),
      });
    }

    if (added.length === 0) {
      setError(`Questions ${start}–${end} already exist in the structure.`);
      return;
    }

    setDrafts((prev) => [...prev, ...added]);
    setSuccess(
      `Added ${added.length} question(s) to ${formatPartLabel(part)} (${mark} mark each).${
        skipped.length > 0 ? ` Skipped existing: ${skipped.join(", ")}.` : ""
      }`
    );
  }

  function handleAddOptionalGroup() {
    setError(null);
    const part = optPart.trim().replace(/^part\s*/i, "").toUpperCase();
    const baseQ = optGroupQNo.trim();
    const mark = Number(optMarks);
    const branches = optBranches
      .split(",")
      .map((b) => b.trim().toLowerCase())
      .filter(Boolean);

    if (!part || !baseQ) {
      setError("Enter both Section (e.g., B) and Question Number (e.g., 6).");
      return;
    }
    if (branches.length < 2) {
      setError("Enter at least two alternatives separated by commas (e.g., a, b).");
      return;
    }
    if (!Number.isFinite(mark) || mark <= 0) {
      setError("Marks per alternative must be greater than 0.");
      return;
    }

    const existingNums = new Set(
      drafts.map((d) => d.question_number.trim().toLowerCase())
    );
    const groupKey = `Q${baseQ}`;
    const added: EditableQuestion[] = [];

    for (const br of branches) {
      const qNo = `${baseQ}(${br})`;
      if (existingNums.has(qNo.toLowerCase())) {
        setError(`Question "${qNo}" already exists — choose another number.`);
        return;
      }
      added.push({
        tempId: `opt-${part}-${qNo}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        part,
        question_number: qNo,
        label: qNo,
        either_or_group: groupKey,
        either_or_branch: br,
        parent_question: baseQ,
        is_compulsory: false,
        max_mark: String(mark),
      });
    }

    setDrafts((prev) => [...prev, ...added]);
    setOptGroupQNo(
      /^\d+$/.test(baseQ) ? String(Number(baseQ) + 1) : baseQ
    );
    setSuccess(
      `Added optional either-or group ${branches.map((b) => `${baseQ}(${b})`).join(" OR ")} (${mark} marks — counted once!).`
    );
  }

  function handleLoadPreset() {
    setError(null);
    setDrafts(
      PRESET_STANDARD_50.map((q, i) => ({
        ...q,
        tempId: `preset-${Date.now()}-${i}`,
      }))
    );
    setPassMark("25");
    setSuccess(
      "Loaded CAT 50 preset: Part A (Q1–Q10 × 2 = 20), Part B (11a/b × 8 + 12a/b × 8 = 16), Part C (13a/b × 14 = 14). Edit freely, then click Confirm & Save."
    );
  }

  async function handleScanFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setScanning(true);
    setError(null);
    setSuccess(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`/api/exams/${exam.id}/question-paper/scan`, {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not scan question paper.");
        return;
      }

      if (json.subject_code) setExtractedSubjectCode(json.subject_code);
      if (json.subject_name) setExtractedSubjectName(json.subject_name);

      const rows: EditableQuestion[] = (json.questions ?? []).map(
        (
          q: {
            part: string;
            question_number: string;
            label: string;
            either_or_group: string | null;
            either_or_branch: string | null;
            parent_question: string | null;
            max_mark: number;
          },
          idx: number
        ) => ({
          tempId: `scan-${Date.now()}-${idx}`,
          part: q.part,
          question_number: q.question_number,
          label: q.label,
          either_or_group: q.either_or_group ?? "",
          either_or_branch: q.either_or_branch ?? "",
          parent_question: q.parent_question ?? "",
          is_compulsory: !q.either_or_group,
          max_mark: String(q.max_mark),
        })
      );

      setDrafts(rows);
      setSuccess(
        `Scanned ${rows.length} questions from ${json.filename}. Review/edit below — nothing is saved until you click Confirm & Save Structure.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to scan question paper."
      );
    } finally {
      setScanning(false);
    }
  }

  function updateDraft(
    tempId: string,
    patch: Partial<Omit<EditableQuestion, "tempId">>
  ) {
    setDrafts((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r))
    );
  }

  function addSingleRow() {
    setDrafts((prev) => [
      ...prev,
      {
        tempId: `new-${Date.now()}`,
        part: "A",
        question_number: "",
        label: "",
        either_or_group: "",
        either_or_branch: "",
        parent_question: "",
        is_compulsory: true,
        max_mark: "2",
      },
    ]);
  }

  function removeRow(tempId: string) {
    setDrafts((prev) => prev.filter((r) => r.tempId !== tempId));
  }

  function removeSection(part: string) {
    const ok = window.confirm(
      `Delete all questions in ${formatPartLabel(part)}?`
    );
    if (!ok) return;
    setDrafts((prev) =>
      prev.filter((d) => d.part.trim().toUpperCase() !== part)
    );
  }

  async function handleConfirmAndSave() {
    if (drafts.length === 0) {
      setError("Add at least one question before saving.");
      return;
    }

    const passNum = Number(passMark);
    const maxNum = calculatedMaxMarks > 0 ? calculatedMaxMarks : Number(exam.max_marks);
    if (!Number.isFinite(passNum) || passNum < 0 || passNum > maxNum) {
      setError(`Pass mark must be between 0 and maximum marks (${maxNum}).`);
      return;
    }

    const seenQ = new Set<string>();
    const payload = [];
    for (let i = 0; i < drafts.length; i++) {
      const r = drafts[i];
      const qNum = r.question_number.trim();
      const mark = Number(r.max_mark);
      if (!qNum) {
        setError(`Row ${i + 1}: Question number is required.`);
        return;
      }
      if (seenQ.has(qNum.toLowerCase())) {
        setError(
          `Duplicate question number "${qNum}" found. Each question number must be unique so it is never counted twice.`
        );
        return;
      }
      if (!Number.isFinite(mark) || mark <= 0) {
        setError(`Question "${qNum}": Max mark must be greater than 0.`);
        return;
      }
      seenQ.add(qNum.toLowerCase());
      payload.push({
        exam_id: exam.id,
        teacher_id: teacherId,
        part: r.part.trim().replace(/^part\s*/i, "").toUpperCase() || "A",
        question_number: qNum,
        label: r.label.trim() || qNum,
        either_or_group: r.either_or_group.trim() || null,
        either_or_branch: r.either_or_branch.trim().toLowerCase() || null,
        parent_question: r.parent_question.trim() || null,
        is_compulsory: !r.either_or_group.trim() && r.is_compulsory,
        max_mark: mark,
        display_order: i + 1,
      });
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const supabase = createClient();

      // Match existing questions by question_number so previously saved marks are PRESERVED!
      const existingMap = new Map(
        savedQuestions.map((q) => [q.question_number.toLowerCase(), q])
      );
      const keepIds = new Set<string>();
      const upsertedList: ExamQuestion[] = [];

      for (const row of payload) {
        const existing = existingMap.get(row.question_number.toLowerCase());
        const baseFields = {
          exam_id: row.exam_id,
          teacher_id: row.teacher_id,
          part: row.part,
          question_number: row.question_number,
          label: row.label,
          either_or_group: row.either_or_group,
          either_or_branch: row.either_or_branch,
          parent_question: row.parent_question,
          max_mark: row.max_mark,
          display_order: row.display_order,
        };

        if (existing) {
          keepIds.add(existing.id);
          let updRes = await supabase
            .from("exam_questions")
            .update({ ...baseFields, is_compulsory: row.is_compulsory })
            .eq("id", existing.id)
            .select()
            .single();

          if (updRes.error && isMissingOptionalColumnError(updRes.error, "is_compulsory")) {
            updRes = await supabase
              .from("exam_questions")
              .update(baseFields)
              .eq("id", existing.id)
              .select()
              .single();
          }
          if (updRes.error || !updRes.data) throw updRes.error || new Error("Update failed");
          upsertedList.push(updRes.data as ExamQuestion);
        } else {
          let insRes = await supabase
            .from("exam_questions")
            .insert({ ...baseFields, is_compulsory: row.is_compulsory })
            .select()
            .single();

          if (insRes.error && isMissingOptionalColumnError(insRes.error, "is_compulsory")) {
            insRes = await supabase
              .from("exam_questions")
              .insert(baseFields)
              .select()
              .single();
          }
          if (insRes.error || !insRes.data) throw insRes.error || new Error("Insert failed");
          keepIds.add(insRes.data.id);
          upsertedList.push(insRes.data as ExamQuestion);
        }
      }

      // Delete only questions removed by the teacher
      const toDelete = savedQuestions
        .filter((q) => !keepIds.has(q.id))
        .map((q) => q.id);
      if (toDelete.length > 0) {
        await supabase.from("exam_questions").delete().in("id", toDelete);
      }

      const examUpdateBase = {
        subject_code: extractedSubjectCode.trim().toUpperCase() || exam.subject_code,
        subject_title: extractedSubjectName.trim() || exam.subject_title,
        max_marks: maxNum,
        pass_mark: passNum,
        structure_confirmed: true,
        status: exam.status === "completed" ? "completed" : "ready",
      };

      let updExamRes = await supabase
        .from("exams")
        .update({ ...examUpdateBase, allow_decimal_marks: allowDecimals })
        .eq("id", exam.id)
        .select()
        .single();

      if (updExamRes.error && isMissingOptionalColumnError(updExamRes.error, "allow_decimal_marks")) {
        updExamRes = await supabase
          .from("exams")
          .update(examUpdateBase)
          .eq("id", exam.id)
          .select()
          .single();
      }
      if (updExamRes.error || !updExamRes.data) {
        throw updExamRes.error || new Error("Could not update exam.");
      }

      setSavedQuestions(upsertedList);
      setDrafts(upsertedList.map(toEditable));
      onQuestionsConfirmed(upsertedList, updExamRes.data as Exam);
      setSuccess(
        `Saved ${upsertedList.length} questions (Max Marks: ${maxNum}, Pass Mark: ${passNum}). Existing saved marks were preserved!`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save question structure."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
            <span>{success}</span>
          </div>
          {savedQuestions.length > 0 && onNextStep && (
            <button
              type="button"
              onClick={onNextStep}
              className="btn-primary text-xs px-4 py-2 whitespace-nowrap shrink-0"
            >
              NEXT: Student Marks Entry
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Option 1: Optional AI Question Paper Upload */}
      <div className="card p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-xl font-bold text-burgundy flex items-center gap-2">
              <FileScan className="w-5 h-5 text-maroon" />
              Option A: Scan Question Paper (Optional)
            </h2>
            <p className="text-sm text-muted mt-1">
              Have a question paper photo or PDF? Upload it and Gemini extracts
              Subject Code, Subject Name, Parts A/B/C/D, either-or choices, and
              marks for you to edit before saving.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="btn-primary text-sm">
              {scanning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              {scanning ? "Scanning..." : "Upload Question Paper"}
              <input
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={handleScanFile}
                disabled={scanning}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={handleLoadPreset}
              className="btn-gold text-sm"
            >
              <Sparkles className="w-4 h-4" />
              Quick CAT 50 Preset
            </button>
          </div>
        </div>
      </div>

      {/* Option 2: Manual Question Structure Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Generate Section (e.g., Part A: Q1-Q10, 2 marks each) */}
        <div className="card p-5 space-y-4">
          <div className="font-serif text-lg font-bold text-burgundy flex items-center gap-2">
            <Layers className="w-5 h-5 text-maroon" />
            Add Section (Range Generator)
          </div>
          <p className="text-xs text-muted">
            Example: Part <strong>A</strong>, Questions <strong>1</strong> to{" "}
            <strong>10</strong>, <strong>2</strong> marks each → creates 10
            compulsory questions totaling 20 marks.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                Section
              </label>
              <input
                type="text"
                value={secName}
                onChange={(e) => setSecName(e.target.value.toUpperCase())}
                placeholder="A"
                className="input-field py-1.5 text-sm uppercase font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                Start Q#
              </label>
              <input
                type="number"
                min={1}
                value={secStart}
                onChange={(e) => setSecStart(e.target.value)}
                className="input-field py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                End Q#
              </label>
              <input
                type="number"
                min={1}
                value={secEnd}
                onChange={(e) => setSecEnd(e.target.value)}
                className="input-field py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                Marks / Q
              </label>
              <input
                type="number"
                min={0.5}
                step="0.5"
                value={secMarks}
                onChange={(e) => setSecMarks(e.target.value)}
                className="input-field py-1.5 text-sm"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={secCompulsory}
                onChange={(e) => setSecCompulsory(e.target.checked)}
                className="accent-maroon"
              />
              Compulsory questions
            </label>
            <button
              type="button"
              onClick={handleGenerateSection}
              className="btn-primary text-xs px-4 py-2"
            >
              <Plus className="w-4 h-4" />
              Add Section
            </button>
          </div>
        </div>

        {/* Add Optional / Either-Or Group (e.g., Q6(a) OR Q6(b), 8 marks each) */}
        <div className="card p-5 space-y-4">
          <div className="font-serif text-lg font-bold text-burgundy flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-maroon" />
            Add Optional Either-Or Group
          </div>
          <p className="text-xs text-muted">
            Example: Part <strong>B</strong>, Question <strong>6</strong>,
            Alternatives <strong>a, b</strong>, <strong>8</strong> marks each →
            creates <code>6(a) OR 6(b)</code> counted once toward max marks.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                Section
              </label>
              <input
                type="text"
                value={optPart}
                onChange={(e) => setOptPart(e.target.value.toUpperCase())}
                placeholder="B"
                className="input-field py-1.5 text-sm uppercase font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                Q. Number
              </label>
              <input
                type="text"
                value={optGroupQNo}
                onChange={(e) => setOptGroupQNo(e.target.value)}
                placeholder="6"
                className="input-field py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                Choices
              </label>
              <input
                type="text"
                value={optBranches}
                onChange={(e) => setOptBranches(e.target.value)}
                placeholder="a, b"
                className="input-field py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted mb-1">
                Marks Each
              </label>
              <input
                type="number"
                min={0.5}
                step="0.5"
                value={optMarks}
                onChange={(e) => setOptMarks(e.target.value)}
                className="input-field py-1.5 text-sm"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={addSingleRow}
              className="btn-secondary text-xs px-3 py-2"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Single Question
            </button>
            <button
              type="button"
              onClick={handleAddOptionalGroup}
              className="btn-primary text-xs px-4 py-2"
            >
              <Plus className="w-4 h-4" />
              Add Either-Or Group
            </button>
          </div>
        </div>
      </div>

      {/* Section Summary Pills + Save Bar */}
      <div className="card overflow-hidden">
        <div className="p-4 sm:p-5 bg-cream border-b border-[#EADFE2] space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="font-serif text-lg font-bold text-burgundy">
                Configured Question Structure ({drafts.length} questions)
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {sectionBreakdown.map((sec) => (
                  <span
                    key={sec.part}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#DECED4] px-3 py-1 font-semibold text-burgundy"
                  >
                    {sec.label}: {sec.max} marks ({sec.count}Q)
                    <button
                      type="button"
                      onClick={() => removeSection(sec.part)}
                      className="text-muted hover:text-red-800 cursor-pointer"
                      title={`Delete ${sec.label}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <span className="inline-flex items-center rounded-full bg-burgundy text-white px-3 py-1 font-bold">
                  Auto Max Total: {calculatedMaxMarks} marks
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleConfirmAndSave}
              disabled={saving || drafts.length === 0}
              className="btn-primary text-sm px-5 py-2.5 whitespace-nowrap shrink-0"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {saving ? "Saving..." : "Confirm & Save Structure"}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-[#E5D6DC]">
            <div>
              <label className="block text-[11px] font-semibold text-burgundy mb-1">
                Subject Code
              </label>
              <input
                type="text"
                value={extractedSubjectCode}
                onChange={(e) =>
                  setExtractedSubjectCode(e.target.value.toUpperCase())
                }
                className="input-field py-1.5 text-xs uppercase font-semibold"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-burgundy mb-1">
                Subject Name
              </label>
              <input
                type="text"
                value={extractedSubjectName}
                onChange={(e) => setExtractedSubjectName(e.target.value)}
                className="input-field py-1.5 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-burgundy mb-1">
                Pass Mark (/{calculatedMaxMarks || exam.max_marks})
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={passMark}
                onChange={(e) => setPassMark(e.target.value)}
                className="input-field py-1.5 text-xs font-semibold"
              />
            </div>
            <label className="flex items-end pb-2 gap-2 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={allowDecimals}
                onChange={(e) => setAllowDecimals(e.target.checked)}
                className="accent-maroon"
              />
              Allow decimals
            </label>
          </div>
        </div>

        {drafts.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">
            No questions configured yet. Use <strong>Add Section</strong> or{" "}
            <strong>Add Optional Either-Or Group</strong> above (or upload a
            question paper).
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="bg-maroon text-white text-xs sticky top-0 z-10">
                <tr>
                  <th className="px-3 py-2.5 w-20">Part</th>
                  <th className="px-3 py-2.5 w-28">Q. No</th>
                  <th className="px-3 py-2.5 w-28">Label</th>
                  <th className="px-3 py-2.5 w-28">Optional Group</th>
                  <th className="px-3 py-2.5 w-20">Choice</th>
                  <th className="px-3 py-2.5 w-24">Max Mark</th>
                  <th className="px-3 py-2.5 w-24">Type</th>
                  <th className="px-3 py-2.5 w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EADFE2]">
                {drafts.map((row) => (
                  <tr key={row.tempId} className="bg-white hover:bg-[#FCF7F8]">
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.part}
                        onChange={(e) =>
                          updateDraft(row.tempId, {
                            part: e.target.value.toUpperCase(),
                          })
                        }
                        className="input-field py-1 px-2 text-xs font-semibold uppercase"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.question_number}
                        onChange={(e) =>
                          updateDraft(row.tempId, {
                            question_number: e.target.value,
                            label:
                              row.label === row.question_number
                                ? e.target.value
                                : row.label,
                          })
                        }
                        className="input-field py-1 px-2 text-xs font-mono"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.label}
                        onChange={(e) =>
                          updateDraft(row.tempId, { label: e.target.value })
                        }
                        className="input-field py-1 px-2 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.either_or_group}
                        onChange={(e) =>
                          updateDraft(row.tempId, {
                            either_or_group: e.target.value,
                            is_compulsory: !e.target.value.trim(),
                          })
                        }
                        placeholder="e.g. Q6"
                        className="input-field py-1 px-2 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.either_or_branch}
                        onChange={(e) =>
                          updateDraft(row.tempId, {
                            either_or_branch: e.target.value,
                          })
                        }
                        placeholder="a / b"
                        className="input-field py-1 px-2 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0.5}
                        max={200}
                        step="0.5"
                        value={row.max_mark}
                        onChange={(e) =>
                          updateDraft(row.tempId, { max_mark: e.target.value })
                        }
                        className="input-field py-1 px-2 text-xs font-bold"
                      />
                    </td>
                    <td className="px-3 py-2 text-[11px] font-semibold">
                      {row.either_or_group.trim() ? (
                        <span className="inline-flex rounded-full bg-gold-soft text-burgundy px-2 py-0.5">
                          Either-Or
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-emerald-50 text-emerald-800 px-2 py-0.5">
                          Compulsory
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeRow(row.tempId)}
                        className="p-1 rounded text-muted hover:text-red-800 hover:bg-fail-row cursor-pointer"
                        aria-label="Delete question"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
