-- ============================================================================
-- MarkScan - Safe Migration 002: Add serial_no & Allow Optional NULL roll_no
-- Does NOT delete or alter any existing exams, students, or results.
-- Run in Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Add serial_no column to students if it does not exist yet
alter table public.students
  add column if not exists serial_no integer;

-- 2. Backfill existing students sequentially (1, 2, 3...) per exam without losing order
with numbered as (
  select
    id,
    row_number() over (
      partition by exam_id
      order by created_at asc, register_number asc
    ) as seq
  from public.students
  where serial_no is null
)
update public.students s
set serial_no = n.seq
from numbered n
where s.id = n.id;

-- 3. Allow missing Roll Numbers to be stored as NULL or empty string
alter table public.students
  alter column roll_no drop not null;

alter table public.students
  alter column roll_no set default null;

-- 4. Index for fast ordered reads
create index if not exists idx_students_exam_serial
  on public.students(exam_id, serial_no);

-- 5. Keep grants consistent for signed-in teachers and server role
grant select, insert, update, delete on table public.students to authenticated, service_role;

-- 6. Reload Supabase PostgREST schema cache so the app immediately sees serial_no
notify pgrst, 'reload schema';

-- 7. Verification output (confirm serial_no appears below)
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'students'
order by ordinal_position;
