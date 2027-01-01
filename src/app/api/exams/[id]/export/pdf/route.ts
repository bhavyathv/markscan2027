import { NextResponse } from "next/server";
import {
  buildExamPdfBuffer,
  cleanFilePart,
  loadExamExportBundle,
} from "@/lib/export-data";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const studentId = searchParams.get("studentId");

  const bundle = await loadExamExportBundle(id);
  if (!bundle) {
    return NextResponse.json(
      { error: "Exam not found or sign-in required." },
      { status: 404 }
    );
  }

  if (studentId) {
    const record = bundle.records.find((r) => r.student.id === studentId);
    if (!record) {
      return NextResponse.json(
        { error: "Student not found." },
        { status: 404 }
      );
    }
    const pdfBuf = await buildExamPdfBuffer(bundle, record);
    const filename = `${cleanFilePart(bundle.exam.cat_type)}_${cleanFilePart(
      bundle.exam.subject_code
    )}_${record.student.register_number}_${cleanFilePart(record.student.name)}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  const pdfBuf = await buildExamPdfBuffer(bundle);
  const filename = `${cleanFilePart(bundle.exam.cat_type)}_${cleanFilePart(
    bundle.exam.subject_code
  )}_${cleanFilePart(bundle.exam.year)}_${cleanFilePart(
    bundle.exam.department
  )}_${cleanFilePart(bundle.exam.section)}.pdf`;

  return new NextResponse(new Uint8Array(pdfBuf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
