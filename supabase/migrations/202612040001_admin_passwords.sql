-- Password-only admin accounts. Passwords are stored as salted scrypt hashes.
create table if not exists public.admin_passwords (
  id uuid primary key default gen_random_uuid(),
  password_hash text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists admin_passwords_active_idx
  on public.admin_passwords(is_active, created_at);

alter table public.admin_passwords enable row level security;
revoke all on public.admin_passwords from anon, authenticated;
grant all on public.admin_passwords to service_role;
