-- Hesed — propositions communautaires de matières
-- Les propositions sont immédiatement visibles dans le parcours ciblé.
-- L'administration conserve ensuite ou retire uniquement l'association concernée.

alter table public.aurore_pedagogical_subjects
  drop constraint if exists aurore_pedagogical_subjects_source_check;
alter table public.aurore_pedagogical_subjects
  add constraint aurore_pedagogical_subjects_source_check
  check (source in ('legacy','admin','community'));

create table if not exists public.aurore_pedagogical_subject_requests (
  id uuid primary key default gen_random_uuid(),
  node_id uuid not null references public.aurore_pedagogical_nodes(id) on delete restrict,
  subject_id uuid not null references public.aurore_pedagogical_subjects(id) on delete restrict,
  requester_id uuid not null references auth.users(id) on delete restrict,
  requester_name text not null default '',
  requester_email text not null default '',
  description text not null default '',
  status text not null default 'pending' check (status in ('pending','kept','removed')),
  reviewed_by uuid null references auth.users(id) on delete set null,
  reviewed_at timestamptz null,
  review_note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists aurore_pedagogical_subject_requests_status_created_idx on public.aurore_pedagogical_subject_requests(status,created_at desc);
create index if not exists aurore_pedagogical_subject_requests_node_idx on public.aurore_pedagogical_subject_requests(node_id,created_at desc);
create unique index if not exists aurore_pedagogical_subject_requests_pending_node_subject_idx on public.aurore_pedagogical_subject_requests(node_id,subject_id) where status='pending';
alter table public.aurore_pedagogical_subject_requests enable row level security;
drop policy if exists "Hesed subject requests admin read" on public.aurore_pedagogical_subject_requests;
create policy "Hesed subject requests admin read" on public.aurore_pedagogical_subject_requests for select to authenticated using ((select private.is_aurora_admin()));
revoke all on public.aurore_pedagogical_subject_requests from anon,authenticated;
grant select on public.aurore_pedagogical_subject_requests to authenticated;

create or replace function public.hesed_propose_pedagogical_subject(p_node_key text,p_name text,p_description text default '')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_user_id uuid:=auth.uid();
  v_node public.aurore_pedagogical_nodes%rowtype;
  v_subject public.aurore_pedagogical_subjects%rowtype;
  v_request_id uuid;
  v_name text:=btrim(coalesce(p_name,''));
  v_description text:=btrim(coalesce(p_description,''));
  v_requester_name text:=coalesce(auth.jwt()->'user_metadata'->>'full_name',auth.jwt()->'user_metadata'->>'name',auth.jwt()->>'email','Membre Hesed');
  v_requester_email text:=coalesce(auth.jwt()->>'email','');
begin
  if v_user_id is null then raise exception 'Connectez-vous pour proposer une matière.'; end if;
  if length(v_name)<2 or length(v_name)>120 then raise exception 'Le nom doit contenir entre 2 et 120 caractères.'; end if;
  if length(v_description)>500 then raise exception 'La description ne doit pas dépasser 500 caractères.'; end if;
  select * into v_node from public.aurore_pedagogical_nodes where node_key=p_node_key and active=true limit 1;
  if not found then raise exception 'Le parcours sélectionné n’est plus disponible. Actualisez la page.'; end if;
  select * into v_subject from public.aurore_pedagogical_subjects where lower(btrim(name))=lower(v_name) limit 1;
  if found then
    if not v_subject.active then raise exception 'Une matière portant déjà ce nom existe, mais elle est désactivée. Contactez l’administration.'; end if;
    if exists(select 1 from public.aurore_pedagogical_node_subjects where node_id=v_node.id and subject_id=v_subject.id) then
      raise exception 'Cette matière est déjà présente dans ce parcours.';
    end if;
  else
    insert into public.aurore_pedagogical_subjects(subject_key,name,code,sort_order,active,source,metadata)
    values('community:'||gen_random_uuid()::text,v_name,null,0,true,'community',jsonb_build_object('community_proposed',true))
    returning * into v_subject;
  end if;
  insert into public.aurore_pedagogical_node_subjects(node_id,subject_id,sort_order)
  values(v_node.id,v_subject.id,coalesce((select max(sort_order)+1 from public.aurore_pedagogical_node_subjects where node_id=v_node.id),0))
  on conflict(node_id,subject_id) do nothing;
  insert into public.aurore_pedagogical_subject_requests(node_id,subject_id,requester_id,requester_name,requester_email,description)
  values(v_node.id,v_subject.id,v_user_id,v_requester_name,v_requester_email,v_description)
  returning id into v_request_id;
  return jsonb_build_object('request_id',v_request_id,'subject_id',v_subject.id,'subject_name',v_subject.name,'node_id',v_node.id,'node_name',v_node.name,'reused_existing_subject',v_subject.source<>'community');
exception when unique_violation then
  raise exception 'Cette matière vient d’être proposée ou ajoutée. Actualisez la liste avant de réessayer.';
end;
$$;

create or replace function public.hesed_review_pedagogical_subject_requests(p_request_ids uuid[],p_action text,p_note text default '')
returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $$
declare
  v_request public.aurore_pedagogical_subject_requests%rowtype;
  v_count integer:=0;
  v_action text:=lower(btrim(coalesce(p_action,'')));
begin
  if auth.uid() is null or not private.is_aurora_admin() then raise exception 'Cette opération est réservée aux administrateurs.'; end if;
  if v_action not in ('keep','remove') then raise exception 'Action inconnue. Utilisez keep ou remove.'; end if;
  if coalesce(array_length(p_request_ids,1),0)=0 then raise exception 'Sélectionnez au moins une proposition.'; end if;
  for v_request in select * from public.aurore_pedagogical_subject_requests where id=any(p_request_ids) and status='pending' for update loop
    if v_action='remove' then
      delete from public.aurore_pedagogical_node_subjects where node_id=v_request.node_id and subject_id=v_request.subject_id;
      update public.aurore_pedagogical_subjects s set active=false,updated_at=now()
      where s.id=v_request.subject_id and s.source='community'
        and not exists(select 1 from public.aurore_pedagogical_node_subjects l where l.subject_id=s.id);
    end if;
    update public.aurore_pedagogical_subject_requests
    set status=case when v_action='keep' then 'kept' else 'removed' end,
        reviewed_by=auth.uid(),reviewed_at=now(),review_note=left(coalesce(p_note,''),500)
    where id=v_request.id;
    v_count:=v_count+1;
  end loop;
  return jsonb_build_object('processed',v_count,'action',v_action);
end;
$$;
revoke all on function public.hesed_propose_pedagogical_subject(text,text,text) from public,anon;
grant execute on function public.hesed_propose_pedagogical_subject(text,text,text) to authenticated;
revoke all on function public.hesed_review_pedagogical_subject_requests(uuid[],text,text) from public,anon;
grant execute on function public.hesed_review_pedagogical_subject_requests(uuid[],text,text) to authenticated;
