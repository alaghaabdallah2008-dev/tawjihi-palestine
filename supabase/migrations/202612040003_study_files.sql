create table if not exists public.study_files (
 id uuid primary key default gen_random_uuid(),
 title text not null,
 category text not null default 'عام',
 file_name text not null,
 mime_type text not null,
 file_path text not null unique,
 file_size bigint not null default 0,
 created_at timestamptz not null default now()
);
alter table public.study_files enable row level security;
revoke all on public.study_files from anon, authenticated;
grant all on public.study_files to service_role;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('study-files','study-files',false,4194304,array['application/pdf','image/jpeg','image/png','image/webp','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public=false,file_size_limit=4194304,allowed_mime_types=excluded.allowed_mime_types;
