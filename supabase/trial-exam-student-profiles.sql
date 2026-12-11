-- Tawjihi Palestine: student four-part names for trial exam certificates
-- Run once in Supabase SQL Editor.

create table if not exists public.trial_exam_student_profiles (
  student_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  created_at timestamptz not null default now()
);

alter table public.trial_exam_student_profiles enable row level security;
