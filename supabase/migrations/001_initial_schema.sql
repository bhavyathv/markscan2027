-- ============================================================================
-- MarkScan - Phase 1 Initial Database Schema & Row Level Security (RLS)
-- Run this entire file in Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- Helper trigger to automatically keep updated_at fresh
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. teacher_settings (editable college name, logo, default marks per teacher)
-- ----------------------------------------------------------------------------
create table if not exists public.teacher_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  college_name text not null default '',
  college_logo_path text,
  default_max_marks numeric(6,2) not null default 50 check (default_max_marks > 0),
  default_pass_mark numeric(6,2) not null default 25 check (default_pass_mark >= 0 and default_pass_mark <= default_max_marks),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_teacher_settings_updated_at on public.teacher_settings;
create trigger trg_teacher_settings_updated_at
  before update on public.teacher_settings
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. exams
-- ----------------------------------------------------------------------------
create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  cat_type text not null check (cat_type in ('CAT 1', 'CAT 2', 'CAT 3')),
  year text not null,
  department text not null,
  section text not null default 'A',
  subject_code text not null,
  subject_title text not null,
  semester text not null,
  exam_date date not null,
  max_marks numeric(6,2) not null default 50 check (max_marks > 0),
  pass_mark numeric(6,2) not null default 25 check (pass_mark >= 0 and pass_mark <= max_marks),
  structure_confirmed boolean not null default false,
  question_paper_path text,
  status text not null default 'draft' check (status in ('draft', 'ready', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_exams_teacher_id on public.exams(teacher_id);

drop trigger if exists trg_exams_updated_at on public.exams;
create trigger trg_exams_updated_at
  before update on public.exams
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. exam_questions (Part A / B / C, either-or groups, sub-parts)
-- ----------------------------------------------------------------------------
create table if not exists public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  part text not null,
  question_number text not null,
  label text not null,
  either_or_group text,
  either_or_branch text,
  parent_question text,
  max_mark numeric(6,2) not null check (max_mark > 0),
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (exam_id, question_number)
);

create index if not exists idx_exam_questions_exam_id on public.exam_questions(exam_id);
create index if not exists idx_exam_questions_teacher_id on public.exam_questions(teacher_id);

-- ----------------------------------------------------------------------------
-- 4. students (register_number kept as TEXT, strictly 12 numeric digits)
-- ----------------------------------------------------------------------------
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  serial_no integer,
  register_number text not null check (register_number ~ '^[0-9]{12}$'),
  roll_no text not null default '',
  name text not null,
  is_absent boolean not null default false,
  created_at timestamptz not null default now(),
  unique (exam_id, register_number)
);

create index if not exists idx_students_exam_id on public.students(exam_id);
create index if not exists idx_students_teacher_id on public.students(teacher_id);

-- ----------------------------------------------------------------------------
-- 5. submissions (one per scanned answer sheet front page)
-- ----------------------------------------------------------------------------
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  student_id uuid references public.students(id) on delete set null,
  image_path text,
  original_filename text,
  extracted_register_number text,
  extracted_roll_no text,
  extracted_year_branch_section text,
  extracted_subject_code text,
  extracted_subject_title text,
  extracted_date text,
  grand_total_numbers numeric(6,2),
  grand_total_words text,
  computed_total numeric(6,2),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'needs_review', 'confirmed', 'rate_limited', 'error')),
  warnings jsonb not null default '[]'::jsonb,
  unclear_fields jsonb not null default '[]'::jsonb,
  raw_ai_response jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_submissions_exam_id on public.submissions(exam_id);
create index if not exists idx_submissions_student_id on public.submissions(student_id);
create index if not exists idx_submissions_teacher_id on public.submissions(teacher_id);

drop trigger if exists trg_submissions_updated_at on public.submissions;
create trigger trg_submissions_updated_at
  before update on public.submissions
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. marks (one row per student per question; NULL = unattempted/empty, NOT 0)
-- ----------------------------------------------------------------------------
create table if not exists public.marks (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  student_id uuid not null references public.students(id) on delete cascade,
  question_id uuid not null references public.exam_questions(id) on delete cascade,
  submission_id uuid references public.submissions(id) on delete set null,
  mark_obtained numeric(6,2) check (mark_obtained is null or mark_obtained >= 0),
  is_unclear boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (student_id, question_id)
);

create index if not exists idx_marks_exam_id on public.marks(exam_id);
create index if not exists idx_marks_student_id on public.marks(student_id);
create index if not exists idx_marks_teacher_id on public.marks(teacher_id);

drop trigger if exists trg_marks_updated_at on public.marks;
create trigger trg_marks_updated_at
  before update on public.marks
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Row Level Security (RLS) — Teachers can ONLY access their own data
-- ============================================================================
alter table public.teacher_settings enable row level security;
alter table public.exams enable row level security;
alter table public.exam_questions enable row level security;
alter table public.students enable row level security;
alter table public.submissions enable row level security;
alter table public.marks enable row level security;

-- teacher_settings policies
drop policy if exists "Teachers manage own settings" on public.teacher_settings;
create policy "Teachers manage own settings"
  on public.teacher_settings for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- exams policies
drop policy if exists "Teachers manage own exams" on public.exams;
create policy "Teachers manage own exams"
  on public.exams for all
  using (auth.uid() = teacher_id)
  with check (auth.uid() = teacher_id);

-- exam_questions policies (also verify parent exam belongs to teacher)
drop policy if exists "Teachers manage own exam questions" on public.exam_questions;
create policy "Teachers manage own exam questions"
  on public.exam_questions for all
  using (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = exam_questions.exam_id and e.teacher_id = auth.uid()
    )
  )
  with check (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = exam_questions.exam_id and e.teacher_id = auth.uid()
    )
  );

-- students policies
drop policy if exists "Teachers manage own students" on public.students;
create policy "Teachers manage own students"
  on public.students for all
  using (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = students.exam_id and e.teacher_id = auth.uid()
    )
  )
  with check (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = students.exam_id and e.teacher_id = auth.uid()
    )
  );

-- submissions policies
drop policy if exists "Teachers manage own submissions" on public.submissions;
create policy "Teachers manage own submissions"
  on public.submissions for all
  using (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = submissions.exam_id and e.teacher_id = auth.uid()
    )
  )
  with check (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = submissions.exam_id and e.teacher_id = auth.uid()
    )
  );

-- marks policies
drop policy if exists "Teachers manage own marks" on public.marks;
create policy "Teachers manage own marks"
  on public.marks for all
  using (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = marks.exam_id and e.teacher_id = auth.uid()
    )
  )
  with check (
    auth.uid() = teacher_id
    and exists (
      select 1 from public.exams e
      where e.id = marks.exam_id and e.teacher_id = auth.uid()
    )
  );

-- ============================================================================
-- Storage Buckets (private per teacher via folder prefix = auth.uid())
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('college-assets', 'college-assets', false, 5242880, array['image/png', 'image/jpeg', 'image/webp']),
  ('exam-files', 'exam-files', false, 15728640, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- Storage RLS: each teacher can only access files inside their own "<uid>/..." folder
drop policy if exists "Teachers read own college assets" on storage.objects;
create policy "Teachers read own college assets"
  on storage.objects for select
  using (bucket_id = 'college-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers write own college assets" on storage.objects;
create policy "Teachers write own college assets"
  on storage.objects for insert
  with check (bucket_id = 'college-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers update own college assets" on storage.objects;
create policy "Teachers update own college assets"
  on storage.objects for update
  using (bucket_id = 'college-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers delete own college assets" on storage.objects;
create policy "Teachers delete own college assets"
  on storage.objects for delete
  using (bucket_id = 'college-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers read own exam files" on storage.objects;
create policy "Teachers read own exam files"
  on storage.objects for select
  using (bucket_id = 'exam-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers write own exam files" on storage.objects;
create policy "Teachers write own exam files"
  on storage.objects for insert
  with check (bucket_id = 'exam-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers update own exam files" on storage.objects;
create policy "Teachers update own exam files"
  on storage.objects for update
  using (bucket_id = 'exam-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Teachers delete own exam files" on storage.objects;
create policy "Teachers delete own exam files"
  on storage.objects for delete
  using (bucket_id = 'exam-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- ============================================================================
-- Table Grants for Signed-In Teachers & Server Admin (required on newer Supabase)
-- ============================================================================
grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on table
  public.teacher_settings,
  public.exams,
  public.exam_questions,
  public.students,
  public.submissions,
  public.marks
to authenticated, service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated, service_role;

notify pgrst, 'reload schema';
