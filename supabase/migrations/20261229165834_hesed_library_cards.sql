-- Hesed downloadable library cards: public reads are limited to published cards.
create table if not exists public.hesed_library_cards (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 3 and 140),
  description text check (description is null or length(description) <= 1200),
  cover_url text not null,
  cover_key text not null,
  file_url text not null,
  file_key text not null,
  file_name text not null check (length(btrim(file_name)) between 1 and 180),
  file_type text not null check (file_type in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'image/jpeg', 'image/png', 'image/webp'
  )),
  file_size bigint not null check (file_size between 1 and 62914560),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  sort_order integer not null default 0 check (sort_order between 0 and 1000000),
  published_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hesed_library_cards_publication_date check (status <> 'published' or published_at is not null)
);

create index if not exists hesed_library_cards_public_order_idx
  on public.hesed_library_cards(sort_order asc, published_at desc)
  where status = 'published';
create index if not exists hesed_library_cards_admin_order_idx
  on public.hesed_library_cards(sort_order asc, updated_at desc);

alter table public.hesed_library_cards enable row level security;

drop policy if exists hesed_library_cards_public_read on public.hesed_library_cards;
create policy hesed_library_cards_public_read
  on public.hesed_library_cards for select to anon, authenticated
  using (status = 'published');

drop policy if exists hesed_library_cards_admin_read on public.hesed_library_cards;
create policy hesed_library_cards_admin_read
  on public.hesed_library_cards for select to authenticated
  using (public.is_admin());

drop policy if exists hesed_library_cards_admin_insert on public.hesed_library_cards;
create policy hesed_library_cards_admin_insert
  on public.hesed_library_cards for insert to authenticated
  with check (public.is_admin() and created_by = (select auth.uid()));

drop policy if exists hesed_library_cards_admin_update on public.hesed_library_cards;
create policy hesed_library_cards_admin_update
  on public.hesed_library_cards for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists hesed_library_cards_admin_delete on public.hesed_library_cards;
create policy hesed_library_cards_admin_delete
  on public.hesed_library_cards for delete to authenticated
  using (public.is_admin());

revoke all on public.hesed_library_cards from public;
grant select on public.hesed_library_cards to anon, authenticated;
grant insert, update, delete on public.hesed_library_cards to authenticated;
