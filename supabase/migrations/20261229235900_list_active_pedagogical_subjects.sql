CREATE OR REPLACE FUNCTION public.aurora_list_pedagogical_subjects(p_node_key text)
RETURNS TABLE(subject_id uuid, subject_name text, sort_order integer)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH target_node AS (
    SELECT n.id
    FROM public.aurore_pedagogical_nodes n
    WHERE n.active
      AND (
        (left(coalesce(p_node_key,''),6) = 'admin:' AND n.id::text = substr(p_node_key,7))
        OR (left(coalesce(p_node_key,''),7) = 'legacy:' AND n.legacy_path = substr(p_node_key,8))
        OR (left(coalesce(p_node_key,''),6) <> 'admin:' AND left(coalesce(p_node_key,''),7) <> 'legacy:'
            AND (n.id::text = p_node_key OR n.legacy_path = p_node_key))
      )
  )
  SELECT s.id, s.name, ns.sort_order
  FROM target_node n
  JOIN public.aurore_pedagogical_node_subjects ns ON ns.node_id = n.id
  JOIN public.aurore_pedagogical_subjects s ON s.id = ns.subject_id AND s.active
  ORDER BY ns.sort_order NULLS LAST, s.sort_order NULLS LAST, lower(s.name);
$function$;

GRANT EXECUTE ON FUNCTION public.aurora_list_pedagogical_subjects(text) TO anon, authenticated;
