-- Hesed — propositions communautaires et publication des structures.
create table if not exists public.hesed_structure_proposals (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  submitter_name text not null default '',
  submitter_email text not null default '',
  structure_type text not null check (structure_type in ('universite','ecole','institut','centre')),
  name text not null check (length(btrim(name)) between 3 and 180),
  city text not null check (length(btrim(city)) between 1 and 100),
  country text not null check (length(btrim(country)) between 1 and 100),
  address text not null default '',
  website text not null default '',
  phone text not null default '',
  contact_email text not null default '',
  description text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid null references auth.users(id) on delete set null,
  reviewed_at timestamptz null,
  review_note text not null default '',
  published_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hesed_structure_review_state_check check (
    (status='pending' and reviewed_by is null and reviewed_at is null and published_at is null)
    or (status='approved' and reviewed_by is not null and reviewed_at is not null and published_at is not null)
    or (status='rejected' and reviewed_by is not null and reviewed_at is not null and published_at is null)
  )
);
create index if not exists hesed_structure_proposals_status_created_idx
  on public.hesed_structure_proposals(status,created_at desc);
create index if not exists hesed_structure_proposals_submitter_idx
  on public.hesed_structure_proposals(submitted_by,created_at desc);
create index if not exists hesed_structure_proposals_public_name_idx
  on public.hesed_structure_proposals(lower(name),lower(city)) where status='approved';

alter table public.hesed_structure_proposals enable row level security;
drop policy if exists hesed_structures_public_approved_read on public.hesed_structure_proposals;
create policy hesed_structures_public_approved_read on public.hesed_structure_proposals
  for select to anon,authenticated using(status='approved');
drop policy if exists hesed_structures_submit_own on public.hesed_structure_proposals;
create policy hesed_structures_submit_own on public.hesed_structure_proposals
  for insert to authenticated with check(
    submitted_by=(select auth.uid()) and status='pending'
    and reviewed_by is null and reviewed_at is null and published_at is null
  );
drop policy if exists hesed_structures_read_own on public.hesed_structure_proposals;
create policy hesed_structures_read_own on public.hesed_structure_proposals
  for select to authenticated using(submitted_by=(select auth.uid()));
drop policy if exists hesed_structures_admin_read on public.hesed_structure_proposals;
create policy hesed_structures_admin_read on public.hesed_structure_proposals
  for select to authenticated using((select public.has_admin_permission('structures')));
drop policy if exists hesed_structures_admin_review on public.hesed_structure_proposals;
create policy hesed_structures_admin_review on public.hesed_structure_proposals
  for update to authenticated
  using((select public.has_admin_permission('structures')) and status='pending')
  with check((select public.has_admin_permission('structures'))
    and status in ('approved','rejected')
    and reviewed_by=(select auth.uid()));

grant select on public.hesed_structure_proposals to anon,authenticated;
grant insert on public.hesed_structure_proposals to authenticated;
grant update(status,reviewed_by,reviewed_at,review_note,published_at,updated_at) on public.hesed_structure_proposals to authenticated;

-- Les administrateurs limités peuvent recevoir la permission Structures sans
-- élargir leurs droits sur les autres rubriques.
alter table public.aurore_admin_permissions drop constraint if exists aurore_admin_permissions_valid;
alter table public.aurore_admin_permissions add constraint aurore_admin_permissions_valid
  check (permissions <@ array['users','connections','reports','visitors','structures']::text[]);

create or replace function public.promouvoir_utilisateur_admin_v2(p_utilisateur_id uuid,p_permissions text[])
returns void language plpgsql security definer set search_path='public','pg_temp' as $$
declare v_permissions text[]:=coalesce(p_permissions,'{}'::text[]);
begin
  if auth.uid() is distinct from '19621106-98f5-4a09-9f72-8c4fc8ae2219'::uuid then
    raise exception 'Seul le compte propriétaire peut promouvoir un utilisateur.' using errcode='42501';
  end if;
  if p_utilisateur_id is null or p_utilisateur_id='19621106-98f5-4a09-9f72-8c4fc8ae2219'::uuid then
    raise exception 'Identifiant utilisateur invalide.' using errcode='22023';
  end if;
  if not (v_permissions <@ array['users','connections','reports','visitors','structures']::text[]) then
    raise exception 'Une permission demandée est invalide.' using errcode='22023';
  end if;
  if not exists(select 1 from public."Profils" where id=p_utilisateur_id) then
    raise exception 'Utilisateur introuvable.' using errcode='P0002';
  end if;
  update public."Profils" set role='admin_limite',updated_at=now() where id=p_utilisateur_id;
  insert into public.aurore_admin_permissions(user_id,permissions,updated_by,updated_at)
  values(p_utilisateur_id,v_permissions,auth.uid(),now())
  on conflict(user_id) do update set permissions=excluded.permissions,updated_by=excluded.updated_by,updated_at=now();
end $$;
grant execute on function public.promouvoir_utilisateur_admin_v2(uuid,text[]) to authenticated;

-- Conserver les insertions de notifications des administrateurs globaux et
-- autoriser aussi les administrateurs limités ayant la permission Structures.
drop policy if exists "Notifications_insert_admin" on public."Notifications";
create policy "Notifications_insert_admin" on public."Notifications"
  for insert to authenticated
  with check (public.is_admin() or public.has_admin_permission('structures'));

create or replace function public.hesed_review_structure_proposal(
  p_proposal_id uuid,
  p_action text,
  p_note text default ''
)
returns jsonb
language plpgsql
security invoker
set search_path='public','auth','pg_temp'
as $$
declare
  v_row public.hesed_structure_proposals%rowtype;
  v_status text;
  v_message text;
begin
  if auth.uid() is null or not public.has_admin_permission('structures') then
    raise exception 'Permission de gestion des structures requise.' using errcode='42501';
  end if;
  if p_action not in ('approve','reject') then
    raise exception 'Décision invalide.' using errcode='22023';
  end if;
  select * into v_row
  from public.hesed_structure_proposals
  where id=p_proposal_id and status='pending'
  for update;
  if not found then
    raise exception 'Cette proposition est introuvable ou a déjà été traitée.' using errcode='P0002';
  end if;
  v_status:=case when p_action='approve' then 'approved' else 'rejected' end;
  update public.hesed_structure_proposals
  set status=v_status,reviewed_by=auth.uid(),reviewed_at=now(),
      review_note=coalesce(nullif(btrim(p_note),''),''),
      published_at=case when p_action='approve' then now() else null end,
      updated_at=now()
  where id=p_proposal_id;
  v_message:=case
    when p_action='approve' then 'Votre proposition « '||v_row.name||' » a été acceptée et publiée dans Hesed Archives.'
    else 'Votre proposition « '||v_row.name||' » n’a pas été retenue par l’administration Hesed.'
  end;
  if nullif(btrim(p_note),'') is not null and p_action='reject' then
    v_message:=v_message||' Motif : '||btrim(p_note);
  end if;
  insert into public."Notifications"(user_id,titre_document,statut,message,lue,created_at)
  values(v_row.submitted_by,v_row.name,
    case when p_action='approve' then 'valide' else 'refuse' end,
    v_message,false,now());
  return jsonb_build_object('id',p_proposal_id,'status',v_status,'published',p_action='approve');
end;
$$;
revoke all on function public.hesed_review_structure_proposal(uuid,text,text) from public,anon;
grant execute on function public.hesed_review_structure_proposal(uuid,text,text) to authenticated;
