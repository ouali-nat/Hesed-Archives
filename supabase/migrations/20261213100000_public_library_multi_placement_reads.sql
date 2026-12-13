-- Public library reads use the same multi-placement index as administration.
-- Only published Document rows are returned. Legacy columns remain a compatibility
-- source so older documents without placement rows stay visible.

CREATE OR REPLACE FUNCTION public.aurora_list_published_documents_for_placement(
  p_node_key text,
  p_subject_name text,
  p_category text DEFAULT NULL
)
RETURNS SETOF public."Document"
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH target_node AS (
    SELECT n.id, n.name
    FROM public.aurore_pedagogical_nodes n
    WHERE n.active
      AND (
        (left(coalesce(p_node_key,''),6) = 'admin:' AND n.id::text = substr(p_node_key,7))
        OR (left(coalesce(p_node_key,''),7) = 'legacy:' AND n.legacy_path = substr(p_node_key,8))
        OR (left(coalesce(p_node_key,''),6) <> 'admin:' AND left(coalesce(p_node_key,''),7) <> 'legacy:'
            AND (n.id::text = p_node_key OR n.legacy_path = p_node_key))
      )
  ),
  target_subject AS (
    SELECT s.id, s.name
    FROM public.aurore_pedagogical_subjects s
    WHERE s.active AND lower(btrim(s.name)) = lower(btrim(coalesce(p_subject_name,'')))
  )
  SELECT DISTINCT d.*
  FROM public.aurore_document_pedagogical_placements p
  JOIN target_node n ON n.id = p.node_id
  JOIN target_subject s ON s.id = p.subject_id
  JOIN public."Document" d ON d.id = p.document_id
  WHERE coalesce(d."Publie",false) = true
    AND (p_category IS NULL OR lower(btrim(coalesce(d."Catégorie",''))) = lower(btrim(p_category)))
  UNION
  SELECT DISTINCT d.*
  FROM public."Document" d
  JOIN target_node n ON lower(btrim(coalesce(d."Niveau",''))) = lower(btrim(n.name))
  JOIN target_subject s ON lower(btrim(coalesce(d."Matière",''))) = lower(btrim(s.name))
  WHERE coalesce(d."Publie",false) = true
    AND (p_category IS NULL OR lower(btrim(coalesce(d."Catégorie",''))) = lower(btrim(p_category)))
  ORDER BY id DESC;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_count_published_documents_by_subject(
  p_node_key text,
  p_category text DEFAULT NULL
)
RETURNS TABLE(subject_name text, document_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH target_node AS (
    SELECT n.id, n.name
    FROM public.aurore_pedagogical_nodes n
    WHERE n.active
      AND (
        (left(coalesce(p_node_key,''),6) = 'admin:' AND n.id::text = substr(p_node_key,7))
        OR (left(coalesce(p_node_key,''),7) = 'legacy:' AND n.legacy_path = substr(p_node_key,8))
        OR (left(coalesce(p_node_key,''),6) <> 'admin:' AND left(coalesce(p_node_key,''),7) <> 'legacy:'
            AND (n.id::text = p_node_key OR n.legacy_path = p_node_key))
      )
  )
  SELECT s.name, count(DISTINCT d.id)::bigint
  FROM target_node n
  JOIN public.aurore_pedagogical_node_subjects ns ON ns.node_id = n.id
  JOIN public.aurore_pedagogical_subjects s ON s.id = ns.subject_id AND s.active
  JOIN public."Document" d
    ON coalesce(d."Publie",false) = true
   AND (p_category IS NULL OR lower(btrim(coalesce(d."Catégorie",''))) = lower(btrim(p_category)))
   AND (
     EXISTS (
       SELECT 1
       FROM public.aurore_document_pedagogical_placements p
       WHERE p.document_id = d.id AND p.node_id = n.id AND p.subject_id = s.id
     )
     OR (
       lower(btrim(coalesce(d."Niveau",''))) = lower(btrim(n.name))
       AND lower(btrim(coalesce(d."Matière",''))) = lower(btrim(s.name))
     )
   )
  GROUP BY s.name;
$function$;

-- These read-only RPCs intentionally expose only already-published document rows.
REVOKE ALL ON FUNCTION public.aurora_list_published_documents_for_placement(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aurora_count_published_documents_by_subject(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_list_published_documents_for_placement(text,text,text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_count_published_documents_by_subject(text,text) TO anon, authenticated;

COMMENT ON FUNCTION public.aurora_list_published_documents_for_placement(text,text,text)
IS 'Returns only published documents for a pedagogical node and subject, using multi-placement associations with legacy compatibility.';
COMMENT ON FUNCTION public.aurora_count_published_documents_by_subject(text,text)
IS 'Counts distinct published documents by subject for a pedagogical node, using multi-placement associations with legacy compatibility.';
