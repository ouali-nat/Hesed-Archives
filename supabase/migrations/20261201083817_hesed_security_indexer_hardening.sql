-- Security and RLS hardening for Hesed Archives migration target.
-- Applied to Supabase project qseownsycfvocxenvkwp.

CREATE OR REPLACE VIEW public.dernieres_sessions_utilisateurs
WITH (security_invoker = true)
AS
SELECT DISTINCT ON (user_id)
  user_id, email, nom, date AS derniere_entree, sortie AS derniere_sortie
FROM public."Connexions"
WHERE user_id IS NOT NULL
ORDER BY user_id, date DESC;

CREATE OR REPLACE VIEW public.vitrine_accueil
WITH (security_invoker = true)
AS
SELECT id, image_url, link_url, alt_text, active, created_at, updated_at
FROM public."Publicites";

GRANT SELECT ON public.dernieres_sessions_utilisateurs TO authenticated, service_role;
GRANT SELECT ON public.vitrine_accueil TO anon, authenticated, service_role;

ALTER POLICY "lecture admin" ON public."Connexions" TO authenticated;
ALTER POLICY "Depots_deposants_select_admin" ON public."Depots_deposants" TO authenticated;
ALTER POLICY "Lecture complète pour les admins" ON public."Document" TO authenticated;
ALTER POLICY "Modification réservée aux admins" ON public."Document" TO authenticated;
ALTER POLICY "Suppression réservée aux admins" ON public."Document" TO authenticated;
ALTER POLICY "profils_select_own" ON public."Profils" TO authenticated;
ALTER POLICY "signalements_delete_admin" ON public."Signalements" TO authenticated;
ALTER POLICY "signalements_select_admin" ON public."Signalements" TO authenticated;
ALTER POLICY "signalements_update_admin" ON public."Signalements" TO authenticated;
ALTER POLICY "admin_documents_suspendus_access" ON public.admin_documents_suspendus TO authenticated;

DROP POLICY IF EXISTS travaux_lecture_publique ON public.travaux;
CREATE POLICY travaux_lecture_publique_anon
ON public.travaux FOR SELECT TO anon
USING (document_id IS NOT NULL AND statut = 'publie');

CREATE POLICY travaux_lecture_publique_authenticated
ON public.travaux FOR SELECT TO authenticated
USING (
  (
    document_id IS NOT NULL
    AND (
      statut = 'publie'
      OR auteur_id = (select auth.uid())
      OR public.has_admin_permission('reports')
      OR EXISTS (
        SELECT 1 FROM public."Depots_deposants" d
        WHERE d.document_id = travaux.document_id
          AND d.user_id = (select auth.uid())
      )
    )
  )
  OR
  (
    document_prive_id IS NOT NULL
    AND (
      auteur_id = (select auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.documents_personnels_prives d
        WHERE d.id = travaux.document_prive_id
          AND d.user_id = (select auth.uid())
      )
    )
  )
);

DROP POLICY IF EXISTS versions_travaux_lecture_autorisee ON public.versions_travaux;
CREATE POLICY versions_travaux_lecture_anon
ON public.versions_travaux FOR SELECT TO anon
USING (
  EXISTS (
    SELECT 1 FROM public.travaux t
    WHERE t.id = versions_travaux.travail_id
      AND t.document_id IS NOT NULL
      AND t.statut = 'publie'
  )
);

CREATE POLICY versions_travaux_lecture_authenticated
ON public.versions_travaux FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.travaux t
    WHERE t.id = versions_travaux.travail_id
      AND (
        (
          t.document_id IS NOT NULL
          AND (
            t.statut = 'publie'
            OR t.auteur_id = (select auth.uid())
            OR public.has_admin_permission('reports')
            OR EXISTS (
              SELECT 1 FROM public."Depots_deposants" d
              WHERE d.document_id = t.document_id
                AND d.user_id = (select auth.uid())
            )
          )
        )
        OR
        (
          t.document_prive_id IS NOT NULL
          AND (
            t.auteur_id = (select auth.uid())
            OR EXISTS (
              SELECT 1 FROM public.documents_personnels_prives d
              WHERE d.id = t.document_prive_id
                AND d.user_id = (select auth.uid())
            )
          )
        )
      )
  )
);

DROP POLICY IF EXISTS aurore_ia_document_index_public_read
ON public.aurore_ia_document_index;
CREATE POLICY aurore_ia_document_index_published_read
ON public.aurore_ia_document_index FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public."Document" d
    WHERE d.id = aurore_ia_document_index.document_id
      AND d."Publie" = true
  )
);

DROP POLICY IF EXISTS aurore_ia_document_chunks_admin_manage
ON public.aurore_ia_document_chunks;
CREATE POLICY aurore_ia_document_chunks_admin_manage
ON public.aurore_ia_document_chunks FOR ALL TO authenticated
USING (public.has_admin_permission('documents'))
WITH CHECK (public.has_admin_permission('documents'));

DROP POLICY IF EXISTS aurore_ia_document_index_admin_manage
ON public.aurore_ia_document_index;
CREATE POLICY aurore_ia_document_index_admin_manage
ON public.aurore_ia_document_index FOR ALL TO authenticated
USING (public.has_admin_permission('documents'))
WITH CHECK (public.has_admin_permission('documents'));

REVOKE EXECUTE ON FUNCTION public.enregistrer_sortie_connexion_v2(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enregistrer_sortie_connexion_v2(bigint) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.has_admin_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_admin_permission(text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.lister_profils_admin_activite() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lister_profils_admin_activite() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mes_permissions_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mes_permissions_admin() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.promouvoir_utilisateur_admin_v2(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.promouvoir_utilisateur_admin_v2(uuid, text[]) TO authenticated, service_role;

-- Preserve the semantics of all RLS expressions while applying Supabase's
-- scalar-subquery optimization to direct auth.uid() references.
DO $$
DECLARE
  p record;
  v_using text;
  v_check text;
  v_sql text;
BEGIN
  FOR p IN
    SELECT n.nspname AS schema_name,
           c.relname AS table_name,
           pol.polname AS policy_name,
           pg_get_expr(pol.polqual, pol.polrelid) AS using_expr,
           pg_get_expr(pol.polwithcheck, pol.polrelid) AS check_expr
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') ~* 'auth[.]uid[[:space:]]*[(][[:space:]]*[)]'
       OR coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') ~* 'auth[.]uid[[:space:]]*[(][[:space:]]*[)]'
  LOOP
    v_using := p.using_expr;
    v_check := p.check_expr;
    IF v_using IS NOT NULL THEN
      v_using := regexp_replace(v_using,
        '[(][[:space:]]*SELECT[[:space:]]+auth[.]uid[(][)][[:space:]]*(AS[[:space:]]+[[:alnum:]_]+)?[[:space:]]*[)]',
        '__AUTH_UID_SUBQUERY__', 'gi');
      v_using := regexp_replace(v_using, 'auth[.]uid[(][)]', '(select auth.uid())', 'gi');
      v_using := replace(v_using, '__AUTH_UID_SUBQUERY__', '(select auth.uid())');
    END IF;
    IF v_check IS NOT NULL THEN
      v_check := regexp_replace(v_check,
        '[(][[:space:]]*SELECT[[:space:]]+auth[.]uid[(][)][[:space:]]*(AS[[:space:]]+[[:alnum:]_]+)?[[:space:]]*[)]',
        '__AUTH_UID_SUBQUERY__', 'gi');
      v_check := regexp_replace(v_check, 'auth[.]uid[(][)]', '(select auth.uid())', 'gi');
      v_check := replace(v_check, '__AUTH_UID_SUBQUERY__', '(select auth.uid())');
    END IF;
    v_sql := format('ALTER POLICY %I ON %I.%I',
                    p.policy_name, p.schema_name, p.table_name);
    IF v_using IS NOT NULL THEN
      v_sql := v_sql || format(' USING (%s)', v_using);
    END IF;
    IF v_check IS NOT NULL THEN
      v_sql := v_sql || format(' WITH CHECK (%s)', v_check);
    END IF;
    EXECUTE v_sql;
  END LOOP;
END
$$;
