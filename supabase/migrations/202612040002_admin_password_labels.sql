-- Add a display name for each password-only moderator account.
alter table public.admin_passwords
add column if not exists label text not null default 'مشرف';
