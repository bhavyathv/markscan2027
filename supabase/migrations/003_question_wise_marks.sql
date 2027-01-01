-- ============================================================================
-- MarkScan - Safe Migration 003: Complete Question-Wise Marks System
-- Does NOT delete or alter any existing exams, students, or marks records.
-- Run in Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Allow flexible examination names (CAT 1, CAT 2, CAT 3, Model Examination, etc.)
alter table public.exams
  drop constraint if exists exams_cat_type_check;

-- 2. Optional decimal marks toggle per exam (off by default unless teacher enables)
alter table public.exams
  add column if not exists allow_decimal_marks boolean not null default false;

-- 3. Add compulsory flag to exam_questions (optional groups use either_or_group)
alter table public.exam_questions
  add column if not exists is_compulsory boolean not null default true;

-- 4. Track attempted status explicitly on marks (distinguishes unattempted option vs blank vs 0)
alter table public.marks
  add column if not exists is_attempted boolean not null default true;

-- 5. Ensure helpful indexes exist for fast question-wise retrieval & exports
create index if not exists idx_exam_questions_exam_order
  on public.exam_questions(exam_id, display_order);

create index if not exists idx_marks_exam_student
  on public.marks(exam_id, student_id);

-- 6. Keep grants consistent for signed-in teachers and server role
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on table
  public.teacher_settings,
  public.exams,
  public.exam_questions,
  public.students,
  public.submissions,
  public.marks
to authenticated, service_role;

-- 7. Reload PostgREST schema cache
notify pgrst, 'reload schema';

-- 8. Verify columns safely
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'exams' and column_name in ('cat_type', 'allow_decimal_marks', 'subject_code', 'subject_title'))
    or (table_name = 'exam_questions' and column_name in ('part', 'question_number', 'either_or_group', 'either_or_branch', 'is_compulsory', 'max_mark'))
    or (table_name = 'marks' and column_name in ('mark_obtained', 'is_attempted', 'is_unclear'))
  )
order by table_name, column_name;
