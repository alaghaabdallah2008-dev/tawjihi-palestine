-- Tawjihi Palestine: scheduled trial exam program 2026 (1)
-- Run once in Supabase SQL Editor before using the new admin section.
alter table public.exams
  add column if not exists program_code text,
  add column if not exists program_slot integer,
  add column if not exists opens_at timestamptz,
  add column if not exists closes_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'exams_program_slot_range'
  ) then
    alter table public.exams
      add constraint exams_program_slot_range
      check (program_slot is null or program_slot between 1 and 7);
  end if;
end $$;

create unique index if not exists exams_trial_program_slot_unique
  on public.exams(program_code, program_slot)
  where program_code = 'trial2026_1';
