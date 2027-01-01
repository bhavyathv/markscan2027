import { isValidRegisterNumber, normalizeRegisterNumber } from "@/lib/validation";

export type StudentFieldKey = "register_number" | "roll_no" | "name";

export interface ColumnMapping {
  registerIndex: number; // -1 if none detected
  rollIndex: number; // -1 if missing / not present
  nameIndex: number; // -1 if none detected
}

export interface ClassListAnalysis {
  filename: string;
  source: "xlsx" | "csv" | "gemini_ocr";
  headers: string[];
  rawRows: string[][];
  suggestedMapping: ColumnMapping;
  representativeRowIndex: number;
  ignoredHeaders: string[];
}

export interface MappedStudentRow {
  rowKey: string;
  sourceRowIndex: number;
  serial_no: number;
  register_number: string;
  roll_no: string;
  name: string;
  /** True when safe to import in bulk (missing optional roll_no is still importable!) */
  importable: boolean;
  /** Errors prevent importing this specific row; warnings are informational */
  errors: string[];
  warnings: string[];
}

const MISSING_ROLL_TOKENS = new Set([
  "",
  "-",
  "--",
  "—",
  "–",
  "n/a",
  "na",
  "nil",
  "none",
  "null",
  "blank",
  "empty",
]);

const NON_STUDENT_NAME_TOKENS = new Set([
  "total",
  "grand total",
  "average",
  "avg",
  "pass",
  "fail",
  "absent",
  "ab",
  "present",
  "p",
  "a",
  "hod",
  "principal",
  "signature",
  "faculty",
  "staff",
  "o",
  "a+",
  "b+",
  "b",
  "c",
  "u",
  "ra",
]);

const FOOTER_PREFIXES = [
  "subject teacher",
  "class advisor",
  "signature of",
  "prepared by",
  "verified by",
  "total students",
  "no of students",
  "number of students",
  "pass percentage",
  "class average",
  "grand total",
];

function cleanText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).replace(/\s+/g, " ").trim();
}

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactHeader(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isAttendanceFraction(val: string): boolean {
  return /^\d{1,3}\s*\/\s*\d{1,3}$/.test(val.trim());
}

function isPureMarkOrSmallNumber(val: string): boolean {
  const s = val.trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return false;
  return s.length <= 6;
}

function isExactOrNearRegisterNumber(val: string): "exact" | "near" | "no" {
  const digits = normalizeRegisterNumber(val);
  if (/^[0-9]{12}$/.test(digits)) return "exact";
  if (/^[0-9]{10,14}$/.test(digits)) return "near";
  return "no";
}

function isRollNumberPattern(val: string): boolean {
  const s = cleanText(val);
  if (!s || MISSING_ROLL_TOKENS.has(s.toLowerCase())) return false;
  if (isAttendanceFraction(s)) return false;
  if (isExactOrNearRegisterNumber(s) === "exact") return false;
  const compact = s.replace(/[\s-]/g, "");
  // Typically alphanumeric code around 4-12 chars (commonly ~7 chars like 24CS001, 24CS01, 23EC102)
  return /^[A-Za-z0-9]{3,12}$/.test(compact) && /[A-Za-z]/.test(compact) && /\d/.test(compact);
}

function isLikelyPersonName(val: string): boolean {
  const s = cleanText(val);
  if (!s || s.length < 2) return false;
  if (NON_STUDENT_NAME_TOKENS.has(s.toLowerCase())) return false;
  if (isAttendanceFraction(s)) return false;
  if (isPureMarkOrSmallNumber(s)) return false;
  if (isExactOrNearRegisterNumber(s) !== "no") return false;
  if (isRollNumberPattern(s)) return false;
  // Must start with a letter and be mostly letters/spaces/initials/punctuation
  if (!/^[A-Za-z][A-Za-z.\s,'-]*$/.test(s)) return false;
  // Reject 1-2 char grade codes like "AB", "RA"
  if (/^[A-Za-z]{1,2}\+?$/.test(s)) return false;
  return true;
}

function isBlankOrFooterRow(row: string[]): boolean {
  const nonEmpty = row.map(cleanText).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  const joined = nonEmpty.join(" ").toLowerCase();
  if (nonEmpty.length <= 2 && FOOTER_PREFIXES.some((p) => joined.startsWith(p))) {
    return true;
  }
  return false;
}

function scoreHeaderRowCandidate(row: string[]): number {
  let score = 0;
  let hasReg = false;
  let hasName = false;

  for (const cell of row) {
    const c = compactHeader(cell);
    const w = normalizeHeader(cell);
    if (!c) continue;

    if (
      c === "sno" ||
      c === "slno" ||
      c === "srno" ||
      c === "serialno" ||
      c === "serialnumber" ||
      w === "s no" ||
      w === "sl no"
    ) {
      score += 2;
    } else if (
      !c.includes("roll") &&
      (c.includes("register") ||
        c === "regno" ||
        c === "regnum" ||
        c === "regnumber" ||
        c === "regid" ||
        w.includes("reg no"))
    ) {
      score += 5;
      hasReg = true;
    } else if (
      !c.includes("reg") &&
      (c.includes("roll") || c === "rno")
    ) {
      score += 4;
    } else if (
      !c.includes("subject") &&
      !c.includes("course") &&
      !c.includes("college") &&
      !c.includes("faculty") &&
      !c.includes("dept") &&
      !c.includes("department") &&
      (c === "name" ||
        c.includes("studentname") ||
        c.includes("nameofstudent") ||
        c.includes("fullname") ||
        c.includes("candidatename"))
    ) {
      score += 5;
      hasName = true;
    } else if (
      c.includes("mark") ||
      c.includes("total") ||
      c.includes("grade") ||
      c.includes("attendance") ||
      c.includes("result")
    ) {
      score += 1; // Common companion header in exam sheets
    }
  }

  // Penalize rows that look like actual data rows (contain 12-digit reg numbers)
  const has12Digit = row.some((cell) => isExactOrNearRegisterNumber(cell) === "exact");
  if (has12Digit) return -10;

  return hasReg || hasName ? score : score >= 4 ? score : -1;
}

/**
 * Classifies Register Number, Roll Number, and Student Name columns using
 * BOTH header keywords AND sample row data patterns — NEVER position alone!
 */
export function classifyColumnsByHeaderAndData(
  headers: string[],
  rawRows: string[][]
): ColumnMapping {
  const maxCols = Math.max(
    headers.length,
    ...rawRows.slice(0, 30).map((r) => r.length),
    0
  );
  const sampleRows = rawRows.slice(0, 25);

  const scores = Array.from({ length: maxCols }, (_, colIdx) => {
    const header = headers[colIdx] ?? "";
    const c = compactHeader(header);
    const w = normalizeHeader(header);
    const values = sampleRows
      .map((r) => cleanText(r[colIdx]))
      .filter((v) => v.length > 0 && !MISSING_ROLL_TOKENS.has(v.toLowerCase()));

    const total = values.length;
    const ratio = (fn: (v: string) => boolean) =>
      total > 0 ? values.filter(fn).length / total : 0;

    const exactRegRatio = ratio((v) => isExactOrNearRegisterNumber(v) === "exact");
    const nearRegRatio = ratio((v) => isExactOrNearRegisterNumber(v) === "near");
    const rollRatio = ratio(isRollNumberPattern);
    const nameRatio = ratio(isLikelyPersonName);
    const smallNumRatio = ratio(isPureMarkOrSmallNumber);
    const attendanceRatio = ratio(isAttendanceFraction);
    const gradeRatio = ratio((v) => NON_STUDENT_NAME_TOKENS.has(v.toLowerCase()));

    const isSerialHeader =
      c === "sno" ||
      c === "slno" ||
      c === "srno" ||
      c === "serialno" ||
      c === "serialnumber" ||
      c === "sl" ||
      c === "no" ||
      w === "s no" ||
      w === "sl no";

    const isIgnoredHeader =
      isSerialHeader ||
      c.includes("subject") ||
      c.includes("course") ||
      c.includes("mark") ||
      c.includes("total") ||
      c.includes("grade") ||
      c.includes("attendance") ||
      c.includes("result") ||
      c.includes("pass") ||
      c.includes("fail") ||
      c.includes("remark") ||
      c.includes("status") ||
      c.includes("college") ||
      c.includes("department") ||
      c.includes("dept") ||
      c.includes("faculty") ||
      c.includes("teacher") ||
      c.includes("semester") ||
      c.includes("percent") ||
      c.includes("gpa") ||
      c.includes("cgpa") ||
      c.includes("code");

    // --- 1. Register Number score ---
    let regScore = 0;
    if (
      !c.includes("roll") &&
      (c.includes("registernumber") ||
        c.includes("registerno") ||
        c === "regno" ||
        c === "regnum" ||
        c === "regnumber" ||
        c === "regid" ||
        c.includes("universityreg") ||
        c.includes("univreg") ||
        c.includes("enrollment") ||
        w.includes("reg no"))
    ) {
      regScore += 40;
    } else if (isIgnoredHeader) {
      regScore -= 50;
    }
    if (c.includes("roll") || c.includes("name")) regScore -= 50;
    regScore += exactRegRatio * 80 + nearRegRatio * 40;
    regScore -= nameRatio * 60 + smallNumRatio * 50 + attendanceRatio * 60;

    // --- 2. Roll Number score ---
    let rollScore = 0;
    if (
      !c.includes("reg") &&
      (c.includes("rollnumber") ||
        c.includes("rollno") ||
        c === "rollnum" ||
        c === "roll" ||
        c === "rno" ||
        c === "classrollno")
    ) {
      rollScore += 45;
    } else if (isIgnoredHeader) {
      rollScore -= 50;
    }
    if (c.includes("register") || c.includes("name")) rollScore -= 50;
    rollScore += rollRatio * 75;
    rollScore -= exactRegRatio * 70 + nameRatio * 70 + attendanceRatio * 60 + smallNumRatio * 45 + gradeRatio * 40;

    // --- 3. Student Name score ---
    let nameScore = 0;
    if (
      !isIgnoredHeader &&
      (c === "studentname" ||
        c === "studentsname" ||
        c === "nameofstudent" ||
        c === "nameofthestudent" ||
        c === "candidatename" ||
        c === "fullname" ||
        c === "name")
    ) {
      nameScore += 45;
    } else if (isIgnoredHeader) {
      nameScore -= 65;
    }
    if (c.includes("register") || c.includes("roll")) nameScore -= 55;
    nameScore += nameRatio * 85;
    nameScore -= exactRegRatio * 80 + rollRatio * 50 + smallNumRatio * 80 + attendanceRatio * 80 + gradeRatio * 70;

    return { colIdx, regScore, rollScore, nameScore };
  });

  // Assign columns uniquely by strongest score above threshold
  const used = new Set<number>();

  const bestReg = [...scores].sort((a, b) => b.regScore - a.regScore)[0];
  const registerIndex = bestReg && bestReg.regScore >= 20 ? bestReg.colIdx : -1;
  if (registerIndex >= 0) used.add(registerIndex);

  const bestName = [...scores]
    .filter((s) => !used.has(s.colIdx))
    .sort((a, b) => b.nameScore - a.nameScore)[0];
  const nameIndex = bestName && bestName.nameScore >= 20 ? bestName.colIdx : -1;
  if (nameIndex >= 0) used.add(nameIndex);

  const bestRoll = [...scores]
    .filter((s) => !used.has(s.colIdx))
    .sort((a, b) => b.rollScore - a.rollScore)[0];
  // Strictly leave rollIndex as -1 when no real Roll Number column exists!
  const rollIndex = bestRoll && bestRoll.rollScore >= 25 ? bestRoll.colIdx : -1;

  return { registerIndex, rollIndex, nameIndex };
}

/**
 * Picks the best single representative student row for one-time column verification.
 * Prefers a row that has Register No + Roll No + Name all populated.
 */
export function pickRepresentativeRowIndex(
  rawRows: string[][],
  mapping: ColumnMapping
): number {
  if (rawRows.length === 0) return 0;

  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < Math.min(rawRows.length, 30); i++) {
    const r = rawRows[i];
    let score = 0;
    const reg = mapping.registerIndex >= 0 ? cleanText(r[mapping.registerIndex]) : "";
    const roll = mapping.rollIndex >= 0 ? cleanText(r[mapping.rollIndex]) : "";
    const name = mapping.nameIndex >= 0 ? cleanText(r[mapping.nameIndex]) : "";

    if (isExactOrNearRegisterNumber(reg) === "exact") score += 4;
    else if (reg) score += 1;

    if (roll && !MISSING_ROLL_TOKENS.has(roll.toLowerCase())) score += 3;
    if (isLikelyPersonName(name)) score += 4;
    else if (name) score += 1;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
    if (score >= 11) break;
  }

  return bestIdx;
}

/**
 * Builds the raw table analysis from parsed spreadsheet rows (Excel/CSV).
 * Finds the actual header row even when title/college/subject banners sit above it.
 */
export function analyzeSpreadsheetGrid(
  filename: string,
  source: "xlsx" | "csv",
  allRows: string[][]
): ClassListAnalysis {
  const maxCols = Math.max(...allRows.map((r) => r.length), 0);
  const normalizedGrid = allRows.map((r) =>
    Array.from({ length: maxCols }, (_, i) => cleanText(r[i] ?? ""))
  );

  // Find header row in first 25 rows
  let headerRowIdx = -1;
  let bestScore = -1;
  for (let i = 0; i < Math.min(normalizedGrid.length, 25); i++) {
    const s = scoreHeaderRowCandidate(normalizedGrid[i]);
    if (s > bestScore) {
      bestScore = s;
      headerRowIdx = i;
    }
  }

  let hasDetectedHeader = headerRowIdx >= 0 && bestScore >= 4;
  // If no standard header keywords matched, check if row 0 is generic text headers (no 12-digit reg no while row 1+ has one)
  if (!hasDetectedHeader && normalizedGrid.length >= 2) {
    const row0HasReg = normalizedGrid[0].some(
      (c) => isExactOrNearRegisterNumber(c) === "exact"
    );
    const laterHasReg = normalizedGrid
      .slice(1, 10)
      .some((r) => r.some((c) => isExactOrNearRegisterNumber(c) === "exact"));
    if (!row0HasReg && laterHasReg) {
      headerRowIdx = 0;
      hasDetectedHeader = true;
    }
  }

  const headers = hasDetectedHeader
    ? normalizedGrid[headerRowIdx].map((h, i) => h || `Column ${i + 1}`)
    : Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`);

  const dataStartIdx = hasDetectedHeader ? headerRowIdx + 1 : 0;
  const rawRows = normalizedGrid
    .slice(dataStartIdx)
    .filter((row) => !isBlankOrFooterRow(row));

  if (rawRows.length === 0) {
    throw new Error("No student data rows were found below the header row.");
  }

  const suggestedMapping = classifyColumnsByHeaderAndData(headers, rawRows);
  const representativeRowIndex = pickRepresentativeRowIndex(
    rawRows,
    suggestedMapping
  );

  const matched = new Set(
    [
      suggestedMapping.registerIndex,
      suggestedMapping.rollIndex,
      suggestedMapping.nameIndex,
    ].filter((i) => i >= 0)
  );
  const ignoredHeaders = headers.filter(
    (h, idx) => h.trim().length > 0 && !matched.has(idx)
  );

  return {
    filename,
    source,
    headers,
    rawRows,
    suggestedMapping,
    representativeRowIndex,
    ignoredHeaders,
  };
}

/**
 * Applies the TEACHER-CONFIRMED column mapping to ALL rows in the entire document.
 * - Generates sequential S.No automatically: 1, 2, 3, 4, 5...
 * - Preserves original student order.
 * - NEVER moves values between columns automatically!
 * - Flags suspicious rows without requiring individual confirmation for normal students.
 */
export function applyColumnMapping(
  rawRows: string[][],
  mapping: ColumnMapping,
  existingRegSet: Set<string>
): MappedStudentRow[] {
  const seenInFile = new Set<string>();
  const rows: MappedStudentRow[] = [];

  rawRows.forEach((r, idx) => {
    const rawReg =
      mapping.registerIndex >= 0 ? cleanText(r[mapping.registerIndex]) : "";
    const rawRoll =
      mapping.rollIndex >= 0 ? cleanText(r[mapping.rollIndex]) : "";
    const name = mapping.nameIndex >= 0 ? cleanText(r[mapping.nameIndex]) : "";

    const regNormalized = normalizeRegisterNumber(rawReg);
    const rollNormalized = MISSING_ROLL_TOKENS.has(rawRoll.toLowerCase())
      ? ""
      : rawRoll;

    const errors: string[] = [];
    const warnings: string[] = [];

    // Register Number checks
    if (!regNormalized) {
      errors.push("Missing Register Number");
    } else if (isLikelyPersonName(rawReg)) {
      errors.push("Register Number looks like a student name — check mapping");
    } else if (!isValidRegisterNumber(regNormalized)) {
      errors.push(
        `Register Number must be 12 digits (found "${rawReg}")`
      );
    } else if (seenInFile.has(regNormalized)) {
      errors.push("Duplicate Register Number in this file");
    } else if (existingRegSet.has(regNormalized)) {
      errors.push("Already exists in saved class list");
    }

    // Student Name checks
    if (!name) {
      errors.push("Empty Student Name");
    } else if (isAttendanceFraction(name)) {
      errors.push("Student Name looks like attendance (e.g. 27/27) — check mapping");
    } else if (isPureMarkOrSmallNumber(name)) {
      errors.push("Student Name looks like marks/number — check mapping");
    } else if (NON_STUDENT_NAME_TOKENS.has(name.toLowerCase())) {
      errors.push("Student Name looks like grade/status — check mapping");
    } else if (isExactOrNearRegisterNumber(name) !== "no") {
      errors.push("Student Name looks like a Register Number — check mapping");
    }

    // Roll Number checks (missing is allowed & shown as -)
    if (!rollNormalized) {
      warnings.push("Missing Roll No (kept empty as -)");
    } else if (
      regNormalized &&
      normalizeRegisterNumber(rollNormalized) === regNormalized
    ) {
      warnings.push("Roll No matches Register No — check mapping");
    } else if (isLikelyPersonName(rollNormalized)) {
      warnings.push("Roll No looks like a student name — check mapping");
    } else if (isAttendanceFraction(rollNormalized)) {
      warnings.push("Roll No looks like attendance — check mapping");
    }

    if (regNormalized) seenInFile.add(regNormalized);

    rows.push({
      rowKey: `mapped-${idx}`,
      sourceRowIndex: idx,
      serial_no: idx + 1, // Strictly sequential: 1, 2, 3, 4, 5...
      register_number: regNormalized || rawReg,
      roll_no: rollNormalized,
      name,
      importable: errors.length === 0,
      errors,
      warnings,
    });
  });

  return rows;
}

/**
 * Extracts the raw table (headers + ALL student rows) from a PDF or image
 * using Gemini on the server, then runs our header+pattern classifier.
 * Because we keep the raw grid, changing a column mapping re-maps ALL rows immediately!
 */
export async function analyzeDocumentWithGemini(
  filename: string,
  buffer: Buffer,
  mimeType: string
): Promise<ClassListAnalysis> {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  const model = (process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite").trim();

  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured in .env.local. Please add it to scan PDF or image class lists."
    );
  }

  const prompt = `You are a high-precision document table reader for a college exam application called MarkScan.

Read the uploaded class list / examination sheet table and return the COMPLETE raw table in its EXACT original top-to-bottom row order and left-to-right column order.
Ignore title banners above the table (college name, department, semester, subject title, exam date) and ignore summary/signature rows below the table.

Keep EVERY cell strictly as a string (preserve ALL leading zeros in register numbers and roll numbers!).
If a cell is blank or "-", return "".
Do NOT move values between columns.
Do NOT invent missing roll numbers or unclear digits.
Extract EVERY student row in the document (not just the first row).

Also suggest which column indices (0-based) correspond to:
- register_index: Register Number column (generally 12-digit numbers, -1 if not present)
- roll_index: Roll Number column (generally ~7-character alphanumeric code, -1 if NOT present — do NOT point to Name, Register Number, or Marks!)
- name_index: Student Name column (actual student names — NEVER marks, attendance ratios like 27/27, grades, or subject names! -1 if not present)

Return ONLY valid JSON matching this exact structure:
{
  "headers": ["S.No", "Register No", "Roll No", "Student Name", "Marks"],
  "rows": [
    ["1", "821125104001", "24CS01", "Student A", "42"]
  ],
  "suggested_mapping": {
    "register_index": 1,
    "roll_index": 2,
    "name_index": 3
  }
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
      `Gemini OCR request failed (${response.status}). ${errText.slice(0, 200)}`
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
    throw new Error("Gemini returned an empty response for this document.");
  }

  const jsonText = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: {
    headers?: unknown;
    rows?: unknown;
    suggested_mapping?: {
      register_index?: unknown;
      roll_index?: unknown;
      name_index?: unknown;
    };
  };

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(
      "Could not parse structured table data from Gemini OCR response."
    );
  }

  const rawHeaderArr = Array.isArray(parsed.headers)
    ? parsed.headers.map((h, i) => cleanText(h) || `Column ${i + 1}`)
    : [];

  const rawRowsInput = Array.isArray(parsed.rows) ? parsed.rows : [];
  const maxCols = Math.max(
    rawHeaderArr.length,
    ...rawRowsInput.map((r) => (Array.isArray(r) ? r.length : 0)),
    0
  );

  const headers = Array.from(
    { length: maxCols },
    (_, i) => rawHeaderArr[i] || `Column ${i + 1}`
  );
  const rawRows = rawRowsInput
    .filter(Array.isArray)
    .map((r) => Array.from({ length: maxCols }, (_, i) => cleanText(r[i] ?? "")))
    .filter((r) => !isBlankOrFooterRow(r));

  if (rawRows.length === 0) {
    throw new Error("No student rows could be extracted from this document.");
  }

  // Always verify/refine Gemini's suggestion with our deterministic pattern classifier
  const patternMapping = classifyColumnsByHeaderAndData(headers, rawRows);

  const suggestedMapping: ColumnMapping = {
    registerIndex:
      patternMapping.registerIndex >= 0
        ? patternMapping.registerIndex
        : typeof parsed.suggested_mapping?.register_index === "number" &&
            parsed.suggested_mapping.register_index >= 0 &&
            parsed.suggested_mapping.register_index < maxCols
          ? parsed.suggested_mapping.register_index
          : -1,
    rollIndex: patternMapping.rollIndex,
    nameIndex:
      patternMapping.nameIndex >= 0
        ? patternMapping.nameIndex
        : typeof parsed.suggested_mapping?.name_index === "number" &&
            parsed.suggested_mapping.name_index >= 0 &&
            parsed.suggested_mapping.name_index < maxCols
          ? parsed.suggested_mapping.name_index
          : -1,
  };

  // Prevent column collisions if AI fallback was used
  if (
    suggestedMapping.rollIndex >= 0 &&
    (suggestedMapping.rollIndex === suggestedMapping.registerIndex ||
      suggestedMapping.rollIndex === suggestedMapping.nameIndex)
  ) {
    suggestedMapping.rollIndex = -1;
  }

  const representativeRowIndex = pickRepresentativeRowIndex(
    rawRows,
    suggestedMapping
  );

  const matched = new Set(
    [
      suggestedMapping.registerIndex,
      suggestedMapping.rollIndex,
      suggestedMapping.nameIndex,
    ].filter((i) => i >= 0)
  );
  const ignoredHeaders = headers.filter(
    (h, idx) => h.trim().length > 0 && !matched.has(idx)
  );

  return {
    filename,
    source: "gemini_ocr",
    headers,
    rawRows,
    suggestedMapping,
    representativeRowIndex,
    ignoredHeaders,
  };
}
