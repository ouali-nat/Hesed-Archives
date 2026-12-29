-- ChatGPT PDF ingestion and universal Hesed multi-destination publication.
-- This migration is deliberately independent of the former PDF generation pipeline.

CREATE TABLE IF NOT EXISTS public.hesed_document_file_registry (
  file_sha256 text PRIMARY KEY
    CHECK (file_sha256 ~ '^[a-f0-9]{64}$'),
  document_id bigint NOT NULL UNIQUE
    REFERENCES public."Document"(id) ON DELETE CASCADE,
  r2_object_key text NOT NULL UNIQUE,
  file_url text NOT NULL UNIQUE,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  mime_type text NOT NULL CHECK (mime_type = 'application/pdf'),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.hesed_document_file_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hesed_document_file_registry FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.hesed_apply_document_destinations(
  p_document_id bigint,
  p_targets jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_target jsonb;
  v_type text;
  v_node_id uuid;
  v_subject_id uuid;
  v_genre_id uuid;
  v_contest_id uuid;
  v_rows integer;
  v_pedagogical integer := 0;
  v_library integer := 0;
  v_contest integer := 0;
  v_information integer := 0;
  v_total integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur Hesed requis.' USING ERRCODE = '42501';
  END IF;
  IF p_targets IS NULL OR jsonb_typeof(p_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Les destinations doivent être transmises sous forme de tableau JSON.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_targets) < 1 OR jsonb_array_length(p_targets) > 20000 THEN
    RAISE EXCEPTION 'Le nombre de destinations doit être compris entre 1 et 20000.' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p_notes, '')) > 1000 THEN
    RAISE EXCEPTION 'La note de publication dépasse 1000 caractères.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Document" WHERE id = p_document_id) THEN
    RAISE EXCEPTION 'Document Hesed introuvable.' USING ERRCODE = 'P0002';
  END IF;

  FOR v_target IN SELECT value FROM jsonb_array_elements(p_targets)
  LOOP
    IF jsonb_typeof(v_target) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Chaque destination doit être un objet JSON.' USING ERRCODE = '22023';
    END IF;
    v_type := lower(btrim(coalesce(v_target->>'type', '')));

    IF v_type = 'pedagogical' THEN
      BEGIN
        v_node_id := nullif(v_target->>'node_id', '')::uuid;
        v_subject_id := nullif(v_target->>'subject_id', '')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Identifiant de destination pédagogique invalide.' USING ERRCODE = '22023';
      END;

      IF v_node_id IS NULL OR v_subject_id IS NULL THEN
        RAISE EXCEPTION 'Une destination pédagogique exige node_id et subject_id.' USING ERRCODE = '22023';
      END IF;
      IF lower(btrim(coalesce(v_target->>'resource_type', ''))) NOT IN (
        'fiche de cours', 'fiche de révision', 'fiche de revision',
        'exercices', 'exercice', 'qcm', 'devoir', 'document'
      ) THEN
        RAISE EXCEPTION 'Type de ressource pédagogique invalide.' USING ERRCODE = '22023';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.aurore_pedagogical_nodes n
        WHERE n.id = v_node_id AND n.active = true
      ) OR NOT EXISTS (
        SELECT 1 FROM public.aurore_pedagogical_subjects s
        WHERE s.id = v_subject_id AND s.active = true
      ) OR NOT EXISTS (
        SELECT 1 FROM public.aurore_pedagogical_node_subjects ns
        WHERE ns.node_id = v_node_id AND ns.subject_id = v_subject_id
      ) THEN
        RAISE EXCEPTION 'La destination pédagogique ou sa matière est inactive ou non associée.' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.aurore_document_pedagogical_placements
        (document_id, node_id, subject_id, resource_type, notes, created_by, source_generated_document_id)
      VALUES (
        p_document_id, v_node_id, v_subject_id,
        CASE lower(btrim(v_target->>'resource_type'))
          WHEN 'fiche de cours' THEN 'Fiche de cours'
          WHEN 'fiche de révision' THEN 'Fiche de révision'
          WHEN 'fiche de revision' THEN 'Fiche de révision'
          WHEN 'exercices' THEN 'Exercices'
          WHEN 'exercice' THEN 'Exercices'
          WHEN 'qcm' THEN 'QCM'
          WHEN 'devoir' THEN 'Devoir'
          WHEN 'document' THEN 'Document'
        END,
        nullif(btrim(coalesce(p_notes, '')), ''),
        auth.uid(),
        NULL
      )
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_pedagogical := v_pedagogical + v_rows;

    ELSIF v_type = 'library_genre' THEN
      BEGIN
        v_genre_id := nullif(v_target->>'genre_id', '')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Identifiant de genre de bibliothèque invalide.' USING ERRCODE = '22023';
      END;
      IF v_genre_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.aurore_library_genres g
        WHERE g.id = v_genre_id AND g.active = true
      ) THEN
        RAISE EXCEPTION 'Genre de bibliothèque introuvable ou inactif.' USING ERRCODE = '22023';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public."Document" d
        WHERE d.id = p_document_id AND d."Catégorie" = 'Livres'
      ) THEN
        RAISE EXCEPTION 'Une destination de genre de bibliothèque exige la catégorie Livres.' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.aurore_document_library_genres (document_id, genre_id, created_by)
      VALUES (p_document_id, v_genre_id, auth.uid())
      ON CONFLICT (document_id, genre_id) DO NOTHING;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_library := v_library + v_rows;

    ELSIF v_type = 'contest' THEN
      BEGIN
        v_contest_id := nullif(v_target->>'contest_id', '')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Identifiant de concours invalide.' USING ERRCODE = '22023';
      END;
      IF v_contest_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.hesed_contests c
        WHERE c.id = v_contest_id AND c.active = true
      ) THEN
        RAISE EXCEPTION 'Concours introuvable ou inactif.' USING ERRCODE = '22023';
      END IF;
      IF coalesce(v_target->>'resource_type', '') NOT IN ('Document', 'Sujet') THEN
        RAISE EXCEPTION 'Type de ressource de concours invalide.' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.hesed_contest_documents
        (contest_id, document_id, resource_type, status, created_by, reviewed_by, reviewed_at)
      VALUES
        (v_contest_id, p_document_id, v_target->>'resource_type',
         'published', auth.uid(), auth.uid(), now())
      ON CONFLICT (contest_id, document_id) DO UPDATE
        SET resource_type = EXCLUDED.resource_type,
            status = 'published',
            reviewed_by = EXCLUDED.reviewed_by,
            reviewed_at = EXCLUDED.reviewed_at;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_contest := v_contest + v_rows;

    ELSIF v_type = 'information' THEN
      BEGIN
        v_subject_id := nullif(v_target->>'subject_id', '')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Identifiant de rubrique d’information invalide.' USING ERRCODE = '22023';
      END;
      IF v_subject_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.hesed_information_subjects s
        WHERE s.id = v_subject_id AND s.active = true
      ) THEN
        RAISE EXCEPTION 'Rubrique d’information introuvable ou inactive.' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.hesed_information_documents
        (subject_id, document_id, status, created_by, reviewed_by, reviewed_at)
      VALUES
        (v_subject_id, p_document_id, 'published', auth.uid(), auth.uid(), now())
      ON CONFLICT (subject_id, document_id) DO UPDATE
        SET status = 'published',
            reviewed_by = EXCLUDED.reviewed_by,
            reviewed_at = EXCLUDED.reviewed_at;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_information := v_information + v_rows;

    ELSE
      RAISE EXCEPTION 'Type de destination non pris en charge : %', coalesce(v_target->>'type', '(vide)')
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  v_total := v_pedagogical + v_library + v_contest + v_information;
  RETURN jsonb_build_object(
    'document_id', p_document_id,
    'destination_count', v_total,
    'inserted_or_updated', jsonb_build_object(
      'pedagogical', v_pedagogical,
      'library_genre', v_library,
      'contest', v_contest,
      'information', v_information
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.hesed_publish_chatgpt_document(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_targets jsonb := p_payload->'targets';
  v_sha text := lower(btrim(coalesce(p_payload->>'sha256', '')));
  v_expected_key text;
  v_key text := btrim(coalesce(p_payload->>'r2_object_key', ''));
  v_url text := btrim(coalesce(p_payload->>'file_url', ''));
  v_size bigint;
  v_title text := btrim(coalesce(p_payload->>'title', ''));
  v_level text := btrim(coalesce(p_payload->>'level', 'Culture générale'));
  v_subject text := nullif(btrim(coalesce(p_payload->>'subject', '')), '');
  v_category text := btrim(coalesce(p_payload->>'category', 'Documents'));
  v_filiere text := nullif(upper(btrim(coalesce(p_payload->>'filiere', ''))), '');
  v_document_id bigint;
  v_existing boolean := false;
  v_destinations jsonb;
  v_registry public.hesed_document_file_registry%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur Hesed requis.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(v_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Les métadonnées du document doivent être un objet JSON.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(v_payload->>'rights_confirmed', 'false') <> 'true' THEN
    RAISE EXCEPTION 'La confirmation des droits de publication est obligatoire.' USING ERRCODE = '42501';
  END IF;
  IF v_title = '' OR length(v_title) > 255 OR v_level = '' OR length(v_level) > 180 THEN
    RAISE EXCEPTION 'Titre ou niveau de document invalide.' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(v_subject, '')) > 180 OR length(v_category) > 80 THEN
    RAISE EXCEPTION 'Matière ou catégorie trop longue.' USING ERRCODE = '22023';
  END IF;
  IF v_category = '' THEN
    RAISE EXCEPTION 'La catégorie du document est obligatoire.' USING ERRCODE = '22023';
  END IF;
  IF v_filiere IS NOT NULL AND v_filiere <> ALL (ARRAY['A','B','C','D','E','F','F1','F2','F3','F4','G','G1','G2','H']) THEN
    RAISE EXCEPTION 'Filière invalide.' USING ERRCODE = '22023';
  END IF;
  IF v_sha !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Empreinte SHA-256 invalide.' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_size := (p_payload->>'size_bytes')::bigint;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Taille du PDF invalide.' USING ERRCODE = '22023';
  END;
  IF v_size < 1 OR v_size > 20971520 OR coalesce(p_payload->>'mime_type', '') <> 'application/pdf' THEN
    RAISE EXCEPTION 'PDF invalide : le fichier doit être un PDF de 20 Mo maximum.' USING ERRCODE = '22023';
  END IF;
  v_expected_key := 'chatgpt-published/' || substr(v_sha, 1, 2) || '/' || v_sha || '.pdf';
  IF v_key <> v_expected_key OR position('..' in v_key) > 0 THEN
    RAISE EXCEPTION 'Clé R2 non conforme à la clé de contenu attendue.' USING ERRCODE = '22023';
  END IF;
  IF v_url <> 'https://pub-0433751d08eb49fcafb7355ef0bf42ab.r2.dev/' || v_expected_key THEN
    RAISE EXCEPTION 'URL du fichier non conforme au stockage public Hesed.' USING ERRCODE = '22023';
  END IF;
  IF v_targets IS NULL OR jsonb_typeof(v_targets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Les destinations doivent être un tableau JSON.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_targets) < 1 OR jsonb_array_length(v_targets) > 20000 THEN
    RAISE EXCEPTION 'Entre 1 et 20000 destinations doivent être fournies.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_targets) t(value)
    WHERE lower(btrim(coalesce(t.value->>'type', ''))) = 'library_genre'
  ) AND v_category <> 'Livres' THEN
    RAISE EXCEPTION 'La catégorie doit être Livres pour une publication par genre de bibliothèque.' USING ERRCODE = '22023';
  END IF;

  -- Serializes concurrent attempts for the same content hash.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_sha, 0));

  SELECT * INTO v_registry
  FROM public.hesed_document_file_registry
  WHERE file_sha256 = v_sha
  FOR UPDATE;

  IF FOUND THEN
    v_document_id := v_registry.document_id;
    v_existing := true;
    IF v_registry.r2_object_key <> v_key OR v_registry.file_url <> v_url
       OR v_registry.size_bytes <> v_size OR v_registry.mime_type <> 'application/pdf' THEN
      RAISE EXCEPTION 'Le registre du fichier SHA-256 ne correspond pas à cet objet.' USING ERRCODE = '23505';
    END IF;
  ELSE
    SELECT id INTO v_document_id
    FROM public."Document"
    WHERE "Fichier_url" = v_url
    ORDER BY id ASC
    LIMIT 1
    FOR UPDATE;

    IF v_document_id IS NOT NULL THEN
      v_existing := true;
    ELSE
      INSERT INTO public."Document"
        ("id","Titre","Niveau","Classe","Matière","Fichier_url","Auteur","Catégorie","Publie",
         "Genre","Filiere","Telechargement_autorise","Source","Droits_confirmes","Mis_en_avant")
      VALUES
        (nextval('public."Document_id_seq"'::regclass), v_title, v_level,
         nullif(btrim(coalesce(v_payload->>'class_name', '')), ''),
         v_subject, v_url,
         coalesce(nullif(btrim(coalesce(v_payload->>'author', '')), ''), 'Hesed'),
         v_category, false,
         nullif(btrim(coalesce(v_payload->>'genre', '')), ''),
         v_filiere,
         coalesce((v_payload->>'download_allowed')::boolean, true),
         'Hesed — Publication ChatGPT', true,
         coalesce((v_payload->>'featured')::boolean, false))
      RETURNING id INTO v_document_id;
    END IF;

    INSERT INTO public.hesed_document_file_registry
      (file_sha256, document_id, r2_object_key, file_url, size_bytes, mime_type, created_by)
    VALUES (v_sha, v_document_id, v_key, v_url, v_size, 'application/pdf', auth.uid());
  END IF;

  v_destinations := private.hesed_apply_document_destinations(v_document_id, v_targets, p_payload->>'notes');

  UPDATE public."Document"
  SET "Publie" = true,
      "Droits_confirmes" = true
  WHERE id = v_document_id;

  RETURN jsonb_build_object(
    'ok', true,
    'document_id', v_document_id,
    'title', (SELECT "Titre" FROM public."Document" WHERE id = v_document_id),
    'published', true,
    'reused_document', v_existing,
    'file_url', v_url,
    'sha256', v_sha,
    'destination_count', coalesce((v_destinations->>'destination_count')::integer, 0),
    'destinations', v_destinations->'inserted_or_updated'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.hesed_publish_chatgpt_document(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.hesed_publish_chatgpt_document(p_payload);
$function$;

CREATE OR REPLACE FUNCTION private.hesed_add_document_destinations(
  p_document_id bigint,
  p_targets jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_document public."Document"%ROWTYPE;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur Hesed requis.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_document
  FROM public."Document"
  WHERE id = p_document_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document Hesed introuvable.' USING ERRCODE = 'P0002'; END IF;
  IF coalesce(v_document."Publie", false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Les destinations ne peuvent être ajoutées qu’à un document publié.' USING ERRCODE = '22023';
  END IF;
  v_result := private.hesed_apply_document_destinations(p_document_id, p_targets, p_notes);
  RETURN jsonb_build_object('ok', true, 'document_id', p_document_id, 'result', v_result);
END;
$function$;

CREATE OR REPLACE FUNCTION public.hesed_add_document_destinations(
  p_document_id bigint,
  p_targets jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.hesed_add_document_destinations(p_document_id, p_targets, p_notes);
$function$;

CREATE OR REPLACE FUNCTION private.hesed_get_document_publication_summary(p_document_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_document public."Document"%ROWTYPE;
  v_file public.hesed_document_file_registry%ROWTYPE;
  v_counts jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur Hesed requis.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_document FROM public."Document" WHERE id = p_document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document Hesed introuvable.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_file FROM public.hesed_document_file_registry WHERE document_id = p_document_id;
  SELECT jsonb_build_object(
    'pedagogical', (SELECT count(*) FROM public.aurore_document_pedagogical_placements WHERE document_id = p_document_id),
    'library_genre', (SELECT count(*) FROM public.aurore_document_library_genres WHERE document_id = p_document_id),
    'contest', (SELECT count(*) FROM public.hesed_contest_documents WHERE document_id = p_document_id AND status = 'published'),
    'information', (SELECT count(*) FROM public.hesed_information_documents WHERE document_id = p_document_id AND status = 'published')
  ) INTO v_counts;

  RETURN jsonb_build_object(
    'document', jsonb_build_object(
      'id', v_document.id, 'title', v_document."Titre",
      'category', v_document."Catégorie", 'published', coalesce(v_document."Publie", false),
      'file_url', v_document."Fichier_url"
    ),
    'file', CASE WHEN v_file.document_id IS NULL THEN NULL ELSE jsonb_build_object(
      'sha256', v_file.file_sha256, 'r2_object_key', v_file.r2_object_key,
      'size_bytes', v_file.size_bytes, 'mime_type', v_file.mime_type
    ) END,
    'destinations', v_counts,
    'destination_count', (
      coalesce((v_counts->>'pedagogical')::integer, 0) +
      coalesce((v_counts->>'library_genre')::integer, 0) +
      coalesce((v_counts->>'contest')::integer, 0) +
      coalesce((v_counts->>'information')::integer, 0)
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.hesed_get_document_publication_summary(p_document_id bigint)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.hesed_get_document_publication_summary(p_document_id);
$function$;

REVOKE ALL ON FUNCTION private.hesed_apply_document_destinations(bigint,jsonb,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.hesed_publish_chatgpt_document(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.hesed_add_document_destinations(bigint,jsonb,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.hesed_get_document_publication_summary(bigint) FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.hesed_publish_chatgpt_document(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION private.hesed_add_document_destinations(bigint,jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.hesed_get_document_publication_summary(bigint) TO authenticated;

REVOKE ALL ON FUNCTION public.hesed_publish_chatgpt_document(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hesed_add_document_destinations(bigint,jsonb,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hesed_get_document_publication_summary(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_publish_chatgpt_document(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_add_document_destinations(bigint,jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_get_document_publication_summary(bigint) TO authenticated;

COMMENT ON TABLE public.hesed_document_file_registry
IS 'Canonical content-addressed mapping between one Hesed PDF object in R2 and one public Document row. Written only by admin-only publication RPCs.';
