import { NextResponse } from "next/server";
import JSZip from "jszip";
import {
  buildIndividualStudentWorkbook,
  cleanFilePart,
  loadExamExportBundle,
} from "@/lib/export-data";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const bundle = await loadExamExportBundle(id);

  if (!bundle) {
    return NextResponse.json(
      { error: "Exam not found or sign-in required." },
      { status: 404 }
    );
  }

  if (bundle.records.length === 0) {
    return NextResponse.json(
      { error: "No students imported for this exam yet." },
      { status: 400 }
    );
  }

  const zip = new JSZip();
  for (const record of bundle.records) {
    const fileBuf = await buildIndividualStudentWorkbook(bundle, record);
    const entryName = `${String(record.serialNo).padStart(2, "0")}_${record.student.register_number}_${cleanFilePart(record.student.name)}.xlsx`;
    zip.file(entryName, fileBuf);
  }

  const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
  const filename = `${cleanFilePart(bundle.exam.cat_type)}_${cleanFilePart(
    bundle.exam.subject_code
  )}_Individual_Marksheets.zip`;

  return new NextResponse(new Uint8Array(zipBuffer), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
