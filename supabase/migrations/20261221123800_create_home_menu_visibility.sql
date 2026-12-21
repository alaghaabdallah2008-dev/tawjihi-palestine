create table if not exists public.home_menu_visibility (
  menu_key text primary key,
  is_visible boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.home_menu_visibility enable row level security;
revoke all on public.home_menu_visibility from anon, authenticated;
