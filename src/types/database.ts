export type CatType = string;
export type ExamStatus = "draft" | "ready" | "completed";
export type SubmissionStatus =
  | "queued"
  | "processing"
  | "needs_review"
  | "confirmed"
  | "rate_limited"
  | "error";

export interface TeacherSettings {
  user_id: string;
  college_name: string;
  college_logo_path: string | null;
  default_max_marks: number;
  default_pass_mark: number;
  created_at: string;
  updated_at: string;
}

export interface Exam {
  id: string;
  teacher_id: string;
  cat_type: CatType;
  year: string;
  department: string;
  section: string;
  subject_code: string;
  subject_title: string;
  semester: string;
  exam_date: string;
  max_marks: number;
  pass_mark: number;
  allow_decimal_marks?: boolean;
  structure_confirmed: boolean;
  question_paper_path: string | null;
  status: ExamStatus;
  created_at: string;
  updated_at: string;
}

export interface ExamQuestion {
  id: string;
  exam_id: string;
  teacher_id: string;
  part: string;
  question_number: string;
  label: string;
  either_or_group: string | null;
  either_or_branch: string | null;
  parent_question: string | null;
  is_compulsory?: boolean;
  max_mark: number;
  display_order: number;
  created_at: string;
}

export interface Student {
  id: string;
  exam_id: string;
  teacher_id: string;
  serial_no?: number | null;
  register_number: string;
  roll_no: string | null;
  name: string;
  is_absent: boolean;
  created_at: string;
}

export interface Submission {
  id: string;
  exam_id: string;
  teacher_id: string;
  student_id: string | null;
  image_path: string | null;
  original_filename: string | null;
  extracted_register_number: string | null;
  extracted_roll_no: string | null;
  extracted_year_branch_section: string | null;
  extracted_subject_code: string | null;
  extracted_subject_title: string | null;
  extracted_date: string | null;
  grand_total_numbers: number | null;
  grand_total_words: string | null;
  computed_total: number | null;
  status: SubmissionStatus;
  warnings: string[];
  unclear_fields: string[];
  raw_ai_response: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface MarkRow {
  id: string;
  exam_id: string;
  teacher_id: string;
  student_id: string;
  question_id: string;
  submission_id: string | null;
  mark_obtained: number | null;
  is_attempted?: boolean;
  is_unclear: boolean;
  updated_at: string;
}
