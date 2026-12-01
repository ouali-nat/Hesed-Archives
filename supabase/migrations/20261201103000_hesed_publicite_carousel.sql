-- Hesed Archives: group advertisement slides into manageable carousel campaigns.
-- Existing rows remain single-slide campaigns through a distinct UUID per row.
alter table public."Publicites"
  add column if not exists carousel_id uuid,
  add column if not exists slide_order integer;

update public."Publicites"
set carousel_id = gen_random_uuid()
where carousel_id is null;

update public."Publicites"
set slide_order = 0
where slide_order is null;

alter table public."Publicites"
  alter column carousel_id set default gen_random_uuid(),
  alter column carousel_id set not null,
  alter column slide_order set default 0,
  alter column slide_order set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'publicites_slide_order_nonnegative'
      and conrelid = 'public."Publicites"'::regclass
  ) then
    alter table public."Publicites"
      add constraint publicites_slide_order_nonnegative check (slide_order >= 0);
  end if;
end
$$;

create unique index if not exists publicites_carousel_slide_order_uidx
  on public."Publicites"(carousel_id, slide_order);

create index if not exists publicites_active_carousel_idx
  on public."Publicites"(active, carousel_id, slide_order);
