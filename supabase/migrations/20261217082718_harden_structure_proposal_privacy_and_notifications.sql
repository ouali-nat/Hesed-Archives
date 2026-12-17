-- Hesed — limiter les colonnes publiques des structures et les notifications de modération.
-- Les visiteurs ne peuvent lire que les champs nécessaires au catalogue public.
revoke all on table public.hesed_structure_proposals from anon;
grant select (
  id, structure_type, name, city, country, address, website, description,
  status, created_at, published_at
) on public.hesed_structure_proposals to anon;

-- Un administrateur limité ne peut notifier que l'auteur d'une proposition
-- de structure qu'il vient réellement de traiter.
drop policy if exists "Notifications_insert_admin" on public."Notifications";
create policy "Notifications_insert_admin" on public."Notifications"
  for insert to authenticated
  with check (
    public.is_admin()
    or (
      public.has_admin_permission('structures')
      and exists (
        select 1
        from public.hesed_structure_proposals p
        where p.submitted_by = "Notifications".user_id
          and p.name = "Notifications".titre_document
          and p.reviewed_by = auth.uid()
          and p.reviewed_at is not null
          and (
            (p.status = 'approved' and "Notifications".statut = 'valide')
            or (p.status = 'rejected' and "Notifications".statut = 'refuse')
          )
      )
    )
  );
