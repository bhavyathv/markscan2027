import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  GeminiRateLimitError,
  scanQuestionPaperWithGemini,
} from "@/lib/gemini-exam-ocr";

const ALLOWED_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: examId } = await context.params;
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

    const { data: exam } = await supabase
      .from("exams")
      .select("id")
      .eq("id", examId)
      .maybeSingle();

    if (!exam) {
      return NextResponse.json({ error: "Exam not found." }, { status: 404 });
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please upload a question paper image or PDF." },
        { status: 400 }
      );
    }

    const dot = file.name.lastIndexOf(".");
    const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";
    const mimeType = ALLOWED_MIME[ext];

    if (!mimeType) {
      return NextResponse.json(
        { error: "Unsupported format. Upload PNG, JPG, WebP, or PDF." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await scanQuestionPaperWithGemini(buffer, mimeType);

    if (result.questions.length === 0) {
      return NextResponse.json(
        {
          error:
            "No questions were detected. Try a clearer photo/PDF or add questions manually.",
        },
        { status: 400 }
      );
    }

    // Nothing is saved to exam_questions until the teacher clicks Confirm & Save!
    return NextResponse.json({
      filename: file.name,
      subject_code: result.subject_code,
      subject_name: result.subject_name,
      suggested_max_marks: result.suggested_max_marks,
      questions: result.questions,
    });
  } catch (err) {
    if (err instanceof GeminiRateLimitError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not scan question paper.",
      },
      { status: 500 }
    );
  }
}
