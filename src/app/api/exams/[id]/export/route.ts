import { NextResponse } from "next/server";
import {
  buildConsolidatedWorkbook,
  loadExamExportBundle,
} from "@/lib/export-data";
import { buildExcelFilename } from "@/lib/validation";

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

  const buffer = await buildConsolidatedWorkbook(bundle);
  const filename = buildExcelFilename(bundle.exam);

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
