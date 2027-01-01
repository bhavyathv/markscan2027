import type { ExamQuestion } from "@/types/database";

const ONES: Record<string, number> = {
  zero: 0,
  nil: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

export function wordsToNumber(input: string | null | undefined): number | null {
  if (!input) return null;
  let cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9\s.-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return null;
  if (/^\d+(?:\.\d+)?$/.test(cleaned)) return Number(cleaned);

  let half = 0;
  if (/\band\s+(?:a\s+)?half\b|\bhalf\b/.test(cleaned)) {
    half = 0.5;
    cleaned = cleaned.replace(/\band\s+(?:a\s+)?half\b|\bhalf\b/g, " ").trim();
  }

  let decimalPart = 0;
  const pointSplit = cleaned.split(/\bpoint\b/);
  if (pointSplit.length === 2) {
    cleaned = pointSplit[0].trim();
    const fracTokens = pointSplit[1].trim().split(" ").filter(Boolean);
    const digits = fracTokens
      .map((t) =>
        t in ONES && ONES[t] < 10 ? String(ONES[t]) : /^\d+$/.test(t) ? t : ""
      )
      .join("");
    if (digits) decimalPart = Number(`0.${digits}`);
  }

  const tokens = cleaned
    .split(" ")
    .filter(
      (t) => t && t !== "and" && t !== "only" && t !== "marks" && t !== "mark"
    );

  if (tokens.length === 0) return half > 0 ? half : null;

  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const token of tokens) {
    if (token in ONES) {
      current += ONES[token];
      matchedAny = true;
    } else if (token in TENS) {
      current += TENS[token];
      matchedAny = true;
    } else if (token === "hundred") {
      current = (current === 0 ? 1 : current) * 100;
      matchedAny = true;
    } else if (/^\d+(?:\.\d+)?$/.test(token)) {
      current += Number(token);
      matchedAny = true;
    }
  }

  total += current;
  if (!matchedAny && half === 0) return null;
  return Math.round((total + decimalPart + half) * 100) / 100;
}

export type MinimalQuestion = Pick<
  ExamQuestion,
  "id" | "part" | "question_number" | "label" | "either_or_group" | "either_or_branch" | "max_mark"
>;

export interface SectionCalculation {
  part: string;
  sectionLabel: string;
  maxMarks: number;
  obtainedMarks: number | null;
  hasAnyMark: boolean;
  bothBranchesGroups: string[];
  questions: MinimalQuestion[];
}

export interface ComputedTotalResult {
  total: number | null;
  bothBranchesGroups: string[];
  exceededQuestions: string[];
  negativeQuestions: string[];
}

export interface DetailedStudentCalculation {
  sections: SectionCalculation[];
  overallObtained: number | null;
  maxMarks: number;
  percentage: number | null;
  hasAnyMark: boolean;
  bothBranchesGroups: string[];
  exceededQuestions: string[];
  negativeQuestions: string[];
  result: "PASS" | "FAIL" | "ABSENT" | "PENDING" | "REVIEW";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Formats a section header label cleanly (e.g. "A" -> "Part A", "Part A" -> "Part A").
 */
export function formatPartLabel(part: string): string {
  const trimmed = (part ?? "").trim();
  if (!trimmed) return "Part A";
  if (/^part\b/i.test(trimmed)) return trimmed;
  return `Part ${trimmed}`;
}

/**
 * Returns ordered distinct section names (preserving display_order from question list).
 */
export function getOrderedParts(questions: Pick<ExamQuestion, "part">[]): string[] {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const q of questions) {
    const key = (q.part ?? "A").trim().toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      parts.push(key);
    }
  }
  return parts;
}

/**
 * Calculates maximum marks for a list of questions while counting each
 * either-or group ONLY ONCE (using the highest branch sum in that group).
 */
export function computeQuestionsMaxMarks(
  questions: Pick<
    ExamQuestion,
    "question_number" | "either_or_group" | "either_or_branch" | "max_mark"
  >[]
): number {
  let standalone = 0;
  const groups = new Map<string, Map<string, number>>();

  for (const q of questions) {
    const val = Number(q.max_mark);
    if (!Number.isFinite(val) || val <= 0) continue;
    const grp = (q.either_or_group ?? "").trim();
    if (grp) {
      const br = (q.either_or_branch ?? "").trim().toLowerCase() || q.question_number;
      if (!groups.has(grp)) groups.set(grp, new Map());
      const bm = groups.get(grp)!;
      bm.set(br, (bm.get(br) ?? 0) + val);
    } else {
      standalone += val;
    }
  }

  let groupSum = 0;
  for (const bm of groups.values()) {
    groupSum += Math.max(...Array.from(bm.values()));
  }

  return round2(standalone + groupSum);
}

/**
 * Computes a student's total respecting either-or groups.
 * - Unattempted / null marks stay empty (NOT 0).
 * - If BOTH alternatives in an either-or group contain marks, flags the group
 *   in `bothBranchesGroups` instead of silently adding both!
 */
export function computeStudentTotal(
  questions: Pick<
    ExamQuestion,
    "id" | "label" | "either_or_group" | "either_or_branch" | "max_mark"
  >[],
  marksByQuestionId: Record<string, number | null | undefined>
): ComputedTotalResult {
  let standaloneSum = 0;
  let hasAnyMark = false;
  const exceededQuestions: string[] = [];
  const negativeQuestions: string[] = [];

  const groups = new Map<
    string,
    Map<string, { sum: number; hasMark: boolean }>
  >();

  for (const q of questions) {
    const val = marksByQuestionId[q.id];
    const hasVal = typeof val === "number" && Number.isFinite(val);

    if (hasVal) {
      hasAnyMark = true;
      if (val < 0) {
        negativeQuestions.push(`${q.label} (${val})`);
      }
      if (val > Number(q.max_mark)) {
        exceededQuestions.push(`${q.label} (${val} > ${q.max_mark})`);
      }
    }

    const grp = (q.either_or_group ?? "").trim();
    if (grp) {
      const branchKey = (q.either_or_branch ?? "").trim().toLowerCase() || q.id;
      if (!groups.has(grp)) groups.set(grp, new Map());
      const branchMap = groups.get(grp)!;
      const current = branchMap.get(branchKey) ?? { sum: 0, hasMark: false };
      if (hasVal) {
        current.sum += val;
        current.hasMark = true;
      }
      branchMap.set(branchKey, current);
    } else if (hasVal) {
      standaloneSum += val;
    }
  }

  let groupSum = 0;
  const bothBranchesGroups: string[] = [];

  for (const [groupName, branchMap] of groups.entries()) {
    const activeBranches = Array.from(branchMap.entries()).filter(
      ([, info]) => info.hasMark
    );
    if (activeBranches.length > 1) {
      // Flag conflict — do NOT double-count both alternatives!
      bothBranchesGroups.push(groupName);
    } else if (activeBranches.length === 1) {
      groupSum += activeBranches[0][1].sum;
    }
  }

  return {
    total:
      hasAnyMark && !(bothBranchesGroups.length > 0 && standaloneSum === 0 && groupSum === 0)
        ? round2(standaloneSum + groupSum)
        : null,
    bothBranchesGroups,
    exceededQuestions,
    negativeQuestions,
  };
}

/**
 * Full section-wise + overall calculation for marks entry, marksheets, results, Excel & PDF.
 */
export function computeDetailedStudentMarks(
  questions: MinimalQuestion[],
  marksByQuestionId: Record<string, number | null | undefined>,
  fallbackTotal: number | null,
  examMaxMarks: number,
  passMark: number,
  isAbsent: boolean
): DetailedStudentCalculation {
  const parts = getOrderedParts(questions);
  const sections: SectionCalculation[] = [];

  let anyOverallMark = false;
  let overallSum = 0;
  const allBothGroups: string[] = [];
  const allExceeded: string[] = [];
  const allNegative: string[] = [];

  for (const part of parts) {
    const partQs = questions.filter(
      (q) => (q.part ?? "A").trim().toUpperCase() === part
    );
    const secMax = computeQuestionsMaxMarks(partQs);
    const res = computeStudentTotal(partQs, marksByQuestionId);

    if (res.total !== null) {
      anyOverallMark = true;
      overallSum += res.total;
    }
    allBothGroups.push(...res.bothBranchesGroups);
    allExceeded.push(...res.exceededQuestions);
    allNegative.push(...res.negativeQuestions);

    sections.push({
      part,
      sectionLabel: formatPartLabel(part),
      maxMarks: secMax,
      obtainedMarks: res.total,
      hasAnyMark: res.total !== null,
      bothBranchesGroups: res.bothBranchesGroups,
      questions: partQs,
    });
  }

  const effectiveMax =
    questions.length > 0
      ? computeQuestionsMaxMarks(questions) || examMaxMarks
      : examMaxMarks;

  let overallObtained: number | null = null;
  if (!isAbsent) {
    if (questions.length > 0 && anyOverallMark) {
      overallObtained = round2(overallSum);
    } else if (
      questions.length === 0 &&
      typeof fallbackTotal === "number" &&
      Number.isFinite(fallbackTotal)
    ) {
      overallObtained = round2(fallbackTotal);
      anyOverallMark = true;
    } else if (
      !anyOverallMark &&
      typeof fallbackTotal === "number" &&
      Number.isFinite(fallbackTotal)
    ) {
      overallObtained = round2(fallbackTotal);
      anyOverallMark = true;
    }
  }

  const percentage =
    overallObtained !== null && effectiveMax > 0
      ? round2((overallObtained / effectiveMax) * 100)
      : null;

  let result: DetailedStudentCalculation["result"];
  if (isAbsent) {
    result = "ABSENT";
  } else if (allBothGroups.length > 0) {
    result = "REVIEW";
  } else if (overallObtained === null) {
    result = "PENDING";
  } else if (overallObtained >= passMark) {
    result = "PASS";
  } else {
    result = "FAIL";
  }

  return {
    sections,
    overallObtained,
    maxMarks: effectiveMax,
    percentage,
    hasAnyMark: anyOverallMark,
    bothBranchesGroups: allBothGroups,
    exceededQuestions: allExceeded,
    negativeQuestions: allNegative,
    result,
  };
}

/**
 * Competition ranking (standard 1, 2, 2, 4 rule).
 * Absent / unscanned / review-conflict entries receive null rank.
 */
export function computeCompetitionRanks(
  totals: Array<{ id: string; total: number | null; isAbsent?: boolean }>
): Map<string, number | null> {
  const rankMap = new Map<string, number | null>();
  const valid = totals
    .filter(
      (t): t is { id: string; total: number; isAbsent?: boolean } =>
        !t.isAbsent && typeof t.total === "number" && Number.isFinite(t.total)
    )
    .sort((a, b) => b.total - a.total);

  for (const item of totals) {
    rankMap.set(item.id, null);
  }

  let lastScore: number | null = null;
  let lastRank = 0;

  valid.forEach((item, index) => {
    if (lastScore === null || item.total !== lastScore) {
      lastRank = index + 1;
      lastScore = item.total;
    }
    rankMap.set(item.id, lastRank);
  });

  return rankMap;
}

export type RowColorKind = "fail" | "pass_exact" | "pass" | "absent" | "pending";

export function getRowResultKind(
  total: number | null,
  passMark: number,
  isAbsent: boolean
): RowColorKind {
  if (isAbsent) return "absent";
  if (total === null || !Number.isFinite(total)) return "pending";
  if (total < passMark) return "fail";
  if (total === passMark) return "pass_exact";
  return "pass";
}

export function getRowBgClass(kind: RowColorKind): string {
  switch (kind) {
    case "fail":
      return "bg-[#FDE8E8]";
    case "pass_exact":
      return "bg-[#FEF3C7]";
    case "absent":
    case "pending":
      return "bg-[#F5EAE0]/70 text-muted";
    default:
      return "bg-white";
  }
}

export interface SheetValidationInput {
  questions: Pick<
    ExamQuestion,
    "id" | "label" | "either_or_group" | "either_or_branch" | "max_mark"
  >[];
  marksByQuestionId: Record<string, number | null | undefined>;
  grandTotalNumbers: number | null;
  grandTotalWords: string | null;
  registerNumber: string;
  matchedStudentId: string | null;
  extractedSubjectCode: string | null;
  examSubjectCode: string;
  existingConfirmedStudentIds: Set<string>;
}

export function buildAnswerSheetWarnings(input: SheetValidationInput): string[] {
  const warnings: string[] = [];
  const { total, bothBranchesGroups, exceededQuestions, negativeQuestions } =
    computeStudentTotal(input.questions, input.marksByQuestionId);

  if (
    total !== null &&
    input.grandTotalNumbers !== null &&
    Math.abs(total - input.grandTotalNumbers) > 0.01
  ) {
    warnings.push(
      `Question marks add up to ${total}, but grand total in numbers says ${input.grandTotalNumbers}.`
    );
  }

  if (input.grandTotalWords && input.grandTotalWords.trim()) {
    const wordsVal = wordsToNumber(input.grandTotalWords);
    if (
      wordsVal !== null &&
      input.grandTotalNumbers !== null &&
      Math.abs(wordsVal - input.grandTotalNumbers) > 0.01
    ) {
      warnings.push(
        `Grand total in numbers (${input.grandTotalNumbers}) differs from words ("${input.grandTotalWords}" = ${wordsVal}).`
      );
    }
  }

  for (const msg of exceededQuestions) {
    warnings.push(`Mark exceeds maximum: ${msg}.`);
  }

  for (const msg of negativeQuestions) {
    warnings.push(`Mark cannot be negative: ${msg}.`);
  }

  for (const grp of bothBranchesGroups) {
    warnings.push(
      `Both either-or options are filled in ${grp}. Clear the unattempted option so it stays empty.`
    );
  }

  if (!input.matchedStudentId) {
    warnings.push(
      input.registerNumber
        ? `Register number "${input.registerNumber}" is not in the class list.`
        : "Register number is missing or unreadable."
    );
  }

  const extCode = (input.extractedSubjectCode ?? "")
    .toUpperCase()
    .replace(/\s+/g, "");
  const expCode = input.examSubjectCode.toUpperCase().replace(/\s+/g, "");
  if (extCode && expCode && extCode !== expCode) {
    warnings.push(
      `Subject code on sheet ("${input.extractedSubjectCode}") differs from exam ("${input.examSubjectCode}").`
    );
  }

  if (
    input.matchedStudentId &&
    input.existingConfirmedStudentIds.has(input.matchedStudentId)
  ) {
    warnings.push(
      "Duplicate sheet: marks for this student are already saved."
    );
  }

  return warnings;
}
