-- Persist student answers during an exam so a refresh or disconnect does not erase progress.
alter table public.exam_sessions
  add column if not exists saved_answers jsonb not null default '{}'::jsonb;
