import type { ExamQuestion } from "@/types/database";

export interface ExtractedQuestionDraft {
  part: string;
  question_number: string;
  label: string;
  either_or_group: string | null;
  either_or_branch: string | null;
  parent_question: string | null;
  max_mark: number;
}

export interface ExtractedAnswerSheet {
  student_name: string;
  register_number: string;
  roll_no: string;
  year_branch_section: string;
  subject_code: string;
  subject_title: string;
  exam_date: string;
  marks: Array<{
    question_number: string;
    mark: number | null;
    unclear: boolean;
  }>;
  section_totals: Record<string, number | null>;
  grand_total_numbers: number | null;
  grand_total_words: string;
  unclear_fields: string[];
}

function getGeminiModel(useFallback: boolean): {
  apiKey: string;
  model: string;
} {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  const primary = (process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite").trim();
  const fallback = (process.env.GEMINI_FALLBACK_MODEL ?? "").trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured in .env.local. Please add it on the server."
    );
  }
  return {
    apiKey,
    model: useFallback && fallback ? fallback : primary,
  };
}

function stripJsonFences(raw: string): string {
  return raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export class GeminiRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiRateLimitError";
  }
}

async function callGeminiJsonMulti(
  pages: Array<{ buffer: Buffer; mimeType: string }>,
  prompt: string,
  useFallback = false
): Promise<unknown> {
  const { apiKey, model } = getGeminiModel(useFallback);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const page of pages) {
    parts.push({
      inlineData: {
        mimeType: page.mimeType,
        data: page.buffer.toString("base64"),
      },
    });
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
  });

  if (res.status === 429) {
    throw new GeminiRateLimitError(
      "Daily or per-minute Gemini API limit reached (429). Remaining sheets are kept safely in your queue — resume later!"
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Gemini request failed (${res.status}). ${errText.slice(0, 200)}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const text =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim() ?? "";

  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  return JSON.parse(stripJsonFences(text));
}

async function callGeminiJson(
  buffer: Buffer,
  mimeType: string,
  prompt: string,
  useFallback = false
): Promise<unknown> {
  return callGeminiJsonMulti([{ buffer, mimeType }], prompt, useFallback);
}

/**
 * Scans a CAT question paper image/PDF and builds the full dynamic question structure:
 * Parts A/B/C, either-or pairs (6a/6b), sub-parts (7a(i), 7a(ii)), and ANY mark split.
 */
export async function scanQuestionPaperWithGemini(
  buffer: Buffer,
  mimeType: string
): Promise<{
  subject_code: string;
  subject_name: string;
  suggested_max_marks: number;
  questions: ExtractedQuestionDraft[];
}> {
  const prompt = `You are a college exam question-paper structure parser for MarkScan.

Read the uploaded question paper (image or PDF) and extract:
1. subject_code (e.g. "24CSPC405", "CS3501") or "" if not printed
2. subject_name / subject title or "" if not printed
3. EVERY answerable mark-bearing question/sub-part in exact order.

RULES:
- NEVER hardcode question numbers or mark splits. Read the exact structure printed on the paper!
- Preserve Parts (e.g., "A", "B", "C", "D").
- Handle EITHER-OR questions:
  - Example: "6 (a) [8] OR 6 (b) [8]" -> two entries sharing either_or_group: "Q6", with either_or_branch: "a" and "b".
  - Example: "7 (a)(i) [6], 7 (a)(ii) [7] OR 7 (b) [13]" -> all three share either_or_group: "Q7", with either_or_branch: "a" for 7a(i)/7a(ii) and "b" for 7b.
- Handle sub-parts separately: "7a(i)" (max_mark: 6), "7a(ii)" (max_mark: 7). Set parent_question: "7a".
- For standalone questions (e.g., Part A Q1..Q10, 2 marks each), set either_or_group: null, either_or_branch: null.
- Calculate suggested_max_marks correctly (count each either-or group ONLY ONCE using the mark of one branch!).

Return ONLY valid JSON:
{
  "subject_code": "CS3501",
  "subject_name": "Compiler Design",
  "suggested_max_marks": 50,
  "questions": [
    {
      "part": "A",
      "question_number": "1",
      "label": "1",
      "either_or_group": null,
      "either_or_branch": null,
      "parent_question": null,
      "max_mark": 2
    },
    {
      "part": "B",
      "question_number": "6(a)",
      "label": "6(a)",
      "either_or_group": "Q6",
      "either_or_branch": "a",
      "parent_question": "6",
      "max_mark": 8
    }
  ]
}`;

  const parsed = (await callGeminiJson(buffer, mimeType, prompt, false)) as {
    subject_code?: unknown;
    subject_name?: unknown;
    suggested_max_marks?: unknown;
    questions?: Array<Record<string, unknown>>;
  };

  const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
  const questions: ExtractedQuestionDraft[] = rawQuestions
    .map((q) => {
      const part = String(q.part ?? "A").trim().toUpperCase().slice(0, 10) || "A";
      const question_number = String(q.question_number ?? "").trim();
      const label = String(q.label ?? question_number).trim();
      const max_mark = Number(q.max_mark);
      if (!question_number || !Number.isFinite(max_mark) || max_mark <= 0) {
        return null;
      }
      return {
        part,
        question_number,
        label: label || question_number,
        either_or_group:
          typeof q.either_or_group === "string" && q.either_or_group.trim()
            ? q.either_or_group.trim()
            : null,
        either_or_branch:
          typeof q.either_or_branch === "string" && q.either_or_branch.trim()
            ? q.either_or_branch.trim().toLowerCase()
            : null,
        parent_question:
          typeof q.parent_question === "string" && q.parent_question.trim()
            ? q.parent_question.trim()
            : null,
        max_mark,
      };
    })
    .filter((q): q is ExtractedQuestionDraft => q !== null);

  const suggested_max_marks =
    typeof parsed.suggested_max_marks === "number" &&
    Number.isFinite(parsed.suggested_max_marks) &&
    parsed.suggested_max_marks > 0
      ? parsed.suggested_max_marks
      : 50;

  return {
    subject_code:
      typeof parsed.subject_code === "string"
        ? parsed.subject_code.trim().toUpperCase()
        : "",
    subject_name:
      typeof parsed.subject_name === "string" ? parsed.subject_name.trim() : "",
    suggested_max_marks,
    questions,
  };
}

/**
 * Reads ONE student's answer sheet (single front page, multi-page PDF, or multiple photos of
 * that SAME student's answer sheet).
 * Purpose: Read marks ALREADY AWARDED by the teacher — never independently grade answers!
 * Unattempted either-or options stay null (EMPTY), NOT 0.
 * Never guesses unclear digits — flags them in unclear_fields.
 */
export async function scanAnswerSheetWithGemini(
  bufferOrPages: Buffer | Array<{ buffer: Buffer; mimeType: string }>,
  mimeTypeOrQuestions:
    | string
    | Pick<
        ExamQuestion,
        "question_number" | "label" | "part" | "either_or_group" | "max_mark"
      >[],
  questionsOrFallback:
    | Pick<
        ExamQuestion,
        "question_number" | "label" | "part" | "either_or_group" | "max_mark"
      >[]
    | boolean,
  useFallbackArg = false
): Promise<ExtractedAnswerSheet> {
  const pages = Array.isArray(bufferOrPages)
    ? bufferOrPages
    : [{ buffer: bufferOrPages, mimeType: mimeTypeOrQuestions as string }];
  const questions = (
    Array.isArray(bufferOrPages) ? mimeTypeOrQuestions : questionsOrFallback
  ) as Pick<
    ExamQuestion,
    "question_number" | "label" | "part" | "either_or_group" | "max_mark"
  >[];
  const useFallback = Array.isArray(bufferOrPages)
    ? Boolean(questionsOrFallback)
    : useFallbackArg;

  const questionGuide = questions.map((q) => ({
    question_number: q.question_number,
    label: q.label,
    part: q.part,
    either_or_group: q.either_or_group,
    max_mark: Number(q.max_mark),
  }));

  const prompt = `You are a careful handwritten exam answer-sheet reader for MarkScan.

All attached page(s) (${pages.length}) belong to ONE SINGLE student's answer sheet / marksheet.
Your job is ONLY to read the marks ALREADY AWARDED by the teacher — DO NOT grade, evaluate, or re-score answers yourself.

Extract:
1. student_name: Student name written on the sheet ("" if blank/unreadable).
2. register_number: 12-digit numeric string (preserve ALL leading zeros! Never guess unclear digits — if unclear, flag "register_number" in unclear_fields).
3. roll_no: Roll number written on the sheet ("" if blank).
4. year_branch_section: e.g. "III CSE A" ("" if blank).
5. subject_code: Subject code written on the sheet ("" if blank).
6. subject_title: Subject name/title written on the sheet ("" if blank).
7. exam_date: Date written on the sheet ("" if blank).
8. marks: Read the TEACHER-AWARDED mark written next to/in the marks grid for EACH question in this exam structure:
${JSON.stringify(questionGuide, null, 2)}
   - STRICTLY DO NOT confuse handwritten answer text, question numbers, page numbers, or printed maximum marks with awarded marks!
   - If a question or either-or option is blank / dashed / unattempted / NOT written, return mark: null (DO NOT return 0 for unattempted options!).
   - Only return 0 if the teacher explicitly wrote "0" as the awarded mark.
   - If a handwritten mark is smudged, overwritten, or unreadable, return mark: null (or best visible value only if confident), set unclear: true, and add "q:<question_number>" to unclear_fields. NEVER guess!
9. section_totals: Object mapping part name (e.g. "A", "B", "C") to the section subtotal written on the sheet, or null if not written.
10. grand_total_numbers: Handwritten grand total in numbers (number, or null if blank/unclear).
11. grand_total_words: Handwritten grand total in words (exact text, or "" if blank).
12. unclear_fields: Array of field keys that are smudged, ambiguous, overwritten, or hard to read (e.g. ["student_name", "register_number", "grand_total_numbers", "q:6(a)"]).

Return ONLY valid JSON:
{
  "student_name": "Student A",
  "register_number": "821125104001",
  "roll_no": "24CS01",
  "year_branch_section": "III CSE A",
  "subject_code": "24CSPC405",
  "subject_title": "Full Stack Technologies",
  "exam_date": "2026-12-22",
  "marks": [
    { "question_number": "1", "mark": 2, "unclear": false },
    { "question_number": "6(a)", "mark": 7, "unclear": false },
    { "question_number": "6(b)", "mark": null, "unclear": false }
  ],
  "section_totals": { "A": 16, "B": 7 },
  "grand_total_numbers": 23,
  "grand_total_words": "Twenty Three",
  "unclear_fields": []
}`;

  const parsed = (await callGeminiJsonMulti(
    pages,
    prompt,
    useFallback
  )) as Record<string, unknown>;

  const rawMarks = Array.isArray(parsed.marks) ? parsed.marks : [];
  const marks = rawMarks
    .filter((m): m is Record<string, unknown> => typeof m === "object" && m !== null)
    .map((m) => {
      const qNum = String(m.question_number ?? "").trim();
      const rawVal = m.mark;
      const mark =
        rawVal === null || rawVal === undefined || rawVal === ""
          ? null
          : Number.isFinite(Number(rawVal))
            ? Number(rawVal)
            : null;
      return {
        question_number: qNum,
        mark,
        unclear: Boolean(m.unclear),
      };
    })
    .filter((m) => m.question_number.length > 0);

  const sectionTotalsRaw =
    parsed.section_totals && typeof parsed.section_totals === "object"
      ? (parsed.section_totals as Record<string, unknown>)
      : {};
  const section_totals: Record<string, number | null> = {};
  for (const [k, v] of Object.entries(sectionTotalsRaw)) {
    section_totals[k.trim().toUpperCase()] =
      v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))
        ? Number(v)
        : null;
  }

  const gtnRaw = parsed.grand_total_numbers;
  const grand_total_numbers =
    gtnRaw === null || gtnRaw === undefined || gtnRaw === ""
      ? null
      : Number.isFinite(Number(gtnRaw))
        ? Number(gtnRaw)
        : null;

  return {
    student_name: String(parsed.student_name ?? "").trim(),
    register_number: String(parsed.register_number ?? "")
      .replace(/[\s-]/g, "")
      .trim(),
    roll_no: String(parsed.roll_no ?? "").trim(),
    year_branch_section: String(parsed.year_branch_section ?? "").trim(),
    subject_code: String(parsed.subject_code ?? "").trim().toUpperCase(),
    subject_title: String(parsed.subject_title ?? "").trim(),
    exam_date: String(parsed.exam_date ?? "").trim(),
    marks,
    section_totals,
    grand_total_numbers,
    grand_total_words: String(parsed.grand_total_words ?? "").trim(),
    unclear_fields: Array.isArray(parsed.unclear_fields)
      ? parsed.unclear_fields.map((f) => String(f)).filter(Boolean)
      : [],
  };
}
