create table if not exists public.hesed_tex_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  original_filename text not null check (char_length(original_filename) between 1 and 180),
  source_key text not null,
  pdf_key text,
  log_key text,
  status text not null default 'queued'
    check (status in ('queued','compiling','completed','failed','dispatch_failed')),
  engine text not null default 'XeLaTeX',
  error_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  workflow_run_id bigint
);

create index if not exists hesed_tex_jobs_user_created_idx
  on public.hesed_tex_jobs (user_id, created_at desc);

create index if not exists hesed_tex_jobs_status_created_idx
  on public.hesed_tex_jobs (status, created_at asc);

alter table public.hesed_tex_jobs enable row level security;
revoke all on table public.hesed_tex_jobs from anon, authenticated;
grant all on table public.hesed_tex_jobs to service_role;

comment on table public.hesed_tex_jobs is
  'Travaux de compilation XeLaTeX demandés depuis l’administration Hesed Archives. Sources, PDF et journaux sont conservés dans le stockage privé Cloudflare R2.';
