-- Hesed: isoler les catégories de concours du catalogue pédagogique.
-- Une proposition de catégorie crée une entrée de concours et sa fiche de modération,
-- sans injecter automatiquement une matière dans tous les parcours scolaires.
create or replace function public.hesed_submit_contest_proposal_immediate(
  p_proposal_type text,
  p_category_id uuid,
  p_name text,
  p_description text default ''
) returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public,private,auth,pg_temp
as $$
declare
  v_type text := lower(btrim(coalesce(p_proposal_type,'')));
  v_name text := btrim(coalesce(p_name,''));
  v_description text := btrim(coalesce(p_description,''));
  v_proposal_id uuid := gen_random_uuid();
  v_category_id uuid;
  v_slug text;
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous pour proposer un élément.' using errcode='42501';
  end if;

  if exists (
    select 1 from public."Profils"
    where id=auth.uid() and coalesce(banni,false)=true
  ) then
    raise exception 'Compte suspendu.' using errcode='42501';
  end if;

  if v_type not in ('category','contest') then
    raise exception 'Type de proposition invalide.';
  end if;
  if length(v_name)<2 or length(v_name)>140 then
    raise exception 'Le nom doit contenir entre 2 et 140 caractères.';
  end if;
  if length(v_description)>600 then
    raise exception 'La description est trop longue.';
  end if;

  -- Les concours détaillés conservent leur circuit actuel.
  if v_type='contest' then
    return public.hesed_submit_contest_proposal(
      p_proposal_type,p_category_id,p_name,p_description
    );
  end if;

  if length(v_name)>120 then
    raise exception 'Le nom de la catégorie ne peut pas dépasser 120 caractères.';
  end if;
  if exists (
    select 1 from public.hesed_contest_categories c
    where c.active=true and lower(btrim(c.name))=lower(v_name)
  ) then
    raise exception 'Cette catégorie existe déjà dans le catalogue.';
  end if;

  v_slug:=trim(both '-' from regexp_replace(
    translate(lower(v_name),'àáâãäåèéêëìíîïòóôõöùúûüçñ','aaaaaaeeeeiiiiooooouuuucn'),
    '[^a-z0-9]+','-','g'
  ));
  v_slug:=coalesce(nullif(v_slug,''),'categorie')||'-'||
    substr(replace(v_proposal_id::text,'-',''),1,8);

  insert into public.hesed_contest_categories(
    slug,name,description,symbol,sort_order,active
  ) values (
    v_slug,v_name,v_description,'✦',
    coalesce((select max(sort_order)+1 from public.hesed_contest_categories),1),
    true
  ) returning id into v_category_id;

  insert into public.hesed_contests(
    category_id,slug,name,description,sort_order,active
  ) values (
    v_category_id,v_slug||'-ressources','Ressources générales',v_description,1,true
  );

  -- La catégorie est visible immédiatement, mais reste traçable par l'administration.
  insert into public.hesed_contest_proposals(
    id,proposal_type,category_id,name,description,created_by
  ) values (
    v_proposal_id,'category',v_category_id,v_name,v_description,auth.uid()
  );

  return v_proposal_id;
end;
$$;

revoke all on function public.hesed_submit_contest_proposal_immediate(text,uuid,text,text) from public,anon;
grant execute on function public.hesed_submit_contest_proposal_immediate(text,uuid,text,text) to authenticated;
