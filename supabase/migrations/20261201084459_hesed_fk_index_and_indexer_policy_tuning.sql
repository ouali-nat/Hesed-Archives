-- Add covering indexes for Supabase-identified unindexed foreign keys.
CREATE INDEX IF NOT EXISTS idx_aurora_editorial_subject_profiles_parent_subject_key ON public.aurora_editorial_subject_profiles(parent_subject_key);
CREATE INDEX IF NOT EXISTS idx_aurore_admin_permissions_updated_by ON public.aurore_admin_permissions(updated_by);
CREATE INDEX IF NOT EXISTS idx_aurore_exercice_blocks_item_id ON public.aurore_exercice_blocks(item_id);
CREATE INDEX IF NOT EXISTS idx_aurore_exercice_jobs_generated_document_id ON public.aurore_exercice_jobs(generated_document_id);
CREATE INDEX IF NOT EXISTS idx_aurore_exercice_jobs_published_document_id ON public.aurore_exercice_jobs(published_document_id);
CREATE INDEX IF NOT EXISTS idx_documents_cases_personnelles_case_id ON public.documents_cases_personnelles(case_id);
CREATE INDEX IF NOT EXISTS idx_documents_cases_personnelles_document_id ON public.documents_cases_personnelles(document_id);
CREATE INDEX IF NOT EXISTS idx_signalements_document_id ON public."Signalements"(document_id);
CREATE INDEX IF NOT EXISTS idx_signalements_travaux_signale_par ON public.signalements_travaux(signale_par);
CREATE INDEX IF NOT EXISTS idx_travaux_masked_by ON public.travaux(masked_by);
CREATE INDEX IF NOT EXISTS idx_versions_travaux_auteur_id ON public.versions_travaux(auteur_id);

-- One SELECT policy plus separate write policies for the document indexer.
DROP POLICY IF EXISTS aurore_ia_document_chunks_admin_manage ON public.aurore_ia_document_chunks;
DROP POLICY IF EXISTS aurore_ia_document_chunks_public_read ON public.aurore_ia_document_chunks;
CREATE POLICY aurore_ia_document_chunks_read_published_or_admin
ON public.aurore_ia_document_chunks FOR SELECT TO authenticated
USING (public.has_admin_permission('documents') OR EXISTS (
  SELECT 1 FROM public."Document" d
  WHERE d.id = aurore_ia_document_chunks.document_id AND d."Publie" = true
));
CREATE POLICY aurore_ia_document_chunks_admin_insert ON public.aurore_ia_document_chunks
FOR INSERT TO authenticated WITH CHECK (public.has_admin_permission('documents'));
CREATE POLICY aurore_ia_document_chunks_admin_update ON public.aurore_ia_document_chunks
FOR UPDATE TO authenticated USING (public.has_admin_permission('documents'))
WITH CHECK (public.has_admin_permission('documents'));
CREATE POLICY aurore_ia_document_chunks_admin_delete ON public.aurore_ia_document_chunks
FOR DELETE TO authenticated USING (public.has_admin_permission('documents'));

DROP POLICY IF EXISTS aurore_ia_document_index_admin_manage ON public.aurore_ia_document_index;
DROP POLICY IF EXISTS aurore_ia_document_index_published_read ON public.aurore_ia_document_index;
CREATE POLICY aurore_ia_document_index_read_published_or_admin
ON public.aurore_ia_document_index FOR SELECT TO authenticated
USING (public.has_admin_permission('documents') OR EXISTS (
  SELECT 1 FROM public."Document" d
  WHERE d.id = aurore_ia_document_index.document_id AND d."Publie" = true
));
CREATE POLICY aurore_ia_document_index_admin_insert ON public.aurore_ia_document_index
FOR INSERT TO authenticated WITH CHECK (public.has_admin_permission('documents'));
CREATE POLICY aurore_ia_document_index_admin_update ON public.aurore_ia_document_index
FOR UPDATE TO authenticated USING (public.has_admin_permission('documents'))
WITH CHECK (public.has_admin_permission('documents'));
CREATE POLICY aurore_ia_document_index_admin_delete ON public.aurore_ia_document_index
FOR DELETE TO authenticated USING (public.has_admin_permission('documents'));
