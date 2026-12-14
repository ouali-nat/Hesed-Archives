-- Hesed — refonte communautaire de Concours et préparations
grant usage on schema private to anon, authenticated;
grant execute on function private.is_aurora_admin() to anon, authenticated;
create table if not exists public.hesed_contest_proposals (
 id uuid primary key default gen_random_uuid(),
 proposal_type text not null check(proposal_type in ('category','contest')),
 category_id uuid null references public.hesed_contest_categories(id) on delete cascade,
 name text not null check(length(btrim(name)) between 2 and 140),
 description text not null default '' check(length(description)<=600),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_by uuid not null references auth.users(id) on delete cascade,
 reviewed_by uuid null references auth.users(id) on delete set null,
 reviewed_at timestamptz null, created_at timestamptz not null default now(),
 check((proposal_type='category' and category_id is null) or (proposal_type='contest' and category_id is not null))
);
create index if not exists hesed_contest_proposals_status_created_idx on public.hesed_contest_proposals(status,created_at);
alter table public.hesed_contest_proposals enable row level security;
revoke all on public.hesed_contest_proposals from anon,authenticated;
grant select on public.hesed_contest_proposals to authenticated;
drop policy if exists hesed_contest_proposals_admin_read on public.hesed_contest_proposals;
create policy hesed_contest_proposals_admin_read on public.hesed_contest_proposals for select to authenticated using((select private.is_aurora_admin()));
create table if not exists public.hesed_contest_category_subjects(category_id uuid primary key references public.hesed_contest_categories(id) on delete cascade,subject_id uuid not null references public.aurore_pedagogical_subjects(id) on delete restrict,created_at timestamptz not null default now());
alter table public.hesed_contest_category_subjects enable row level security;
revoke all on public.hesed_contest_category_subjects from anon,authenticated;
grant select on public.hesed_contest_category_subjects to anon,authenticated;
drop policy if exists hesed_contest_category_subjects_public_read on public.hesed_contest_category_subjects;
create policy hesed_contest_category_subjects_public_read on public.hesed_contest_category_subjects for select to anon,authenticated using(true);
create or replace function public.hesed_submit_contest_proposal(p_proposal_type text,p_category_id uuid,p_name text,p_description text default '') returns uuid language plpgsql security definer set search_path=pg_catalog,public,auth,pg_temp as $$
declare v_id uuid; v_name text:=btrim(coalesce(p_name,'')); v_type text:=lower(btrim(coalesce(p_proposal_type,'')));
begin
 if auth.uid() is null then raise exception 'Connectez-vous pour proposer un élément.' using errcode='42501'; end if;
 if v_type not in ('category','contest') then raise exception 'Type de proposition invalide.'; end if;
 if length(v_name)<2 or length(v_name)>140 then raise exception 'Le nom doit contenir entre 2 et 140 caractères.'; end if;
 if length(coalesce(p_description,''))>600 then raise exception 'La description est trop longue.'; end if;
 if v_type='contest' and not exists(select 1 from public.hesed_contest_categories where id=p_category_id and active) then raise exception 'Catégorie introuvable ou inactive.'; end if;
 insert into public.hesed_contest_proposals(proposal_type,category_id,name,description,created_by) values(v_type,case when v_type='contest' then p_category_id else null end,v_name,btrim(coalesce(p_description,'')),auth.uid()) returning id into v_id;
 return v_id;
end; $$;
revoke all on function public.hesed_submit_contest_proposal(text,uuid,text,text) from public,anon;
grant execute on function public.hesed_submit_contest_proposal(text,uuid,text,text) to authenticated;
create or replace function public.hesed_review_contest_proposal(p_proposal_id uuid,p_action text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,auth,pg_temp as $$
declare p public.hesed_contest_proposals%rowtype; v_category_id uuid; v_subject_id uuid; v_slug text;
begin
 if auth.uid() is null or not private.is_aurora_admin() then raise exception 'Cette opération est réservée aux administrateurs.' using errcode='42501'; end if;
 if lower(btrim(coalesce(p_action,''))) not in ('approve','reject') then raise exception 'Action invalide.'; end if;
 select * into p from public.hesed_contest_proposals where id=p_proposal_id for update;
 if not found then raise exception 'Proposition introuvable.'; end if;
 if p.status<>'pending' then raise exception 'Cette proposition a déjà été traitée.'; end if;
 if p_action='approve' then
  if p.proposal_type='category' then
   v_slug:=trim(both '-' from regexp_replace(translate(lower(p.name),'àáâãäåèéêëìíîïòóôõöùúûüçñ','aaaaaaeeeeiiiiooooouuuucn'),'[^a-z0-9]+','-','g'));
   v_slug:=coalesce(nullif(v_slug,''),'categorie')||'-'||substr(replace(p.id::text,'-',''),1,6);
   insert into public.hesed_contest_categories(slug,name,description,symbol,sort_order,active) values(v_slug,p.name,p.description,'✦',coalesce((select max(sort_order)+1 from public.hesed_contest_categories),1),true) returning id into v_category_id;
   select id into v_subject_id from public.aurore_pedagogical_subjects where lower(btrim(name))=lower(btrim(p.name)) limit 1;
   if v_subject_id is null then
    insert into public.aurore_pedagogical_subjects(subject_key,name,sort_order,active,source,metadata) values('contest-category:'||v_category_id::text,p.name,0,true,'community',jsonb_build_object('origin','hesed_contest_category','category_id',v_category_id)) returning id into v_subject_id;
   end if;
   insert into public.hesed_contest_category_subjects(category_id,subject_id) values(v_category_id,v_subject_id);
   insert into public.aurore_pedagogical_node_subjects(node_id,subject_id,sort_order)
   select n.id,v_subject_id,coalesce((select max(ns.sort_order)+1 from public.aurore_pedagogical_node_subjects ns where ns.node_id=n.id),0)
   from public.aurore_pedagogical_nodes n where n.active and not exists(select 1 from public.aurore_pedagogical_nodes child where child.parent_id=n.id)
   on conflict(node_id,subject_id) do nothing;
   insert into public.hesed_contests(category_id,slug,name,description,sort_order,active) values(v_category_id,v_slug||'-ressources','Ressources générales',p.description,1,true);
  else
   insert into public.hesed_contests(category_id,slug,name,description,sort_order,active)
   values(p.category_id,trim(both '-' from regexp_replace(translate(lower(p.name),'àáâãäåèéêëìíîïòóôõöùúûüçñ','aaaaaaeeeeiiiiooooouuuucn'),'[^a-z0-9]+','-','g'))||'-'||substr(replace(p.id::text,'-',''),1,6),p.name,p.description,coalesce((select max(sort_order)+1 from public.hesed_contests where category_id=p.category_id),1),true);
  end if;
  update public.hesed_contest_proposals set status='approved',reviewed_by=auth.uid(),reviewed_at=now() where id=p.id;
  return jsonb_build_object('status','approved','category_id',v_category_id);
 end if;
 update public.hesed_contest_proposals set status='rejected',reviewed_by=auth.uid(),reviewed_at=now() where id=p.id;
 return jsonb_build_object('status','rejected');
end; $$;
revoke all on function public.hesed_review_contest_proposal(uuid,text) from public,anon;
grant execute on function public.hesed_review_contest_proposal(uuid,text) to authenticated;
grant select on public.hesed_contest_categories,public.hesed_contests,public.hesed_contest_documents to anon,authenticated;
