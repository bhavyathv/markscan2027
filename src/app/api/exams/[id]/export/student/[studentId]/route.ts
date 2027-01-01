import { NextResponse } from "next/server";
import {
  buildIndividualStudentWorkbook,
  cleanFilePart,
  loadExamExportBundle,
} from "@/lib/export-data";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; studentId: string }> }
) {
  const { id, studentId } = await context.params;
  const bundle = await loadExamExportBundle(id);

  if (!bundle) {
    return NextResponse.json(
      { error: "Exam not found or sign-in required." },
      { status: 404 }
    );
  }

  const record = bundle.records.find((r) => r.student.id === studentId);
  if (!record) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  const buffer = await buildIndividualStudentWorkbook(bundle, record);
  const filename = `${cleanFilePart(bundle.exam.cat_type)}_${cleanFilePart(
    bundle.exam.subject_code
  )}_${record.student.register_number}_${cleanFilePart(record.student.name)}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
