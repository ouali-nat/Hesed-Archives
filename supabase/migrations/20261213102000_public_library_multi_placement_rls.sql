-- Keep the public placement reads under caller privileges.
-- Published Document and active catalogue rows already have public SELECT policies.
ALTER FUNCTION public.aurora_list_published_documents_for_placement(text,text,text) SECURITY INVOKER;
ALTER FUNCTION public.aurora_count_published_documents_by_subject(text,text) SECURITY INVOKER;

GRANT SELECT ON TABLE public.aurore_document_pedagogical_placements TO anon, authenticated;

DROP POLICY IF EXISTS "Public read placements for published documents"
  ON public.aurore_document_pedagogical_placements;

CREATE POLICY "Public read placements for published documents"
  ON public.aurore_document_pedagogical_placements
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public."Document" d
      WHERE d.id = document_id
        AND d."Publie" = true
    )
  );

COMMENT ON POLICY "Public read placements for published documents"
  ON public.aurore_document_pedagogical_placements
  IS 'Expose only placement rows that point to published documents; all other writes remain blocked by grants and RLS.';
