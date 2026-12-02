-- MCQ exams and private student results
create extension if not exists pgcrypto;

create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 180),
  branch text not null default '',
  subject text not null default '',
  duration_minutes integer not null default 30 check (duration_minutes between 1 and 600),
  questions jsonb not null default '[]'::jsonb,
  is_published boolean not null default false,
  result_mode text not null default 'manual' check (result_mode in ('immediate','scheduled','manual')),
  results_release_at timestamptz null,
  results_released boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.exam_results (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  student_name text not null default 'طالب',
  student_email text not null default '',
  answers jsonb not null default '{}'::jsonb,
  score numeric(7,2) not null default 0,
  total_questions integer not null default 0,
  correct_count integer not null default 0,
  submitted_at timestamptz not null default now(),
  unique (exam_id, student_id)
);

create index if not exists exams_published_idx on public.exams(is_published, created_at desc);
create index if not exists exam_results_exam_submitted_idx on public.exam_results(exam_id, submitted_at desc);
create index if not exists exam_results_student_idx on public.exam_results(student_id, submitted_at desc);

alter table public.exams enable row level security;
alter table public.exam_results enable row level security;
revoke all on public.exams, public.exam_results from anon, authenticated;
grant all on public.exams, public.exam_results to service_role;

-- Server-side exam start tracking enforces the configured time limit.
create table if not exists public.exam_sessions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  unique (exam_id, student_id)
);
alter table public.exam_sessions enable row level security;
revoke all on public.exam_sessions from anon, authenticated;
grant all on public.exam_sessions to service_role;
