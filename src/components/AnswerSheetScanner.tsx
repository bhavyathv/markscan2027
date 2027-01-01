"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Camera,
  Upload,
  QrCode,
  Play,
  Pause,
  RotateCw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Trash2,
  X,
  Smartphone,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  ShieldAlert,
  CheckCheck,
  FilePlus2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  buildAnswerSheetWarnings,
  computeDetailedStudentMarks,
  formatPartLabel,
} from "@/lib/marks-math";
import {
  isMissingOptionalColumnError,
  normalizeRegisterNumber,
} from "@/lib/validation";
import type {
  Exam,
  ExamQuestion,
  MarkRow,
  Student,
  Submission,
} from "@/types/database";

interface QueueItem {
  queueId: string;
  /** Multiple files ONLY when belonging to the same single student's multi-page answer sheet */
  files: File[];
  previewUrls: string[];
  displayName: string;
  selectedStudentId: string;
  status:
    | "queued"
    | "processing"
    | "needs_review"
    | "confirmed"
    | "rate_limited"
    | "error";
  errorMessage?: string;
  imagePath?: string | null;
  modelUsed?: string;
  extractedStudentName: string;
  registerNumber: string;
  rollNo: string;
  yearBranchSection: string;
  subjectCode: string;
  subjectTitle: string;
  examDate: string;
  matchedStudentId: string;
  identityStatus: "match" | "mismatch" | "unverified";
  identityMessage: string;
  marksByQuestionId: Record<string, string>; // "" = empty/unattempted (NOT 0!)
  unclearQuestionIds: string[];
  acceptedQuestionIds: string[];
  grandTotalNumbers: string;
  grandTotalWords: string;
  unclearFields: string[];
}

interface AnswerSheetScannerProps {
  exam: Exam;
  teacherId: string;
  students: Student[];
  questions: ExamQuestion[];
  /** Currently selected student in Student Marks Entry (used for Workflow A: Individual Upload) */
  selectedStudent?: Student | null;
  existingConfirmedStudentIds: Set<string>;
  onSaved: (marks: MarkRow[], submission: Submission) => void;
}

function dataUrlToFile(
  dataUrl: string,
  filename: string,
  mimeType: string
): File {
  const [header, base64] = dataUrl.split(",");
  const mimeMatch = header.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : mimeType || "image/jpeg";
  const binary = atob(base64);
  const arr = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
  return new File([arr], filename, { type: mime });
}

export function AnswerSheetScanner({
  exam,
  teacherId,
  students,
  questions,
  selectedStudent = null,
  existingConfirmedStudentIds,
  onSaved,
}: AnswerSheetScannerProps) {
  const [uploadMode, setUploadMode] = useState<"individual" | "bulk">(
    "individual"
  );
  const [targetStudentId, setTargetStudentId] = useState<string>(
    selectedStudent?.id ?? students[0]?.id ?? ""
  );
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [previewPageIdx, setPreviewPageIdx] = useState(0);
  const [processingBulk, setProcessingBulk] = useState(false);
  const [rateLimitMessage, setRateLimitMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stopRequestedRef = useRef(false);

  // Sync target student when parent switches active student
  useEffect(() => {
    if (selectedStudent?.id) {
      setTargetStudentId(selectedStudent.id);
    }
  }, [selectedStudent?.id]);

  // Reset preview page when switching queue item
  useEffect(() => {
    setPreviewPageIdx(0);
  }, [activeId]);

  // QR pairing modal state
  const [qrOpen, setQrOpen] = useState(false);
  const [pairToken, setPairToken] = useState("");
  const [pairUrl, setPairUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [pairedConnected, setPairedConnected] = useState(false);

  function buildQueueItem(files: File[], studentId: string): QueueItem {
    const label =
      files.length > 1
        ? `${files[0].name} (+${files.length - 1} pages)`
        : files[0].name;
    return {
      queueId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      files,
      previewUrls: files.map((f) => URL.createObjectURL(f)),
      displayName: label,
      selectedStudentId: studentId,
      status: "queued",
      extractedStudentName: "",
      registerNumber: "",
      rollNo: "",
      yearBranchSection: "",
      subjectCode: "",
      subjectTitle: "",
      examDate: "",
      matchedStudentId: studentId,
      identityStatus: "unverified",
      identityMessage: "",
      marksByQuestionId: {},
      unclearQuestionIds: [],
      acceptedQuestionIds: [],
      grandTotalNumbers: "",
      grandTotalWords: "",
      unclearFields: [],
    };
  }

  /**
   * Workflow A: All selected files belong to ONE student's answer sheet (single or multi-page PDF / multiple page photos).
   */
  async function handleIndividualUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    if (questions.length === 0) {
      setError("Please configure the Question Structure first (Tab 2).");
      return;
    }
    if (!targetStudentId) {
      setError("Please select a student from the class list first.");
      return;
    }

    setError(null);
    setBanner(null);
    const item = buildQueueItem(files, targetStudentId);
    setQueue((prev) => [item, ...prev]);
    setActiveId(item.queueId);
    await processSingleItem(item, false);
  }

  /**
   * Workflow B: Each uploaded file is a SEPARATE student's answer sheet — processed independently!
   */
  function handleBulkUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    const newItems = files.map((file) => buildQueueItem([file], ""));
    setQueue((prev) => [...prev, ...newItems]);
    setBanner(
      `Queued ${files.length} separate student answer sheet${files.length === 1 ? "" : "s"}. Each will be identified independently.`
    );
  }

  async function processSingleItem(
    item: QueueItem,
    useFallback = false
  ): Promise<"ok" | "rate_limited" | "error"> {
    setQueue((prev) =>
      prev.map((q) =>
        q.queueId === item.queueId
          ? { ...q, status: "processing", errorMessage: undefined }
          : q
      )
    );

    try {
      const formData = new FormData();
      for (const file of item.files) {
        formData.append("files", file);
      }
      if (item.selectedStudentId) {
        formData.append("selectedStudentId", item.selectedStudentId);
      }

      const endpoint = `/api/exams/${exam.id}/answer-sheets/scan${
        useFallback ? "?reread=true" : ""
      }`;
      const res = await fetch(endpoint, { method: "POST", body: formData });
      const json = await res.json();

      if (res.status === 429) {
        setRateLimitMessage(
          json.error ||
            "Daily Gemini rate limit reached. Remaining sheets stay in your queue — resume later!"
        );
        setQueue((prev) =>
          prev.map((q) =>
            q.queueId === item.queueId
              ? { ...q, status: "rate_limited", errorMessage: json.error }
              : q
          )
        );
        return "rate_limited";
      }

      if (!res.ok) {
        setQueue((prev) =>
          prev.map((q) =>
            q.queueId === item.queueId
              ? {
                  ...q,
                  status: "error",
                  errorMessage: json.error || "Extraction failed.",
                }
              : q
          )
        );
        return "error";
      }

      const ext = json.extracted;
      const marksStrings: Record<string, string> = {};
      for (const q of questions) {
        const val = json.marks_by_question_id?.[q.id];
        marksStrings[q.id] =
          val === null || val === undefined ? "" : String(val);
      }

      setQueue((prev) =>
        prev.map((q) =>
          q.queueId === item.queueId
            ? {
                ...q,
                status: "needs_review",
                imagePath: json.image_path,
                modelUsed: json.model_used,
                extractedStudentName: ext.student_name ?? "",
                registerNumber: ext.register_number ?? "",
                rollNo: ext.roll_no ?? "",
                yearBranchSection: ext.year_branch_section ?? "",
                subjectCode: ext.subject_code ?? "",
                subjectTitle: ext.subject_title ?? "",
                examDate: ext.exam_date ?? "",
                matchedStudentId: json.matched_student_id ?? "",
                identityStatus: json.identity_status ?? "unverified",
                identityMessage: json.identity_message ?? "",
                marksByQuestionId: marksStrings,
                unclearQuestionIds: Array.isArray(json.unclear_question_ids)
                  ? json.unclear_question_ids
                  : [],
                acceptedQuestionIds: [],
                grandTotalNumbers:
                  ext.grand_total_numbers !== null &&
                  ext.grand_total_numbers !== undefined
                    ? String(ext.grand_total_numbers)
                    : "",
                grandTotalWords: ext.grand_total_words ?? "",
                unclearFields: Array.isArray(ext.unclear_fields)
                  ? ext.unclear_fields
                  : [],
              }
            : q
        )
      );

      setActiveId((curr) => curr ?? item.queueId);
      return "ok";
    } catch (err) {
      setQueue((prev) =>
        prev.map((q) =>
          q.queueId === item.queueId
            ? {
                ...q,
                status: "error",
                errorMessage:
                  err instanceof Error ? err.message : "Network error",
              }
            : q
        )
      );
      return "error";
    }
  }

  async function handleStartQueue() {
    if (questions.length === 0) {
      setError("Please configure the Question Structure first (Tab 2).");
      return;
    }

    stopRequestedRef.current = false;
    setProcessingBulk(true);
    setRateLimitMessage(null);
    setError(null);

    const pending = queue.filter(
      (q) => q.status === "queued" || q.status === "rate_limited"
    );

    for (const item of pending) {
      if (stopRequestedRef.current) break;
      const outcome = await processSingleItem(item, false);
      if (outcome === "rate_limited") break;
    }

    setProcessingBulk(false);
  }

  function updateActive(updater: (item: QueueItem) => QueueItem) {
    if (!activeId) return;
    setQueue((prev) =>
      prev.map((q) => (q.queueId === activeId ? updater(q) : q))
    );
  }

  const activeItem = queue.find((q) => q.queueId === activeId) ?? null;

  const activeCalc = useMemo(() => {
    if (!activeItem) {
      return {
        numericMap: {} as Record<string, number | null>,
        detailed: null,
        warnings: [] as string[],
      };
    }

    const numericMap: Record<string, number | null> = {};
    for (const q of questions) {
      const raw = (activeItem.marksByQuestionId[q.id] ?? "").trim();
      numericMap[q.id] =
        raw === "" ? null : Number.isFinite(Number(raw)) ? Number(raw) : null;
    }

    const detailed = computeDetailedStudentMarks(
      questions,
      numericMap,
      null,
      Number(exam.max_marks),
      Number(exam.pass_mark),
      false
    );

    const gtnRaw = activeItem.grandTotalNumbers.trim();
    const gtn =
      gtnRaw === "" ? null : Number.isFinite(Number(gtnRaw)) ? Number(gtnRaw) : null;

    const warnings = buildAnswerSheetWarnings({
      questions,
      marksByQuestionId: numericMap,
      grandTotalNumbers: gtn,
      grandTotalWords: activeItem.grandTotalWords,
      registerNumber: normalizeRegisterNumber(activeItem.registerNumber),
      matchedStudentId: activeItem.matchedStudentId || null,
      extractedSubjectCode: activeItem.subjectCode,
      examSubjectCode: exam.subject_code,
      existingConfirmedStudentIds,
    });

    return { numericMap, detailed, warnings };
  }, [activeItem, questions, exam, existingConfirmedStudentIds]);

  function getQuestionRowStatus(item: QueueItem, q: ExamQuestion) {
    const raw = (item.marksByQuestionId[q.id] ?? "").trim();
    const isUnclear = item.unclearQuestionIds.includes(q.id);
    const isAccepted = item.acceptedQuestionIds.includes(q.id);

    if (raw === "") {
      return isUnclear
        ? { label: "Unclear / Blank", tone: "amber" as const, clear: false }
        : { label: "Not Attempted", tone: "muted" as const, clear: false };
    }
    const val = Number(raw);
    if (!Number.isFinite(val) || val < 0) {
      return { label: "Invalid", tone: "red" as const, clear: false };
    }
    if (val > Number(q.max_mark)) {
      return { label: "Exceeds Max", tone: "red" as const, clear: false };
    }
    if (
      q.either_or_group &&
      activeCalc.detailed?.bothBranchesGroups.includes(q.either_or_group)
    ) {
      return { label: "Conflict (Both)", tone: "red" as const, clear: false };
    }
    if (isUnclear && !isAccepted) {
      return { label: "Review (Unclear)", tone: "amber" as const, clear: false };
    }
    if (isAccepted) {
      return { label: "Accepted", tone: "green" as const, clear: true };
    }
    return { label: "Review", tone: "amber" as const, clear: true };
  }

  function handleAcceptAllClear() {
    if (!activeItem) return;
    const clearIds = questions
      .filter((q) => getQuestionRowStatus(activeItem, q).clear)
      .map((q) => q.id);
    updateActive((it) => ({
      ...it,
      acceptedQuestionIds: Array.from(
        new Set([...it.acceptedQuestionIds, ...clearIds])
      ),
    }));
  }

  async function handleSaveActiveSheet() {
    if (!activeItem) return;
    if (!activeItem.matchedStudentId) {
      setError(
        "Please select the matching student from the class list before saving."
      );
      return;
    }

    const matchedStu = students.find(
      (s) => s.id === activeItem.matchedStudentId
    );

    // Explicitly warn before overwriting previously saved marks!
    if (existingConfirmedStudentIds.has(activeItem.matchedStudentId)) {
      const ok = window.confirm(
        `${matchedStu?.name || "This student"} already has saved marks in this exam. Do you want to overwrite them with these verified scanned marks?`
      );
      if (!ok) return;
    }

    // Warn on identity mismatch
    if (activeItem.identityStatus === "mismatch") {
      const ok = window.confirm(
        `Identity mismatch detected!\n\n${activeItem.identityMessage}\n\nAre you sure you want to save these marks to ${matchedStu?.name} (${matchedStu?.register_number})?`
      );
      if (!ok) return;
    }

    // Block negative, exceeded, or double-counted optional alternatives
    if (activeCalc.detailed) {
      if (activeCalc.detailed.negativeQuestions.length > 0) {
        setError(
          `Fix negative mark(s): ${activeCalc.detailed.negativeQuestions.join(", ")}.`
        );
        return;
      }
      if (activeCalc.detailed.exceededQuestions.length > 0) {
        setError(
          `Fix mark(s) exceeding max: ${activeCalc.detailed.exceededQuestions.join(", ")}.`
        );
        return;
      }
      if (activeCalc.detailed.bothBranchesGroups.length > 0) {
        setError(
          `Both alternatives contain marks in ${activeCalc.detailed.bothBranchesGroups.join(", ")}. Clear the unattempted option so it stays empty.`
        );
        return;
      }
      if (!exam.allow_decimal_marks) {
        const decBad = questions.filter((q) => {
          const v = activeCalc.numericMap[q.id];
          return typeof v === "number" && !Number.isInteger(v);
        });
        if (decBad.length > 0) {
          setError(
            `Decimal marks are disabled (${decBad.map((q) => `Q${q.question_number}`).join(", ")}). Round them or enable decimals in Exam Details.`
          );
          return;
        }
      }
    }

    setSaving(true);
    setError(null);
    setBanner(null);

    try {
      const supabase = createClient();
      const total = activeCalc.detailed?.overallObtained ?? null;
      const gtnVal = activeItem.grandTotalNumbers.trim()
        ? Number(activeItem.grandTotalNumbers.trim())
        : total;

      const { data: submission, error: subErr } = await supabase
        .from("submissions")
        .insert({
          exam_id: exam.id,
          teacher_id: teacherId,
          student_id: activeItem.matchedStudentId,
          image_path: activeItem.imagePath ?? null,
          original_filename: activeItem.displayName,
          extracted_register_number: normalizeRegisterNumber(
            activeItem.registerNumber
          ),
          extracted_roll_no: activeItem.rollNo.trim(),
          extracted_year_branch_section: activeItem.yearBranchSection.trim(),
          extracted_subject_code: activeItem.subjectCode.trim().toUpperCase(),
          extracted_subject_title: activeItem.subjectTitle.trim(),
          extracted_date: activeItem.examDate.trim(),
          grand_total_numbers: Number.isFinite(gtnVal) ? gtnVal : null,
          grand_total_words: activeItem.grandTotalWords.trim(),
          computed_total: total,
          status: "confirmed",
          warnings: activeCalc.warnings,
          unclear_fields: activeItem.unclearFields,
        })
        .select()
        .single();

      if (subErr || !submission) {
        throw subErr || new Error("Could not save submission.");
      }

      const baseMarkRows = questions.map((q) => {
        const val = activeCalc.numericMap[q.id];
        return {
          exam_id: exam.id,
          teacher_id: teacherId,
          student_id: activeItem.matchedStudentId,
          question_id: q.id,
          submission_id: submission.id,
          mark_obtained: val,
          is_unclear: activeItem.unclearQuestionIds.includes(q.id),
        };
      });

      const withAttempted = baseMarkRows.map((row) => ({
        ...row,
        is_attempted: row.mark_obtained !== null,
      }));

      let marksRes = await supabase
        .from("marks")
        .upsert(withAttempted, { onConflict: "student_id,question_id" })
        .select();

      if (
        marksRes.error &&
        isMissingOptionalColumnError(marksRes.error, "is_attempted")
      ) {
        marksRes = await supabase
          .from("marks")
          .upsert(baseMarkRows, { onConflict: "student_id,question_id" })
          .select();
      }
      if (marksRes.error) throw marksRes.error;

      onSaved((marksRes.data ?? []) as MarkRow[], submission as Submission);

      setQueue((prev) =>
        prev.map((q) =>
          q.queueId === activeItem.queueId ? { ...q, status: "confirmed" } : q
        )
      );

      const nextReview = queue.find(
        (q) =>
          q.queueId !== activeItem.queueId && q.status === "needs_review"
      );
      setActiveId(nextReview?.queueId ?? activeItem.queueId);
      setBanner(
        `Saved question-wise marks for ${matchedStu?.name ?? "student"}! Marksheet, totals, ranks, Excel & PDF exports updated.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save marks.");
    } finally {
      setSaving(false);
    }
  }

  function handleRejectActive() {
    if (!activeItem) return;
    const ok = window.confirm(
      `Reject and remove "${activeItem.displayName}" without saving marks?`
    );
    if (!ok) return;
    setQueue((prev) => prev.filter((q) => q.queueId !== activeItem.queueId));
    setActiveId(null);
  }

  async function handleOpenQr() {
    const token =
      Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    const base = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${base}/pair/${token}?exam=${exam.id}`;
    setPairToken(token);
    setPairUrl(url);
    const dataUrl = await QRCode.toDataURL(url, { width: 220, margin: 2 });
    setQrDataUrl(dataUrl);
    setQrOpen(true);
  }

  useEffect(() => {
    if (!qrOpen || !pairToken) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`markscan-pair-${pairToken}`)
      .on("broadcast", { event: "sheet_photo" }, ({ payload }) => {
        if (payload?.dataUrl) {
          const file = dataUrlToFile(
            payload.dataUrl,
            payload.filename || `phone-${Date.now()}.jpg`,
            payload.mimeType || "image/jpeg"
          );
          const item = buildQueueItem([file], "");
          setQueue((prev) => [...prev, item]);
          setBanner("Received 1 photo from paired phone camera!");
        }
      })
      .subscribe((status) => {
        setPairedConnected(status === "SUBSCRIBED");
      });

    return () => {
      supabase.removeChannel(channel);
      setPairedConnected(false);
    };
  }, [qrOpen, pairToken]);

  const queuedCount = queue.filter(
    (q) => q.status === "queued" || q.status === "rate_limited"
  ).length;
  const activePreviewUrl = activeItem?.previewUrls[previewPageIdx] ?? null;
  const activePreviewFile = activeItem?.files[previewPageIdx] ?? null;
  const targetStuObj = students.find((s) => s.id === targetStudentId) ?? null;

  return (
    <div className="space-y-5">
      {rateLimitMessage && (
        <div className="rounded-xl bg-pass-edge-row border border-amber-400 px-4 py-3 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{rateLimitMessage}</span>
          </div>
          {queuedCount > 0 && (
            <button
              type="button"
              onClick={handleStartQueue}
              className="btn-primary text-xs px-3 py-1.5"
            >
              Resume Queue ({queuedCount})
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-fail-row border border-red-300 px-4 py-3 text-sm text-red-900 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{banner}</span>
        </div>
      )}

      {/* Workflow Mode Switcher */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-[#DECED4] bg-cream p-1 self-start">
            <button
              type="button"
              onClick={() => setUploadMode("individual")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                uploadMode === "individual"
                  ? "bg-burgundy text-white shadow-sm"
                  : "text-burgundy hover:bg-white/60"
              }`}
            >
              A. Individual Student Upload
            </button>
            <button
              type="button"
              onClick={() => setUploadMode("bulk")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                uploadMode === "bulk"
                  ? "bg-burgundy text-white shadow-sm"
                  : "text-burgundy hover:bg-white/60"
              }`}
            >
              B. Multiple Separate Sheets
            </button>
          </div>

          <button
            type="button"
            onClick={handleOpenQr}
            className="btn-gold text-xs px-3.5 py-2 self-start sm:self-auto"
          >
            <QrCode className="w-4 h-4" />
            Pair Phone Camera (QR)
          </button>
        </div>

        {uploadMode === "individual" ? (
          <div className="rounded-xl border border-gold/60 bg-cream/60 p-4 space-y-3">
            <div className="text-xs text-muted">
              Select a student and upload their individual scanned answer sheet
              (<strong>PDF, JPG, JPEG, or PNG</strong>). You can select{" "}
              <strong>multiple page photos</strong> for this SAME student at
              once — they will be analyzed together without mixing with other
              students.
            </div>
            <div className="flex flex-col md:flex-row gap-3">
              <select
                value={targetStudentId}
                onChange={(e) => setTargetStudentId(e.target.value)}
                className="input-field py-2.5 text-sm font-semibold flex-1"
              >
                {students.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    #{typeof s.serial_no === "number" ? s.serial_no : i + 1} ·{" "}
                    {s.register_number} · {s.roll_no || "-"} · {s.name}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap gap-2">
                <label className="btn-primary text-sm whitespace-nowrap">
                  <FilePlus2 className="w-4 h-4" />
                  Upload Sheet / Pages
                  <input
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    multiple
                    onChange={handleIndividualUpload}
                    className="hidden"
                  />
                </label>

                <label className="btn-secondary text-sm whitespace-nowrap">
                  <Camera className="w-4 h-4" />
                  Take Photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleIndividualUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            {targetStuObj && existingConfirmedStudentIds.has(targetStuObj.id) && (
              <div className="text-[11px] font-semibold text-amber-900">
                Note: {targetStuObj.name} already has saved marks. You will be
                asked to confirm before any overwrite happens.
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-[#DECED4] bg-cream/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-muted">
              Select multiple <strong>separate student answer sheets</strong>{" "}
              (one file per student). Each sheet is queued and identified
              independently against your class list.
            </div>
            <label className="btn-primary text-sm whitespace-nowrap shrink-0">
              <Upload className="w-4 h-4" />
              Add Multiple Student Sheets
              <input
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                multiple
                onChange={handleBulkUpload}
                className="hidden"
              />
            </label>
          </div>
        )}

        {/* Queue strip */}
        {queue.length > 0 && (
          <div className="rounded-xl border border-[#DECED4] bg-cream p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-burgundy">
                Uploaded Answer Sheets ({queue.length} · {queuedCount} queued)
              </span>
              <div className="flex gap-2">
                {processingBulk ? (
                  <button
                    type="button"
                    onClick={() => {
                      stopRequestedRef.current = true;
                    }}
                    className="btn-secondary text-xs px-3 py-1.5"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                ) : (
                  queuedCount > 0 && (
                    <button
                      type="button"
                      onClick={handleStartQueue}
                      className="btn-primary text-xs px-3.5 py-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Extract Queued ({queuedCount})
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1">
              {queue.map((item, idx) => (
                <button
                  key={item.queueId}
                  type="button"
                  onClick={() => setActiveId(item.queueId)}
                  className={`shrink-0 rounded-xl border p-2.5 text-left w-44 transition-all cursor-pointer ${
                    activeId === item.queueId
                      ? "border-maroon bg-white shadow-sm ring-2 ring-maroon/20"
                      : "border-[#DECED4] bg-white hover:border-maroon"
                  }`}
                >
                  <div className="text-[11px] font-semibold truncate">
                    #{idx + 1} {item.displayName}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] font-bold">
                    <span
                      className={
                        item.status === "confirmed"
                          ? "text-emerald-700"
                          : item.status === "needs_review"
                            ? "text-amber-800"
                            : item.status === "rate_limited" ||
                                item.status === "error"
                              ? "text-red-800"
                              : "text-muted"
                      }
                    >
                      {item.status === "processing"
                        ? "EXTRACTING..."
                        : item.status.replace("_", " ").toUpperCase()}
                    </span>
                    {item.status === "processing" && (
                      <Loader2 className="w-3 h-3 animate-spin text-maroon" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Review Screen: Document Preview + Identity Check + Question-wise Marks Table */}
      {activeItem && activeItem.status === "processing" && (
        <div className="card p-10 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-maroon mx-auto" />
          <div className="font-serif text-lg font-bold text-burgundy">
            Reading awarded marks from {activeItem.displayName}...
          </div>
          <p className="text-xs text-muted">
            Checking student identity and extracting question-wise marks using
            Gemini. This takes a few seconds.
          </p>
        </div>
      )}

      {activeItem &&
        (activeItem.status === "needs_review" ||
          activeItem.status === "confirmed" ||
          activeItem.status === "error") && (
          <div className="card p-5 sm:p-6 space-y-5 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-bold text-burgundy">
                  Extracted Question-Wise Marks Review
                </h3>
                <p className="text-xs text-muted">
                  {activeItem.displayName}
                  {activeItem.modelUsed && (
                    <>
                      {" "}
                      · Read with <code>{activeItem.modelUsed}</code>
                    </>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => processSingleItem(activeItem, true)}
                  className="btn-secondary text-xs px-3 py-1.5"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Re-read
                </button>
                <button
                  type="button"
                  onClick={handleRejectActive}
                  className="btn-secondary text-xs px-3 py-1.5 text-red-800 hover:border-red-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Reject Extraction
                </button>
              </div>
            </div>

            {activeItem.errorMessage && (
              <div className="rounded-xl bg-fail-row border border-red-300 p-3 text-xs text-red-900">
                {activeItem.errorMessage}
              </div>
            )}

            {/* Identity Verification Banner */}
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
                activeItem.identityStatus === "match"
                  ? "bg-emerald-50 border-emerald-300 text-emerald-950"
                  : activeItem.identityStatus === "mismatch"
                    ? "bg-fail-row border-red-400 text-red-950 font-semibold"
                    : "bg-pass-edge-row border-amber-400 text-amber-950"
              }`}
            >
              {activeItem.identityStatus === "match" ? (
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 flex-1">
                <div>{activeItem.identityMessage}</div>
                <div className="text-[11px] font-normal opacity-90">
                  Extracted: Name{" "}
                  <strong>{activeItem.extractedStudentName || "-"}</strong> ·
                  Reg{" "}
                  <strong className="font-mono">
                    {activeItem.registerNumber || "-"}
                  </strong>{" "}
                  · Roll <strong>{activeItem.rollNo || "-"}</strong> · Subject{" "}
                  <strong>
                    {activeItem.subjectCode || "-"}{" "}
                    {activeItem.subjectTitle || ""}
                  </strong>
                </div>
              </div>
            </div>

            {/* Warnings */}
            {activeCalc.warnings.length > 0 && (
              <div className="rounded-xl bg-pass-edge-row border border-amber-400 p-3.5 space-y-1 text-xs text-amber-950">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  Verification Warnings ({activeCalc.warnings.length})
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {activeCalc.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {/* Left: Multi-page document preview */}
              <div className="rounded-xl border border-[#DECED4] bg-cream p-3 space-y-2.5">
                {activeItem.previewUrls.length > 1 && (
                  <div className="flex items-center justify-between text-xs font-semibold text-burgundy">
                    <button
                      type="button"
                      disabled={previewPageIdx <= 0}
                      onClick={() => setPreviewPageIdx((i) => i - 1)}
                      className="btn-secondary text-[11px] px-2.5 py-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev Page
                    </button>
                    <span>
                      Page {previewPageIdx + 1} of {activeItem.previewUrls.length}
                    </span>
                    <button
                      type="button"
                      disabled={
                        previewPageIdx >= activeItem.previewUrls.length - 1
                      }
                      onClick={() => setPreviewPageIdx((i) => i + 1)}
                      className="btn-secondary text-[11px] px-2.5 py-1"
                    >
                      Next Page
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-center min-h-[380px]">
                  {activePreviewFile?.type === "application/pdf" ? (
                    <iframe
                      src={activePreviewUrl ?? ""}
                      title="Answer sheet PDF"
                      className="w-full h-[540px] rounded-lg bg-white"
                    />
                  ) : (
                    activePreviewUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activePreviewUrl}
                        alt={`Answer sheet page ${previewPageIdx + 1}`}
                        className="max-h-[560px] w-auto object-contain rounded-lg"
                      />
                    )
                  )}
                </div>
              </div>

              {/* Right: Student Assignment + Question | Extracted Marks | Max | Status Table */}
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-burgundy mb-1">
                    Assign Marks to Student (Class List)
                  </label>
                  <select
                    value={activeItem.matchedStudentId}
                    onChange={(e) =>
                      updateActive((it) => ({
                        ...it,
                        matchedStudentId: e.target.value,
                      }))
                    }
                    className={`input-field text-sm font-semibold ${
                      !activeItem.matchedStudentId
                        ? "border-red-400 bg-fail-row/40"
                        : ""
                    }`}
                  >
                    <option value="">— Select Student Manually —</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.register_number} · {s.roll_no || "-"} · {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-burgundy">
                    Question-Wise Extracted Marks
                  </span>
                  <button
                    type="button"
                    onClick={handleAcceptAllClear}
                    className="btn-secondary text-[11px] px-3 py-1.5"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-emerald-700" />
                    Accept All Clear Marks
                  </button>
                </div>

                <div className="max-h-[410px] overflow-auto rounded-xl border border-[#DECED4] bg-white">
                  <table className="w-full text-xs sm:text-sm text-left border-collapse">
                    <thead className="bg-maroon text-white text-xs sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2">Question</th>
                        <th className="px-3 py-2 w-32">Extracted Marks</th>
                        <th className="px-3 py-2 w-24 text-center">Max</th>
                        <th className="px-3 py-2 w-32">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EADFE2]">
                      {questions.map((q) => {
                        const st = getQuestionRowStatus(activeItem, q);
                        return (
                          <tr
                            key={q.id}
                            className={
                              st.tone === "red"
                                ? "bg-fail-row/60"
                                : st.tone === "amber"
                                  ? "bg-pass-edge-row/40"
                                  : st.tone === "green"
                                    ? "bg-emerald-50/40"
                                    : "bg-white"
                            }
                          >
                            <td className="px-3 py-2 font-semibold text-ink">
                              Q{q.question_number}
                              <div className="text-[10px] font-normal text-muted">
                                {formatPartLabel(q.part)}
                                {q.either_or_group
                                  ? ` · Optional ${q.either_or_group}`
                                  : ""}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                max={Number(q.max_mark)}
                                step={exam.allow_decimal_marks ? "0.5" : "1"}
                                value={activeItem.marksByQuestionId[q.id] ?? ""}
                                onChange={(e) =>
                                  updateActive((it) => ({
                                    ...it,
                                    marksByQuestionId: {
                                      ...it.marksByQuestionId,
                                      [q.id]: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="—"
                                className="input-field py-1 px-2 text-sm font-bold"
                              />
                            </td>
                            <td className="px-3 py-2 text-center font-semibold text-muted">
                              {q.max_mark}
                            </td>
                            <td className="px-3 py-2 text-[11px] font-bold">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 ${
                                  st.tone === "red"
                                    ? "bg-fail-row text-red-900 border border-red-300"
                                    : st.tone === "amber"
                                      ? "bg-amber-100 text-amber-950 border border-amber-300"
                                      : st.tone === "green"
                                        ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                                        : "bg-cream-dark text-muted"
                                }`}
                              >
                                {st.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Live Totals + Save */}
                <div className="rounded-xl bg-cream border border-[#E5D6DC] p-3.5 space-y-2">
                  <div className="flex flex-wrap gap-2 text-xs font-semibold text-burgundy">
                    {activeCalc.detailed?.sections.map((s) => (
                      <span
                        key={s.part}
                        className="rounded-full bg-white border border-[#DECED4] px-2.5 py-0.5"
                      >
                        {s.sectionLabel}: {s.obtainedMarks ?? "-"}/{s.maxMarks}
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="text-sm text-burgundy">
                      Overall:{" "}
                      <strong className="text-lg">
                        {activeCalc.detailed?.overallObtained ?? "-"} /{" "}
                        {activeCalc.detailed?.maxMarks ?? exam.max_marks}
                      </strong>{" "}
                      {activeCalc.detailed?.percentage !== null && (
                        <span className="text-xs font-semibold text-muted">
                          ({activeCalc.detailed?.percentage}% ·{" "}
                          {activeCalc.detailed?.result})
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveActiveSheet}
                      disabled={saving || activeItem.status === "confirmed"}
                      className="btn-primary px-5 py-2.5 text-sm"
                    >
                      {saving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      {activeItem.status === "confirmed"
                        ? "Saved to Marksheet!"
                        : saving
                          ? "Saving..."
                          : "Confirm & Save to Marksheet"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

      {/* QR Pairing Modal */}
      {qrOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="card max-w-sm w-full p-6 space-y-4 text-center animate-fade-in">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-burgundy flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-maroon" />
                Pair Phone Camera
              </h3>
              <button
                type="button"
                onClick={() => setQrOpen(false)}
                className="p-1 rounded-lg hover:bg-cream cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {qrDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt="QR code for phone pairing"
                className="mx-auto rounded-xl border border-[#DECED4] p-2 bg-white"
              />
            )}
            <p className="text-xs text-muted">
              Scan this QR code with your phone camera. Photos you take appear
              live in your queue above.
            </p>
            <div
              className={`text-xs font-semibold ${
                pairedConnected ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              {pairedConnected ? "● Live connection ready" : "Connecting..."}
            </div>
            <div className="text-[10px] font-mono text-muted break-all bg-cream p-2 rounded-lg">
              {pairUrl}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
