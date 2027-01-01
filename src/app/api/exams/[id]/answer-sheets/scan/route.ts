import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  GeminiRateLimitError,
  scanAnswerSheetWithGemini,
} from "@/lib/gemini-exam-ocr";
import { buildAnswerSheetWarnings } from "@/lib/marks-math";
import { normalizeRegisterNumber } from "@/lib/validation";
import type { Exam, ExamQuestion, Student } from "@/types/database";

const ALLOWED_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

function normalizeQKey(q: string): string {
  return q
    .toLowerCase()
    .replace(/^q/, "")
    .replace(/[()\s]/g, "");
}

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeRoll(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: examId } = await context.params;
    const url = new URL(request.url);
    const useFallback = url.searchParams.get("reread") === "true";

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please sign in first." },
        { status: 401 }
      );
    }

    const { data: examData } = await supabase
      .from("exams")
      .select("*")
      .eq("id", examId)
      .maybeSingle();

    if (!examData) {
      return NextResponse.json({ error: "Exam not found." }, { status: 404 });
    }
    const exam = examData as Exam;

    const { data: questionsData } = await supabase
      .from("exam_questions")
      .select("*")
      .eq("exam_id", examId)
      .order("display_order", { ascending: true });

    const questions = (questionsData ?? []) as ExamQuestion[];
    if (questions.length === 0) {
      return NextResponse.json(
        {
          error:
            "Please configure the question structure first (Tab 2: Question Structure).",
        },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const selectedStudentId = String(
      formData.get("selectedStudentId") ?? ""
    ).trim();

    // Accept either multiple page files (`files`) for ONE student OR single `file`
    const uploadedEntries = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File);
    const singleFile = formData.get("file");
    const fileList: File[] =
      uploadedEntries.length > 0
        ? uploadedEntries
        : singleFile instanceof File
          ? [singleFile]
          : [];

    if (fileList.length === 0) {
      return NextResponse.json(
        { error: "Please upload an answer sheet image or PDF." },
        { status: 400 }
      );
    }

    const pages: Array<{ buffer: Buffer; mimeType: string; filename: string }> = [];
    for (const file of fileList) {
      const dot = file.name.lastIndexOf(".");
      const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : ".jpg";
      const mimeType = ALLOWED_MIME[ext] ?? file.type;
      if (!Object.values(ALLOWED_MIME).includes(mimeType)) {
        return NextResponse.json(
          {
            error: `Unsupported format "${file.name}". Upload PDF, JPG, JPEG, PNG, or WebP.`,
          },
          { status: 400 }
        );
      }
      pages.push({
        buffer: Buffer.from(await file.arrayBuffer()),
        mimeType,
        filename: file.name,
      });
    }

    // Store all pages privately under the teacher's secure folder in Supabase Storage
    const folderKey = selectedStudentId || "unassigned";
    let primaryImagePath: string | null = null;
    const pageUrls: string[] = [];

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const safeName = p.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `${user.id}/${examId}/${folderKey}/${Date.now()}-p${i + 1}-${safeName}`;
      const { error: uploadErr } = await supabase.storage
        .from("exam-files")
        .upload(storagePath, p.buffer, {
          contentType: p.mimeType,
          upsert: false,
        });
      if (!uploadErr) {
        if (!primaryImagePath) primaryImagePath = storagePath;
        const { data: signed } = await supabase.storage
          .from("exam-files")
          .createSignedUrl(storagePath, 3600);
        if (signed?.signedUrl) pageUrls.push(signed.signedUrl);
      }
    }

    const extracted = await scanAnswerSheetWithGemini(
      pages.map(({ buffer, mimeType }) => ({ buffer, mimeType })),
      questions,
      useFallback
    );

    // Load class list + saved marks to verify identity & detect overwrites
    const [{ data: studentsData }, { data: existingMarksData }, { data: confirmedSubs }] =
      await Promise.all([
        supabase.from("students").select("*").eq("exam_id", examId),
        supabase
          .from("marks")
          .select("student_id, mark_obtained")
          .eq("exam_id", examId),
        supabase
          .from("submissions")
          .select("student_id")
          .eq("exam_id", examId)
          .eq("status", "confirmed"),
      ]);

    const students = (studentsData ?? []) as Student[];
    const existingSavedStudentIds = new Set<string>();
    for (const m of existingMarksData ?? []) {
      if (m.mark_obtained !== null && m.mark_obtained !== undefined) {
        existingSavedStudentIds.add(m.student_id);
      }
    }
    for (const s of confirmedSubs ?? []) {
      if (s.student_id) existingSavedStudentIds.add(s.student_id);
    }

    const normReg = normalizeRegisterNumber(extracted.register_number);
    const normExtRoll = normalizeRoll(extracted.roll_no);
    const normExtName = normalizeName(extracted.student_name);

    const detectedByReg = normReg
      ? students.find(
          (s) => normalizeRegisterNumber(s.register_number) === normReg
        ) ?? null
      : null;
    const detectedByRoll = normExtRoll
      ? students.find((s) => normalizeRoll(s.roll_no) === normExtRoll) ?? null
      : null;
    const detectedStudent = detectedByReg ?? detectedByRoll;

    const selectedStudent = selectedStudentId
      ? students.find((s) => s.id === selectedStudentId) ?? null
      : null;

    // Strict identity verification (NEVER silently assign another student's marks!)
    let identityStatus: "match" | "mismatch" | "unverified" = "unverified";
    let identityMessage = "";
    let matchedStudentId = detectedStudent?.id ?? "";

    if (selectedStudent) {
      const regMatches =
        !normReg ||
        normalizeRegisterNumber(selectedStudent.register_number) === normReg;
      const rollMatches =
        !normExtRoll ||
        !selectedStudent.roll_no ||
        normalizeRoll(selectedStudent.roll_no) === normExtRoll;
      const nameMatches =
        !normExtName ||
        normalizeName(selectedStudent.name).includes(normExtName) ||
        normExtName.includes(normalizeName(selectedStudent.name));

      const hasAnyExtractedId = Boolean(normReg || normExtRoll || normExtName);

      if (detectedStudent && detectedStudent.id !== selectedStudent.id) {
        identityStatus = "mismatch";
        identityMessage = `IDENTITY MISMATCH: Document appears to belong to ${detectedStudent.name} (${detectedStudent.register_number}), NOT selected student ${selectedStudent.name} (${selectedStudent.register_number}). Verify carefully before saving!`;
        // Keep matchedStudentId empty or pointed to teacher confirmation rather than silently assigning
        matchedStudentId = "";
      } else if (!hasAnyExtractedId) {
        identityStatus = "unverified";
        identityMessage = `Could not read student Register No / Roll No / Name from this sheet. Please confirm it belongs to ${selectedStudent.name}.`;
        matchedStudentId = selectedStudent.id;
      } else if (regMatches && rollMatches && nameMatches) {
        identityStatus = "match";
        identityMessage = `Identity verified: matches ${selectedStudent.name} (${selectedStudent.register_number}).`;
        matchedStudentId = selectedStudent.id;
      } else {
        identityStatus = "mismatch";
        const diffs: string[] = [];
        if (!regMatches) diffs.push(`Reg No ("${extracted.register_number}" vs "${selectedStudent.register_number}")`);
        if (!rollMatches) diffs.push(`Roll No ("${extracted.roll_no}" vs "${selectedStudent.roll_no}")`);
        if (!nameMatches) diffs.push(`Name ("${extracted.student_name}" vs "${selectedStudent.name}")`);
        identityMessage = `WARNING: Extracted ${diffs.join(", ")} differs from selected student ${selectedStudent.name}. Confirm manually before saving.`;
        matchedStudentId = selectedStudent.id;
      }
    } else if (detectedStudent) {
      identityStatus = "match";
      identityMessage = `Matched to ${detectedStudent.name} (${detectedStudent.register_number}) from class list.`;
      matchedStudentId = detectedStudent.id;
    } else {
      identityStatus = "unverified";
      identityMessage =
        "Student could not be matched automatically. Please select the correct student manually.";
    }

    // Map question_number -> mark by question.id (normalize Q1 / 6(a) / 6a cleanly)
    const marksByQuestionId: Record<string, number | null> = {};
    const unclearQuestionIds: string[] = [];

    for (const q of questions) {
      const targetKey = normalizeQKey(q.question_number);
      const hit = extracted.marks.find(
        (m) => normalizeQKey(m.question_number) === targetKey
      );
      marksByQuestionId[q.id] = hit ? hit.mark : null;
      if (
        hit?.unclear ||
        extracted.unclear_fields.some(
          (f) => normalizeQKey(f.replace(/^q:/i, "")) === targetKey
        )
      ) {
        unclearQuestionIds.push(q.id);
      }
    }

    const warnings = buildAnswerSheetWarnings({
      questions,
      marksByQuestionId,
      grandTotalNumbers: extracted.grand_total_numbers,
      grandTotalWords: extracted.grand_total_words,
      registerNumber: normReg,
      matchedStudentId: matchedStudentId || null,
      extractedSubjectCode: extracted.subject_code,
      examSubjectCode: exam.subject_code,
      existingConfirmedStudentIds: existingSavedStudentIds,
    });

    return NextResponse.json({
      original_filename:
        pages.length > 1
          ? `${pages[0].filename} (+${pages.length - 1} more pages)`
          : pages[0].filename,
      page_count: pages.length,
      image_path: primaryImagePath,
      page_urls: pageUrls,
      extracted,
      matched_student_id: matchedStudentId,
      identity_status: identityStatus,
      identity_message: identityMessage,
      has_existing_marks: Boolean(
        matchedStudentId && existingSavedStudentIds.has(matchedStudentId)
      ),
      marks_by_question_id: marksByQuestionId,
      unclear_question_ids: unclearQuestionIds,
      warnings,
      model_used:
        useFallback && process.env.GEMINI_FALLBACK_MODEL?.trim()
          ? process.env.GEMINI_FALLBACK_MODEL.trim()
          : process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    });
  } catch (err) {
    if (err instanceof GeminiRateLimitError) {
      return NextResponse.json(
        { error: err.message, rateLimited: true },
        { status: 429 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not read answer sheet.",
      },
      { status: 500 }
    );
  }
}
