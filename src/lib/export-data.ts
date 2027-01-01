import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createClient } from "@/lib/supabase/server";
import {
  computeCompetitionRanks,
  computeDetailedStudentMarks,
  type DetailedStudentCalculation,
} from "@/lib/marks-math";
import { isMissingSerialNoColumnError } from "@/lib/validation";
import type {
  Exam,
  ExamQuestion,
  MarkRow,
  Student,
  Submission,
} from "@/types/database";

export interface StudentExportRecord {
  student: Student;
  serialNo: number;
  marksByQuestionId: Record<string, number | null>;
  calc: DetailedStudentCalculation;
  rank: number | null;
}

export interface ExamExportBundle {
  exam: Exam;
  collegeName: string;
  questions: ExamQuestion[];
  records: StudentExportRecord[];
  presentCount: number;
  passCount: number;
  passPercentage: number;
  average: number;
  topMark: number | null;
  topScorers: string;
}

export function safePdfText(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "|")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanFilePart(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9_-]/g, "");
}

/**
 * Loads ALL real database records for an exam (students, questions, question-wise marks,
 * confirmed submissions, college name) and computes section totals, overall, %, rank & result.
 */
export async function loadExamExportBundle(
  examId: string
): Promise<ExamExportBundle | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: examData } = await supabase
    .from("exams")
    .select("*")
    .eq("id", examId)
    .maybeSingle();
  if (!examData) return null;
  const exam = examData as Exam;

  const { data: settingsData } = await supabase
    .from("teacher_settings")
    .select("college_name")
    .eq("user_id", user.id)
    .maybeSingle();
  const collegeName =
    settingsData?.college_name?.trim() || "College Name (Set in Settings)";

  let students: Student[] = [];
  const sRes = await supabase
    .from("students")
    .select("*")
    .eq("exam_id", examId)
    .order("serial_no", { ascending: true, nullsFirst: false })
    .order("register_number", { ascending: true });

  if (sRes.error && isMissingSerialNoColumnError(sRes.error)) {
    const fallback = await supabase
      .from("students")
      .select("*")
      .eq("exam_id", examId)
      .order("register_number", { ascending: true });
    students = (fallback.data ?? []) as Student[];
  } else {
    students = (sRes.data ?? []) as Student[];
  }

  const { data: qData } = await supabase
    .from("exam_questions")
    .select("*")
    .eq("exam_id", examId)
    .order("display_order", { ascending: true });
  const questions = (qData ?? []) as ExamQuestion[];

  const { data: mData } = await supabase
    .from("marks")
    .select("*")
    .eq("exam_id", examId);
  const marks = (mData ?? []) as MarkRow[];

  const marksByStudent = new Map<string, Record<string, number | null>>();
  for (const m of marks) {
    if (!marksByStudent.has(m.student_id)) marksByStudent.set(m.student_id, {});
    marksByStudent.get(m.student_id)![m.question_id] =
      m.mark_obtained === null || m.mark_obtained === undefined
        ? null
        : Number(m.mark_obtained);
  }

  const { data: subData } = await supabase
    .from("submissions")
    .select("*")
    .eq("exam_id", examId)
    .eq("status", "confirmed");
  const subByStudent = new Map<string, Submission>();
  for (const sub of (subData ?? []) as Submission[]) {
    if (sub.student_id) subByStudent.set(sub.student_id, sub);
  }

  const rawRecords = students.map((student, idx) => {
    const qMarks = marksByStudent.get(student.id) ?? {};
    const sub = subByStudent.get(student.id);
    const fallbackTotal =
      sub?.grand_total_numbers !== null && sub?.grand_total_numbers !== undefined
        ? Number(sub.grand_total_numbers)
        : sub?.computed_total !== null && sub?.computed_total !== undefined
          ? Number(sub.computed_total)
          : null;

    const calc = computeDetailedStudentMarks(
      questions,
      qMarks,
      fallbackTotal,
      Number(exam.max_marks),
      Number(exam.pass_mark),
      student.is_absent
    );

    return {
      student,
      serialNo: typeof student.serial_no === "number" ? student.serial_no : idx + 1,
      marksByQuestionId: qMarks,
      calc,
    };
  });

  const rankMap = computeCompetitionRanks(
    rawRecords.map((r) => ({
      id: r.student.id,
      total: r.calc.result === "REVIEW" ? null : r.calc.overallObtained,
      isAbsent: r.student.is_absent,
    }))
  );

  const records: StudentExportRecord[] = rawRecords.map((r) => ({
    ...r,
    rank: rankMap.get(r.student.id) ?? null,
  }));

  const scored = records.filter(
    (r) => !r.student.is_absent && r.calc.overallObtained !== null && r.calc.result !== "REVIEW"
  );
  const passCount = scored.filter((r) => r.calc.result === "PASS").length;
  const average =
    scored.length > 0
      ? Math.round(
          (scored.reduce((acc, r) => acc + (r.calc.overallObtained ?? 0), 0) /
            scored.length) *
            10
        ) / 10
      : 0;
  const passPercentage =
    scored.length > 0
      ? Math.round((passCount / scored.length) * 1000) / 10
      : 0;
  const topMark =
    scored.length > 0
      ? Math.max(...scored.map((r) => r.calc.overallObtained ?? 0))
      : null;
  const topScorers =
    topMark !== null
      ? scored
          .filter((r) => r.calc.overallObtained === topMark)
          .map((r) => r.student.name)
          .join(", ")
      : "-";

  return {
    exam,
    collegeName,
    questions,
    records,
    presentCount: scored.length,
    passCount,
    passPercentage,
    average,
    topMark,
    topScorers,
  };
}

/**
 * OPTION B: Builds consolidated All-Students Excel workbook with EVERY student,
 * ALL question columns, section-wise totals, overall, max, percentage, rank, result,
 * color coding, summary stats, signatures, and Absent & Not-Scanned worksheet.
 */
export async function buildConsolidatedWorkbook(
  bundle: ExamExportBundle
): Promise<Buffer> {
  const { exam, collegeName, questions, records } = bundle;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Exam Results");

  const sectionHeaders =
    records[0]?.calc.sections.map(
      (s) => `${s.sectionLabel} Total (${s.maxMarks})`
    ) ?? [];

  const headerTitles = [
    "S.No",
    "Register Number",
    "Roll Number",
    "Student Name",
    ...questions.map((q) => `Q${q.question_number} (/${q.max_mark})`),
    ...sectionHeaders,
    "Overall Obtained Marks",
    "Maximum Marks",
    "Percentage",
    "Rank",
    "Result",
  ];

  const lastColLetter = sheet.getColumn(headerTitles.length).letter;

  sheet.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = sheet.getCell("A1");
  titleCell.value = collegeName;
  titleCell.font = { size: 15, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4A0E20" } };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 30;

  sheet.mergeCells(`A2:${lastColLetter}2`);
  const metaCell = sheet.getCell("A2");
  metaCell.value = `${exam.cat_type} | ${exam.subject_code} - ${exam.subject_title} | ${exam.year} Year ${exam.department} - ${exam.section} | Sem ${exam.semester} | Date: ${exam.exam_date} | Pass: ${exam.pass_mark}/${exam.max_marks}`;
  metaCell.font = { size: 10, bold: true, color: { argb: "FF4A0E20" } };
  metaCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7ECD5" } };
  metaCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(2).height = 22;

  sheet.addRow([]);

  const headerRow = sheet.addRow(headerTitles);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7B1E3A" } };
  headerRow.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  headerRow.height = 30;

  // Include ALL imported students in the main workbook so exports are never unexpectedly empty!
  const withMarks = records.filter((r) => !r.student.is_absent && r.calc.overallObtained !== null);
  const absentOrPending = records.filter((r) => r.student.is_absent || r.calc.overallObtained === null);

  for (const r of records) {
    const rowValues: (string | number)[] = [
      r.serialNo,
      String(r.student.register_number),
      r.student.roll_no?.trim() || "-",
      r.student.name,
      ...questions.map((q) => {
        const val = r.marksByQuestionId[q.id];
        return typeof val === "number" && Number.isFinite(val) ? val : "";
      }),
      ...r.calc.sections.map((s) =>
        s.obtainedMarks !== null ? s.obtainedMarks : ""
      ),
      r.calc.overallObtained !== null ? r.calc.overallObtained : "",
      r.calc.maxMarks,
      r.calc.percentage !== null ? `${r.calc.percentage}%` : "",
      r.rank ?? "",
      r.calc.result,
    ];

    const row = sheet.addRow(rowValues);
    row.getCell(2).numFmt = "@";
    row.getCell(3).numFmt = "@";

    let fillArgb = "FFFFFFFF";
    if (r.calc.result === "FAIL") fillArgb = "FFFDE8E8";
    else if (r.calc.overallObtained !== null && r.calc.overallObtained === Number(exam.pass_mark)) {
      fillArgb = "FFFEF3C7";
    } else if (r.calc.result === "ABSENT" || r.calc.result === "PENDING") {
      fillArgb = "FFF5EAE0";
    } else if (r.calc.result === "REVIEW") {
      fillArgb = "FFFFEDD5";
    }

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > headerTitles.length) return;
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillArgb } };
      cell.border = {
        top: { style: "thin", color: { argb: "FFEADFE2" } },
        bottom: { style: "thin", color: { argb: "FFEADFE2" } },
        left: { style: "thin", color: { argb: "FFEADFE2" } },
        right: { style: "thin", color: { argb: "FFEADFE2" } },
      };
      if (colNumber === 1 || colNumber >= 5) {
        cell.alignment = { horizontal: "center", vertical: "middle" };
      }
    });
  }

  sheet.addRow([]);
  const summaryRow = sheet.addRow([
    "Summary",
    `Total Students: ${records.length}`,
    `Evaluated: ${withMarks.length}`,
    `Pass: ${bundle.passCount}`,
    `Pass %: ${bundle.passPercentage}%`,
    `Average: ${bundle.average}/${records[0]?.calc.maxMarks ?? exam.max_marks}`,
    `Top: ${bundle.topMark ?? "-"} (${bundle.topScorers})`,
  ]);
  summaryRow.font = { bold: true, color: { argb: "FF4A0E20" } };

  sheet.addRow([]);
  sheet.addRow([]);
  const sigRow = sheet.addRow([]);
  const s1 = 2;
  const s2 = Math.max(4, Math.floor(headerTitles.length / 2));
  const s3 = Math.max(6, headerTitles.length - 1);
  sigRow.getCell(s1).value = "Subject Teacher";
  sigRow.getCell(s2).value = "HoD";
  sigRow.getCell(s3).value = "Principal";
  sigRow.font = { bold: true, color: { argb: "FF4A0E20" } };

  sheet.getColumn(1).width = 8;
  sheet.getColumn(2).width = 18;
  sheet.getColumn(3).width = 14;
  sheet.getColumn(4).width = 26;
  for (let c = 5; c <= headerTitles.length; c++) {
    sheet.getColumn(c).width = c <= 4 + questions.length ? 11 : 16;
  }

  // Separate worksheet for Absent & Not Yet Entered
  const absentSheet = workbook.addWorksheet("Absent & Pending");
  const absHead = absentSheet.addRow([
    "S.No",
    "Register Number",
    "Roll Number",
    "Student Name",
    "Status",
  ]);
  absHead.font = { bold: true, color: { argb: "FFFFFFFF" } };
  absHead.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7B1E3A" } };
  absentOrPending.forEach((r) => {
    const row = absentSheet.addRow([
      r.serialNo,
      String(r.student.register_number),
      r.student.roll_no?.trim() || "-",
      r.student.name,
      r.student.is_absent ? "ABSENT" : "NOT ENTERED",
    ]);
    row.getCell(2).numFmt = "@";
    row.getCell(3).numFmt = "@";
  });
  absentSheet.columns = [
    { width: 8 },
    { width: 18 },
    { width: 14 },
    { width: 26 },
    { width: 18 },
  ];

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/**
 * OPTION A: Builds an individual student's complete formatted Excel marksheet.
 */
export async function buildIndividualStudentWorkbook(
  bundle: ExamExportBundle,
  record: StudentExportRecord
): Promise<Buffer> {
  const { exam, collegeName } = bundle;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Student Marksheet");

  sheet.mergeCells("A1:E1");
  sheet.getCell("A1").value = collegeName;
  sheet.getCell("A1").font = { size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4A0E20" } };
  sheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 28;

  sheet.mergeCells("A2:E2");
  sheet.getCell("A2").value = `${exam.cat_type} — Individual Student Marksheet`;
  sheet.getCell("A2").font = { size: 11, bold: true, color: { argb: "FF4A0E20" } };
  sheet.getCell("A2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7ECD5" } };
  sheet.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(2).height = 22;

  sheet.addRow([]);
  const metaRows: [string, string, string, string][] = [
    ["Student Name", record.student.name, "Register Number", String(record.student.register_number)],
    ["Roll Number", record.student.roll_no?.trim() || "-", "S.No", String(record.serialNo)],
    ["Subject Code", exam.subject_code, "Subject Name", exam.subject_title],
    ["Class", `${exam.year} ${exam.department} - ${exam.section}`, "Semester / Date", `Sem ${exam.semester} | ${exam.exam_date}`],
  ];
  for (const [k1, v1, k2, v2] of metaRows) {
    const r = sheet.addRow([k1, v1, "", k2, v2]);
    r.getCell(1).font = { bold: true, color: { argb: "FF4A0E20" } };
    r.getCell(4).font = { bold: true, color: { argb: "FF4A0E20" } };
    r.getCell(2).numFmt = "@";
    r.getCell(5).numFmt = "@";
  }

  sheet.addRow([]);
  const th = sheet.addRow([
    "Section",
    "Question",
    "Type",
    "Max Marks",
    "Marks Obtained",
  ]);
  th.font = { bold: true, color: { argb: "FFFFFFFF" } };
  th.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7B1E3A" } };
  th.alignment = { horizontal: "center", vertical: "middle" };

  for (const sec of record.calc.sections) {
    for (const q of sec.questions) {
      const val = record.marksByQuestionId[q.id];
      const row = sheet.addRow([
        sec.sectionLabel,
        `Q${q.question_number}`,
        q.either_or_group ? `Optional (${q.either_or_group})` : "Compulsory",
        q.max_mark,
        typeof val === "number" && Number.isFinite(val) ? val : "Not Attempted",
      ]);
      row.eachCell((cell) => {
        cell.border = {
          top: { style: "thin", color: { argb: "FFEADFE2" } },
          bottom: { style: "thin", color: { argb: "FFEADFE2" } },
          left: { style: "thin", color: { argb: "FFEADFE2" } },
          right: { style: "thin", color: { argb: "FFEADFE2" } },
        };
      });
    }
    const stRow = sheet.addRow([
      "",
      `${sec.sectionLabel} Total`,
      "",
      sec.maxMarks,
      sec.obtainedMarks !== null ? sec.obtainedMarks : "-",
    ]);
    stRow.font = { bold: true, color: { argb: "FF4A0E20" } };
    stRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7ECD5" } };
    });
  }

  sheet.addRow([]);
  const ovRows: [string, string | number][] = [
    ["Overall Marks Obtained", record.calc.overallObtained ?? "-"],
    ["Maximum Marks", record.calc.maxMarks],
    ["Percentage", record.calc.percentage !== null ? `${record.calc.percentage}%` : "-"],
    ["Rank", record.rank ?? "-"],
    ["Result", record.calc.result],
  ];
  for (const [label, val] of ovRows) {
    const row = sheet.addRow([label, "", "", "", val]);
    sheet.mergeCells(`A${row.number}:D${row.number}`);
    row.font = { bold: true, color: { argb: "FF4A0E20" } };
    const fill =
      label === "Result" && val === "FAIL"
        ? "FFFDE8E8"
        : label === "Result" && val === "PASS"
          ? "FFDCFCE7"
          : "FFFFF8F0";
    row.eachCell({ includeEmpty: true }, (c, idx) => {
      if (idx <= 5) {
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        c.border = {
          top: { style: "thin", color: { argb: "FFD9C6CC" } },
          bottom: { style: "thin", color: { argb: "FFD9C6CC" } },
        };
      }
    });
  }

  sheet.addRow([]);
  sheet.addRow([]);
  const sig = sheet.addRow(["Subject Teacher", "", "HoD", "", "Principal"]);
  sig.font = { bold: true, color: { argb: "FF4A0E20" } };

  sheet.columns = [
    { width: 18 },
    { width: 24 },
    { width: 20 },
    { width: 18 },
    { width: 20 },
  ];

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/**
 * Generates Consolidated Exam Results PDF (landscape A4) OR Individual Student PDF (portrait A4).
 */
export async function buildExamPdfBuffer(
  bundle: ExamExportBundle,
  singleStudent?: StudentExportRecord
): Promise<Buffer> {
  const { exam, collegeName, questions, records } = bundle;
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const burgundy = rgb(0.29, 0.055, 0.125); // #4A0E20
  const maroon = rgb(0.482, 0.118, 0.227); // #7B1E3A
  const goldSoft = rgb(0.969, 0.925, 0.835); // #F7ECD5
  const failBg = rgb(0.992, 0.91, 0.91); // #FDE8E8
  const passEdgeBg = rgb(0.996, 0.953, 0.78); // #FEF3C7
  const white = rgb(1, 1, 1);
  const ink = rgb(0.14, 0.086, 0.106);

  if (singleStudent) {
    // Portrait A4 Individual Student Marksheet PDF
    let page = pdfDoc.addPage([595, 842]);
    let y = 805;

    page.drawRectangle({ x: 30, y: y - 42, width: 535, height: 50, color: burgundy });
    page.drawText(safePdfText(collegeName), { x: 45, y: y - 16, size: 14, font: bold, color: white });
    page.drawText(safePdfText(`${exam.cat_type} - Individual Student Marksheet`), {
      x: 45,
      y: y - 34,
      size: 10,
      font,
      color: goldSoft,
    });
    y -= 62;

    const info = [
      `Student: ${singleStudent.student.name}   |   S.No: ${singleStudent.serialNo}`,
      `Register No: ${singleStudent.student.register_number}   |   Roll No: ${singleStudent.student.roll_no?.trim() || "-"}`,
      `Subject: ${exam.subject_code} - ${exam.subject_title}`,
      `Class: ${exam.year} ${exam.department} - ${exam.section}   |   Sem: ${exam.semester}   |   Date: ${exam.exam_date}`,
    ];
    page.drawRectangle({ x: 30, y: y - 66, width: 535, height: 70, color: goldSoft });
    info.forEach((line, i) => {
      page.drawText(safePdfText(line), {
        x: 42,
        y: y - 14 - i * 16,
        size: 10,
        font: i < 2 ? bold : font,
        color: ink,
      });
    });
    y -= 86;

    // Table header
    page.drawRectangle({ x: 30, y: y - 20, width: 535, height: 22, color: maroon });
    page.drawText("Section", { x: 40, y: y - 14, size: 9, font: bold, color: white });
    page.drawText("Question", { x: 120, y: y - 14, size: 9, font: bold, color: white });
    page.drawText("Type", { x: 220, y: y - 14, size: 9, font: bold, color: white });
    page.drawText("Max", { x: 375, y: y - 14, size: 9, font: bold, color: white });
    page.drawText("Obtained", { x: 460, y: y - 14, size: 9, font: bold, color: white });
    y -= 22;

    for (const sec of singleStudent.calc.sections) {
      for (const q of sec.questions) {
        if (y < 90) {
          page = pdfDoc.addPage([595, 842]);
          y = 795;
        }
        const val = singleStudent.marksByQuestionId[q.id];
        page.drawLine({ start: { x: 30, y: y - 18 }, end: { x: 565, y: y - 18 }, thickness: 0.5, color: rgb(0.9, 0.85, 0.87) });
        page.drawText(safePdfText(sec.sectionLabel), { x: 40, y: y - 13, size: 9, font, color: ink });
        page.drawText(safePdfText(`Q${q.question_number}`), { x: 120, y: y - 13, size: 9, font: bold, color: ink });
        page.drawText(safePdfText(q.either_or_group ? `Optional (${q.either_or_group})` : "Compulsory"), { x: 220, y: y - 13, size: 9, font, color: ink });
        page.drawText(String(q.max_mark), { x: 375, y: y - 13, size: 9, font, color: ink });
        page.drawText(
          typeof val === "number" && Number.isFinite(val) ? String(val) : "Not Attempted",
          { x: 460, y: y - 13, size: 9, font: bold, color: ink }
        );
        y -= 18;
      }
      page.drawRectangle({ x: 30, y: y - 19, width: 535, height: 19, color: goldSoft });
      page.drawText(safePdfText(`${sec.sectionLabel} Total`), { x: 120, y: y - 13, size: 9, font: bold, color: burgundy });
      page.drawText(String(sec.maxMarks), { x: 375, y: y - 13, size: 9, font: bold, color: burgundy });
      page.drawText(sec.obtainedMarks !== null ? String(sec.obtainedMarks) : "-", {
        x: 460,
        y: y - 13,
        size: 9,
        font: bold,
        color: burgundy,
      });
      y -= 24;
    }

    // Overall Box
    if (y < 140) {
      page = pdfDoc.addPage([595, 842]);
      y = 795;
    }
    const resBg =
      singleStudent.calc.result === "FAIL"
        ? failBg
        : singleStudent.calc.overallObtained === Number(exam.pass_mark)
          ? passEdgeBg
          : goldSoft;
    page.drawRectangle({ x: 30, y: y - 50, width: 535, height: 48, color: resBg });
    page.drawText(
      safePdfText(
        `Overall: ${singleStudent.calc.overallObtained ?? "-"} / ${singleStudent.calc.maxMarks}   |   Percentage: ${singleStudent.calc.percentage !== null ? `${singleStudent.calc.percentage}%` : "-"}   |   Rank: ${singleStudent.rank ?? "-"}   |   Result: ${singleStudent.calc.result}`
      ),
      { x: 44, y: y - 30, size: 11, font: bold, color: burgundy }
    );

    // Signatures
    page.drawText("Subject Teacher", { x: 60, y: 70, size: 10, font: bold, color: burgundy });
    page.drawText("HoD", { x: 280, y: 70, size: 10, font: bold, color: burgundy });
    page.drawText("Principal", { x: 470, y: 70, size: 10, font: bold, color: burgundy });

    return Buffer.from(await pdfDoc.save());
  }

  // Landscape A4 Consolidated Results PDF
  const pageW = 842;
  const pageH = 595;
  let page = pdfDoc.addPage([pageW, pageH]);
  let y = pageH - 35;

  const drawBanner = () => {
    page.drawRectangle({ x: 24, y: y - 38, width: pageW - 48, height: 44, color: burgundy });
    page.drawText(safePdfText(collegeName), { x: 36, y: y - 14, size: 13, font: bold, color: white });
    page.drawText(
      safePdfText(
        `${exam.cat_type} | ${exam.subject_code} - ${exam.subject_title} | ${exam.year} ${exam.department} - ${exam.section} | Sem ${exam.semester} | ${exam.exam_date} | Pass: ${exam.pass_mark}/${exam.max_marks}`
      ),
      { x: 36, y: y - 30, size: 8.5, font, color: goldSoft }
    );
    y -= 50;
  };

  drawBanner();

  const sectionsList = records[0]?.calc.sections ?? [];
  const fixedCols = [
    { label: "S.No", w: 30 },
    { label: "Register No", w: 78 },
    { label: "Roll No", w: 56 },
    { label: "Student Name", w: 130 },
  ];
  const tailCols = [
    ...sectionsList.map((s) => ({ label: `P${s.part}`, w: 36 })),
    { label: "Total", w: 42 },
    { label: "Max", w: 34 },
    { label: "%", w: 38 },
    { label: "Rank", w: 32 },
    { label: "Result", w: 46 },
  ];
  const availQWidth =
    pageW - 48 - fixedCols.reduce((a, b) => a + b.w, 0) - tailCols.reduce((a, b) => a + b.w, 0);
  const showQuestions = questions.length > 0 && questions.length <= 18;
  const qColW = showQuestions ? Math.max(20, Math.floor(availQWidth / questions.length)) : 0;

  const drawHeader = () => {
    page.drawRectangle({ x: 24, y: y - 18, width: pageW - 48, height: 20, color: maroon });
    let x = 26;
    for (const c of fixedCols) {
      page.drawText(c.label, { x: x + 2, y: y - 12, size: 7.5, font: bold, color: white });
      x += c.w;
    }
    if (showQuestions) {
      for (const q of questions) {
        page.drawText(safePdfText(q.question_number).slice(0, 5), {
          x: x + 1,
          y: y - 12,
          size: 6.5,
          font: bold,
          color: white,
        });
        x += qColW;
      }
    }
    for (const c of tailCols) {
      page.drawText(safePdfText(c.label).slice(0, 7), {
        x: x + 2,
        y: y - 12,
        size: 7,
        font: bold,
        color: white,
      });
      x += c.w;
    }
    y -= 20;
  };

  drawHeader();

  for (const r of records) {
    if (y < 70) {
      page = pdfDoc.addPage([pageW, pageH]);
      y = pageH - 35;
      drawBanner();
      drawHeader();
    }

    const rowBg =
      r.calc.result === "FAIL"
        ? failBg
        : r.calc.overallObtained !== null && r.calc.overallObtained === Number(exam.pass_mark)
          ? passEdgeBg
          : r.calc.result === "ABSENT" || r.calc.result === "PENDING"
            ? rgb(0.96, 0.92, 0.88)
            : white;

    page.drawRectangle({ x: 24, y: y - 15, width: pageW - 48, height: 15, color: rowBg });
    page.drawLine({
      start: { x: 24, y: y - 15 },
      end: { x: pageW - 24, y: y - 15 },
      thickness: 0.35,
      color: rgb(0.88, 0.83, 0.85),
    });

    let x = 26;
    const fixedVals = [
      String(r.serialNo),
      String(r.student.register_number),
      r.student.roll_no?.trim() || "-",
      safePdfText(r.student.name).slice(0, 26),
    ];
    fixedCols.forEach((c, idx) => {
      page.drawText(fixedVals[idx], {
        x: x + 2,
        y: y - 11,
        size: idx === 1 ? 7 : 7.5,
        font: idx === 1 ? bold : font,
        color: ink,
      });
      x += c.w;
    });

    if (showQuestions) {
      for (const q of questions) {
        const val = r.marksByQuestionId[q.id];
        page.drawText(
          typeof val === "number" && Number.isFinite(val) ? String(val) : "-",
          { x: x + 2, y: y - 11, size: 7, font, color: ink }
        );
        x += qColW;
      }
    }

    const tailVals = [
      ...r.calc.sections.map((s) =>
        s.obtainedMarks !== null ? String(s.obtainedMarks) : "-"
      ),
      r.calc.overallObtained !== null ? String(r.calc.overallObtained) : "-",
      String(r.calc.maxMarks),
      r.calc.percentage !== null ? `${r.calc.percentage}%` : "-",
      r.rank !== null ? String(r.rank) : "-",
      r.calc.result,
    ];
    tailCols.forEach((c, idx) => {
      page.drawText(tailVals[idx], {
        x: x + 2,
        y: y - 11,
        size: 7.2,
        font: idx >= tailCols.length - 1 ? bold : font,
        color: idx === tailCols.length - 1 && r.calc.result === "FAIL" ? rgb(0.65, 0.1, 0.1) : ink,
      });
      x += c.w;
    });

    y -= 15;
  }

  y -= 16;
  if (y < 60) {
    page = pdfDoc.addPage([pageW, pageH]);
    y = pageH - 60;
  }
  page.drawText(
    safePdfText(
      `Summary: Total=${records.length} | Evaluated=${bundle.presentCount} | Pass=${bundle.passCount} | Pass %=${bundle.passPercentage}% | Avg=${bundle.average}/${records[0]?.calc.maxMarks ?? exam.max_marks} | Top=${bundle.topMark ?? "-"} (${bundle.topScorers})`
    ),
    { x: 28, y, size: 8.5, font: bold, color: burgundy }
  );

  page.drawText("Subject Teacher", { x: 90, y: 30, size: 9, font: bold, color: burgundy });
  page.drawText("HoD", { x: 405, y: 30, size: 9, font: bold, color: burgundy });
  page.drawText("Principal", { x: 690, y: 30, size: 9, font: bold, color: burgundy });

  return Buffer.from(await pdfDoc.save());
}
