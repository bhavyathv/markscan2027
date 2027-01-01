import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { DEMO_STUDENTS } from "@/lib/demo-data";

export async function GET() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Class List");

  sheet.columns = [
    { header: "S.No", key: "serial_no", width: 10 },
    { header: "Register Number", key: "register_number", width: 22 },
    { header: "Roll No", key: "roll_no", width: 14 },
    { header: "Student Name", key: "name", width: 28 },
  ];

  // Force Register Number column to TEXT format so Excel preserves leading zeros
  sheet.getColumn("register_number").numFmt = "@";

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF7B1E3A" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "center" };
  headerRow.height = 24;

  // Include 3 sample rows showing exact 4-column formatting (leading zero preserved!)
  DEMO_STUDENTS.slice(0, 3).forEach((s, index) => {
    const row = sheet.addRow({
      serial_no: index + 1,
      register_number: s.register_number,
      roll_no: s.roll_no,
      name: s.name,
    });
    const regCell = row.getCell("register_number");
    regCell.value = String(s.register_number);
    regCell.numFmt = "@";
  });

  const buffer = await workbook.xlsx.writeBuffer();

  return new NextResponse(buffer, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="MarkScan_Class_List_Template.xlsx"',
    },
  });
}
