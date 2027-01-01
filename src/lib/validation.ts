import { z } from "zod";

export const REGISTER_NUMBER_REGEX = /^[0-9]{12}$/;

/**
 * Normalizes a cell value from Excel/CSV to a string without losing leading zeros.
 * Handles Excel numeric cells (if unformatted), scientific notation, and whitespace.
 */
export function normalizeRegisterNumber(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return "";
    // Convert exact integer without scientific notation
    return Math.trunc(raw).toString();
  }
  const str = String(raw).trim();
  // Strip single leading quote sometimes used in Excel to force text
  const cleaned = str.startsWith("'") ? str.slice(1).trim() : str;
  // Remove spaces or hyphens if user typed "0123 4567 8901"
  return cleaned.replace(/[\s-]/g, "");
}

export function isValidRegisterNumber(value: string): boolean {
  return REGISTER_NUMBER_REGEX.test(value);
}

export const examSchema = z
  .object({
    cat_type: z
      .string()
      .trim()
      .min(1, "Examination name is required")
      .max(60, "Examination name is too long"),
    year: z.string().trim().min(1, "Year is required").max(20),
    department: z.string().trim().min(1, "Department is required").max(40),
    section: z.string().trim().min(1, "Section is required").max(15),
    subject_code: z.string().trim().min(1, "Subject code is required").max(30),
    subject_title: z.string().trim().min(1, "Subject title is required").max(120),
    semester: z.string().trim().min(1, "Semester is required").max(20),
    exam_date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid exam date"),
    max_marks: z.coerce
      .number()
      .positive("Maximum marks must be greater than 0")
      .max(500),
    pass_mark: z.coerce
      .number()
      .min(0, "Pass mark cannot be negative")
      .max(500),
    allow_decimal_marks: z.boolean().optional(),
  })
  .refine((data) => data.pass_mark <= data.max_marks, {
    message: "Pass mark cannot exceed maximum marks",
    path: ["pass_mark"],
  });

export const studentSchema = z.object({
  serial_no: z.number().int().positive().optional().nullable(),
  register_number: z
    .string()
    .trim()
    .regex(
      REGISTER_NUMBER_REGEX,
      "Register number must be exactly 12 digits (numbers only)"
    ),
  roll_no: z.string().trim().max(25).optional().nullable().default(""),
  name: z
    .string()
    .trim()
    .min(1, "Student name is required")
    .max(120)
    .refine(
      (val) => !/^[0-9]+([.,][0-9]+)?$/.test(val),
      "Student name cannot be a number or mark"
    ),
});

/**
 * Checks if a Supabase/PostgREST error indicates the `serial_no` column
 * migration has not been run or the schema cache hasn't reloaded yet.
 */
export function isMissingOptionalColumnError(
  error: { code?: string; message?: string } | null | undefined,
  columnName: string
): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = (error.message ?? "").toLowerCase();
  return (
    (code === "PGRST204" || code === "42703") &&
    msg.includes(columnName.toLowerCase())
  );
}

export function isMissingSerialNoColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  return isMissingOptionalColumnError(error, "serial_no");
}

export const settingsSchema = z
  .object({
    college_name: z.string().trim().max(160),
    default_max_marks: z.coerce.number().positive().max(500),
    default_pass_mark: z.coerce.number().min(0).max(500),
  })
  .refine((data) => data.default_pass_mark <= data.default_max_marks, {
    message: "Default pass mark cannot exceed default maximum marks",
    path: ["default_pass_mark"],
  });

export function formatClassLabel(exam: {
  year: string;
  department: string;
  section: string;
}): string {
  return `${exam.year} ${exam.department}${exam.section ? ` - ${exam.section}` : ""}`;
}

export function buildExcelFilename(exam: {
  cat_type: string;
  subject_code: string;
  year: string;
  department: string;
  section: string;
}): string {
  const clean = (s: string) =>
    s
      .trim()
      .replace(/\s+/g, "")
      .replace(/[^a-zA-Z0-9_-]/g, "");
  return `${clean(exam.cat_type)}_${clean(exam.subject_code)}_${clean(exam.year)}_${clean(exam.department)}_${clean(exam.section)}.xlsx`;
}

const IGNORED_HEADER_KEYWORDS = [
  "subject",
  "course",
  "paper",
  "code",
  "internal",
  "external",
  "mark",
  "marks",
  "total",
  "grand",
  "score",
  "grade",
  "result",
  "pass",
  "fail",
  "attendance",
  "present",
  "absent",
  "percent",
  "percentage",
  "remark",
  "remarks",
  "status",
  "gpa",
  "cgpa",
  "credit",
  "cat",
  "iat",
  "exam",
  "test",
  "college",
  "institution",
  "department",
  "dept",
  "branch",
  "faculty",
  "teacher",
  "staff",
  "hod",
  "principal",
  "semester",
  "batch",
  "section",
  "phone",
  "mobile",
  "email",
  "gender",
  "dob",
  "signature",
];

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

function isIgnoredHeader(raw: string): boolean {
  const words = normalizeHeader(raw).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  return words.some((w) => IGNORED_HEADER_KEYWORDS.includes(w));
}

export interface DetectedClassColumns {
  serialIndex: number;
  registerIndex: number;
  rollIndex: number;
  nameIndex: number;
  ignoredHeaders: string[];
}

export function detectClassListColumns(headers: string[]): DetectedClassColumns {
  let serialIndex = -1;
  let registerIndex = -1;
  let rollIndex = -1;
  let nameIndex = -1;

  headers.forEach((raw, idx) => {
    const compact = compactHeader(raw);
    const words = normalizeHeader(raw);
    if (!compact) return;

    // 1. S.No / Serial Number
    if (
      serialIndex === -1 &&
      !isIgnoredHeader(raw) &&
      (compact === "sno" ||
        compact === "slno" ||
        compact === "srno" ||
        compact === "snum" ||
        compact === "serialno" ||
        compact === "serialnumber" ||
        compact === "serialnum" ||
        compact === "serial" ||
        compact === "sl" ||
        compact === "no" ||
        words === "s no" ||
        words === "sl no" ||
        words === "sr no")
    ) {
      serialIndex = idx;
      return;
    }

    // 2. Register Number (never confuse with roll number)
    if (
      registerIndex === -1 &&
      !compact.includes("roll") &&
      (compact === "registernumber" ||
        compact === "registerno" ||
        compact === "regnumber" ||
        compact === "regno" ||
        compact === "regnum" ||
        compact === "regid" ||
        compact === "register" ||
        compact === "univregno" ||
        compact === "universityregno" ||
        compact === "universityregisternumber" ||
        compact === "studentregno" ||
        compact === "studentregisternumber" ||
        compact === "enrollmentno" ||
        compact === "enrolmentno" ||
        words.includes("register number") ||
        words.includes("register no") ||
        words.includes("reg no") ||
        words.includes("reg number"))
    ) {
      registerIndex = idx;
      return;
    }

    // 3. Roll Number (never confuse with register number)
    if (
      rollIndex === -1 &&
      !compact.includes("register") &&
      !compact.includes("reg") &&
      !isIgnoredHeader(raw) &&
      (compact === "rollnumber" ||
        compact === "rollno" ||
        compact === "rollnum" ||
        compact === "roll" ||
        compact === "classrollno" ||
        compact === "rno" ||
        words.includes("roll number") ||
        words.includes("roll no"))
    ) {
      rollIndex = idx;
      return;
    }

    // 4. Student Name (explicitly skip subject/course/exam/faculty/etc. names!)
    if (
      nameIndex === -1 &&
      !isIgnoredHeader(raw) &&
      (compact === "studentname" ||
        compact === "studentsname" ||
        compact === "nameofstudent" ||
        compact === "nameofthestudent" ||
        compact === "candidatename" ||
        compact === "fullname" ||
        compact === "name" ||
        words === "student name" ||
        words === "name of student" ||
        words === "name of the student")
    ) {
      nameIndex = idx;
    }
  });

  const matched = new Set(
    [serialIndex, registerIndex, rollIndex, nameIndex].filter((i) => i >= 0)
  );
  const ignoredHeaders = headers
    .map((h, i) => ({ h: h.trim(), i }))
    .filter(({ h, i }) => h.length > 0 && !matched.has(i))
    .map(({ h }) => h);

  return {
    serialIndex,
    registerIndex,
    rollIndex,
    nameIndex,
    ignoredHeaders,
  };
}
