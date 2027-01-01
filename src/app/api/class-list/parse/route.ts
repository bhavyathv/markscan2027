import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { Readable } from "stream";
import { createClient } from "@/lib/supabase/server";
import {
  analyzeDocumentWithGemini,
  analyzeSpreadsheetGrid,
} from "@/lib/class-list-extractor";

const OCR_MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

function cellToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if ("text" in obj && typeof obj.text === "string") return obj.text.trim();
    if ("result" in obj) return cellToText(obj.result);
    if ("richText" in obj && Array.isArray(obj.richText)) {
      return obj.richText
        .map((part: { text?: string }) => part.text ?? "")
        .join("")
        .trim();
    }
  }
  return String(value).trim();
}

function getExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot).toLowerCase() : "";
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please sign in first." },
        { status: 401 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          error:
            "Please select an Excel (.xlsx), CSV (.csv), PDF (.pdf), or image (.png/.jpg/.webp) file.",
        },
        { status: 400 }
      );
    }

    const ext = getExtension(file.name);
    const isCsv = ext === ".csv";
    const isXlsx = ext === ".xlsx";
    const ocrMimeType = OCR_MIME_MAP[ext];

    if (!isCsv && !isXlsx && !ocrMimeType) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Upload .xlsx, .csv, .pdf, .png, .jpg, or .webp.",
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Path A: PDF / Image → Gemini reads raw table + pattern classifier suggests columns
    if (ocrMimeType) {
      const mimeType =
        file.type && OCR_MIME_MAP[ext] === file.type ? file.type : ocrMimeType;
      const analysis = await analyzeDocumentWithGemini(
        file.name,
        buffer,
        mimeType
      );
      return NextResponse.json(analysis);
    }

    // Path B: Excel (.xlsx) / CSV (.csv) → ExcelJS reads raw grid + pattern classifier suggests columns
    const workbook = new ExcelJS.Workbook();
    if (isCsv) {
      await workbook.csv.read(Readable.from(buffer));
    } else {
      await workbook.xlsx.load(arrayBuffer);
    }

    const worksheet = workbook.worksheets[0];
    if (!worksheet || worksheet.rowCount === 0) {
      return NextResponse.json(
        { error: "The uploaded file appears to be empty." },
        { status: 400 }
      );
    }

    const allRows: string[][] = [];
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const values: string[] = [];
      for (let col = 1; col <= row.cellCount; col++) {
        values.push(cellToText(row.getCell(col).value));
      }
      if (values.some((v) => v.length > 0)) {
        allRows.push(values);
      }
    });

    if (allRows.length < 2) {
      return NextResponse.json(
        { error: "Please include a header row and at least one student row." },
        { status: 400 }
      );
    }

    const analysis = analyzeSpreadsheetGrid(
      file.name,
      isCsv ? "csv" : "xlsx",
      allRows
    );
    return NextResponse.json(analysis);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Could not read file: ${err.message}`
            : "Could not read uploaded file.",
      },
      { status: 500 }
    );
  }
}
