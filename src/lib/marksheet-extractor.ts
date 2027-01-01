import { normalizeRegisterNumber } from "@/lib/validation";

export interface ExtractedMarkRow {
  rowNumber: number;
  register_number: string;
  roll_no: string;
  extracted_name: string;
  marks: number | null;
  is_absent: boolean;
  uncertain_reason: string | null;
}

export interface MarksheetParseResult {
  subject_code: string;
  subject_name: string;
  subject_uncertain: boolean;
  rows: ExtractedMarkRow[];
}

const ABSENT_TOKENS = new Set([
  "ab",
  "abs",
  "absent",
  "a",
  "aa",
  "not attended",
  "not present",
]);

function cleanText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).replace(/\s+/g, " ").trim();
}

function compact(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseMarksCell(raw: unknown): {
  marks: number | null;
  is_absent: boolean;
  uncertain_reason: string | null;
} {
  const str = cleanText(raw);
  if (!str) {
    return {
      marks: null,
      is_absent: false,
      uncertain_reason: "Mark is blank or unreadable.",
    };
  }
  if (ABSENT_TOKENS.has(str.toLowerCase())) {
    return { marks: null, is_absent: true, uncertain_reason: null };
  }
  // Handle "38/50" style strings cleanly
  const fractionMatch = str.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fractionMatch) {
    const val = Number(fractionMatch[1]);
    return Number.isFinite(val)
      ? { marks: val, is_absent: false, uncertain_reason: null }
      : { marks: null, is_absent: false, uncertain_reason: `Unclear mark: "${str}"` };
  }
  const num = Number(str.replace(/,/g, ""));
  if (Number.isFinite(num) && /^-?\d+(?:\.\d+)?$/.test(str.replace(/,/g, ""))) {
    return { marks: num, is_absent: false, uncertain_reason: null };
  }
  return {
    marks: null,
    is_absent: false,
    uncertain_reason: `Unclear mark value "${str}" — please verify.`,
  };
}

/**
 * Extracts subject code/name hints from top banner rows above a spreadsheet marks table.
 */
function extractSubjectFromBanner(bannerRows: string[][]): {
  subject_code: string;
  subject_name: string;
} {
  let subject_code = "";
  let subject_name = "";

  for (const row of bannerRows) {
    const line = row.map(cleanText).filter(Boolean).join(" ");
    if (!line) continue;

    if (!subject_code) {
      const codeMatch = line.match(
        /subject\s*code\s*[:\-]?\s*([A-Z0-9]{4,15})/i
      );
      if (codeMatch) subject_code = codeMatch[1].toUpperCase();
    }
    if (!subject_name) {
      const nameMatch = line.match(
        /subject\s*(?:name|title)\s*[:\-]\s*([^|;,]+)/i
      );
      if (nameMatch) subject_name = nameMatch[1].trim();
    }
    if (!subject_code) {
      const looseCode = line.match(/\b([0-9]{2}[A-Z]{2,5}[0-9]{2,4}|[A-Z]{2,4}[0-9]{4})\b/);
      if (looseCode) subject_code = looseCode[1].toUpperCase();
    }
  }

  return { subject_code, subject_name };
}

export function extractMarksheetFromRows(
  allRows: string[][]
): MarksheetParseResult {
  const maxScan = Math.min(allRows.length, 25);
  let headerIdx = -1;
  let regIdx = -1;
  let rollIdx = -1;
  let nameIdx = -1;
  let marksIdx = -1;

  for (let i = 0; i < maxScan; i++) {
    const row = allRows[i];
    let r = -1;
    let ro = -1;
    let n = -1;
    let m = -1;

    row.forEach((cell, idx) => {
      const c = compact(cell);
      if (!c) return;

      if (
        r === -1 &&
        !c.includes("roll") &&
        (c.includes("registerno") ||
          c.includes("registernumber") ||
          c === "regno" ||
          c === "regnum" ||
          c === "regid" ||
          c.includes("universityreg"))
      ) {
        r = idx;
      } else if (
        ro === -1 &&
        !c.includes("reg") &&
        (c.includes("rollno") ||
          c.includes("rollnumber") ||
          c === "roll" ||
          c === "rno")
      ) {
        ro = idx;
      } else if (
        n === -1 &&
        !c.includes("subject") &&
        !c.includes("course") &&
        !c.includes("college") &&
        !c.includes("faculty") &&
        (c === "name" ||
          c.includes("studentname") ||
          c.includes("nameofstudent") ||
          c.includes("fullname"))
      ) {
        n = idx;
      } else if (
        m === -1 &&
        (c === "marks" ||
          c === "mark" ||
          c === "total" ||
          c === "grandtotal" ||
          c === "totalmarks" ||
          c === "marksobtained" ||
          c === "score" ||
          c.includes("internalmark") ||
          c.includes("catmark") ||
          c.includes("obtained"))
      ) {
        m = idx;
      }
    });

    if ((r >= 0 || ro >= 0) && m >= 0) {
      headerIdx = i;
      regIdx = r;
      rollIdx = ro;
      nameIdx = n;
      marksIdx = m;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error(
      "Could not locate Register/Roll Number and Marks columns in the uploaded sheet."
    );
  }

  const banner = extractSubjectFromBanner(allRows.slice(0, headerIdx));
  const rows: ExtractedMarkRow[] = [];

  for (let i = headerIdx + 1; i < allRows.length; i++) {
    const r = allRows[i];
    const register_number =
      regIdx >= 0 ? normalizeRegisterNumber(r[regIdx] ?? "") : "";
    const roll_no = rollIdx >= 0 ? cleanText(r[rollIdx] ?? "") : "";
    const extracted_name = nameIdx >= 0 ? cleanText(r[nameIdx] ?? "") : "";
    const rawMark = marksIdx >= 0 ? r[marksIdx] : "";

    if (!register_number && !roll_no && !extracted_name) continue;
    const lowerName = extracted_name.toLowerCase();
    if (
      !register_number &&
      !roll_no &&
      (lowerName.startsWith("total") ||
        lowerName.startsWith("average") ||
        lowerName.includes("signature"))
    ) {
      continue;
    }

    const parsedMark = parseMarksCell(rawMark);
    rows.push({
      rowNumber: i + 1,
      register_number,
      roll_no,
      extracted_name,
      marks: parsedMark.marks,
      is_absent: parsedMark.is_absent,
      uncertain_reason: parsedMark.uncertain_reason,
    });
  }

  return {
    subject_code: banner.subject_code,
    subject_name: banner.subject_name,
    subject_uncertain: !banner.subject_code || !banner.subject_name,
    rows,
  };
}

/**
 * Extracts Subject Code, Subject Name, and student marks from a scanned PDF or image
 * consolidated marksheet using Gemini on the server.
 */
export async function extractMarksheetWithGemini(
  buffer: Buffer,
  mimeType: string
): Promise<MarksheetParseResult> {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  const model = (process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite").trim();

  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured in .env.local. Please add it to scan PDF or image marksheets."
    );
  }

  const prompt = `You are a high-precision examination marksheet extractor for a college app called MarkScan.

Examine the uploaded consolidated examination marksheet or scanned marks document.
Extract:
1. subject_code — exact subject/course code (e.g. "24CSPC405", "CS3501"). Return "" if missing or unclear.
2. subject_name — exact subject/course title. Return "" if missing or unclear.
3. subject_uncertain — true if subject_code or subject_name is blurry, missing, or uncertain.
4. students — EVERY student row in original top-to-bottom order:
   - register_number: exact 12-digit string preserving leading zeros ("" if not shown)
   - roll_no: alphanumeric roll number preserving leading zeros ("" if not shown)
   - extracted_name: student name if shown ("" if not shown)
   - marks: numeric total mark awarded (number, e.g., 42 or 37.5), or null if absent/unclear
   - is_absent: true if marked AB / Absent / A / AA
   - uncertain_reason: short reason string if any digit/mark/register number is blurry, ambiguous, or missing; otherwise null

CRITICAL RULES:
- Never guess or invent unclear digits or marks.
- Keep register_number and roll_no strictly as strings.
- Extract ALL student rows, not just the first row.
- Do NOT swap register_number and roll_no.

Return ONLY valid JSON:
{
  "subject_code": "24CSPC405",
  "subject_name": "Full Stack Technologies",
  "subject_uncertain": false,
  "students": [
    {
      "register_number": "821125104001",
      "roll_no": "24CS01",
      "extracted_name": "Student A",
      "marks": 42,
      "is_absent": false,
      "uncertain_reason": null
    }
  ]
}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: buffer.toString("base64"),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
  });

  if (response.status === 429) {
    throw new Error(
      "Gemini daily/minute rate limit reached. Please wait a moment and try again."
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(
      `Gemini marksheet OCR failed (${response.status}). ${errText.slice(0, 200)}`
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const rawText =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim() ?? "";

  if (!rawText) {
    throw new Error("Gemini returned an empty response for this marksheet.");
  }

  const jsonText = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: {
    subject_code?: unknown;
    subject_name?: unknown;
    subject_uncertain?: unknown;
    students?: Array<{
      register_number?: unknown;
      roll_no?: unknown;
      extracted_name?: unknown;
      marks?: unknown;
      is_absent?: unknown;
      uncertain_reason?: unknown;
    }>;
  };

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(
      "Could not parse structured marks data from Gemini OCR response."
    );
  }

  const list = Array.isArray(parsed.students) ? parsed.students : [];
  const rows: ExtractedMarkRow[] = list.map((s, idx) => {
    const isAbsent = Boolean(s.is_absent);
    let marks: number | null = null;
    let uncertainReason =
      typeof s.uncertain_reason === "string" && s.uncertain_reason.trim()
        ? s.uncertain_reason.trim()
        : null;

    if (!isAbsent) {
      if (typeof s.marks === "number" && Number.isFinite(s.marks)) {
        marks = s.marks;
      } else if (typeof s.marks === "string" && s.marks.trim() !== "") {
        const res = parseMarksCell(s.marks);
        marks = res.marks;
        if (!uncertainReason && res.uncertain_reason) {
          uncertainReason = res.uncertain_reason;
        }
      } else if (!uncertainReason) {
        uncertainReason = "Marks value is missing or unclear.";
      }
    }

    return {
      rowNumber: idx + 1,
      register_number: normalizeRegisterNumber(s.register_number),
      roll_no: cleanText(s.roll_no),
      extracted_name: cleanText(s.extracted_name),
      marks,
      is_absent: isAbsent,
      uncertain_reason: uncertainReason,
    };
  });

  const subject_code = cleanText(parsed.subject_code).toUpperCase();
  const subject_name = cleanText(parsed.subject_name);

  return {
    subject_code,
    subject_name,
    subject_uncertain:
      Boolean(parsed.subject_uncertain) || !subject_code || !subject_name,
    rows,
  };
}
