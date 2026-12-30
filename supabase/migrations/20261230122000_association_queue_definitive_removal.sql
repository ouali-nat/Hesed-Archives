-- Definitive removal of a private Association queue item.
-- The staged PDF is removed from R2 by the authenticated Worker first; this RPC
-- then removes only its queue record. A published Document remains in the catalogue.
CREATE OR REPLACE FUNCTION public.aurora_delete_association_queue_item(
  p_item_id uuid,
  p_expected_file_url text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_item public.hesed_association_queue%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Suppression réservée aux administrateurs Hesed.' USING ERRCODE = '42501';
  END IF;

  IF p_item_id IS NULL OR nullif(btrim(coalesce(p_expected_file_url,'')),'') IS NULL THEN
    RAISE EXCEPTION 'Référence de suppression incomplète.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item
  FROM public.hesed_association_queue
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document Association introuvable.' USING ERRCODE = 'P0002';
  END IF;

  IF v_item.file_url IS DISTINCT FROM p_expected_file_url THEN
    RAISE EXCEPTION 'Le fichier ne correspond pas à l’enregistrement sélectionné.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.hesed_association_queue WHERE id = v_item.id;

  RETURN jsonb_build_object(
    'deleted', true,
    'id', v_item.id,
    'filename', v_item.filename,
    'previous_status', v_item.status,
    'published_document_id', v_item.published_document_id,
    'published_document_preserved', v_item.published_document_id IS NOT NULL
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.aurora_delete_association_queue_item(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aurora_delete_association_queue_item(uuid,text) TO authenticated;
