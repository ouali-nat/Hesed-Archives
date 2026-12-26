-- Hesed Archives — file d'attente Association.
-- Les fichiers déposés restent privés du catalogue publié jusqu'à validation explicite.
-- La publication réutilise le système multi-emplacements existant.

CREATE TABLE IF NOT EXISTS public.hesed_association_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL CHECK (length(btrim(filename)) BETWEEN 1 AND 255),
  file_url text NOT NULL UNIQUE,
  content_type text NOT NULL DEFAULT 'application/pdf'
    CHECK (content_type = 'application/pdf'),
  file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 209715200),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','reviewing','failed','published')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  last_error text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  claimed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  claimed_at timestamptz,
  claim_expires_at timestamptz,
  published_document_id bigint REFERENCES public."Document"(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hesed_association_private_object_url_check CHECK (
    file_url ~ '^https://hesed-archives-r2[.]oualikevin9[.]workers[.]dev/perso_[0-9a-f-]{36}_association_[A-Za-z0-9._-]+
    (status = 'reviewing' AND claimed_by IS NOT NULL AND claimed_at IS NOT NULL AND claim_expires_at IS NOT NULL)
    OR
    (status <> 'reviewing' AND claimed_by IS NULL AND claimed_at IS NULL AND claim_expires_at IS NULL)
  ),
  CONSTRAINT hesed_association_published_state_check CHECK (
    (status = 'published' AND published_at IS NOT NULL)
    OR
    (status <> 'published' AND published_document_id IS NULL AND published_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS hesed_association_queue_status_created_idx
  ON public.hesed_association_queue(status, created_at, id);
CREATE INDEX IF NOT EXISTS hesed_association_queue_claim_idx
  ON public.hesed_association_queue(claimed_by, claim_expires_at)
  WHERE status = 'reviewing';

ALTER TABLE public.hesed_association_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hesed_association_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.hesed_association_queue TO authenticated;
GRANT ALL ON TABLE public.hesed_association_queue TO service_role;

DROP POLICY IF EXISTS hesed_association_admin_read ON public.hesed_association_queue;
CREATE POLICY hesed_association_admin_read
  ON public.hesed_association_queue
  FOR SELECT TO authenticated
  USING ((SELECT private.is_aurora_admin()));

DROP POLICY IF EXISTS hesed_association_admin_insert ON public.hesed_association_queue;
CREATE POLICY hesed_association_admin_insert
  ON public.hesed_association_queue
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_aurora_admin())
    AND created_by = (SELECT auth.uid())
    AND status = 'queued'
    AND claimed_by IS NULL
    AND published_document_id IS NULL
  );

COMMENT ON TABLE public.hesed_association_queue IS
  'Réservoir privé de fichiers destinés au workflow de proposition et validation d’emplacements.';

CREATE OR REPLACE FUNCTION public.aurora_claim_next_association_item(p_item_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_item public.hesed_association_queue%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur requis.' USING ERRCODE = '42501';
  END IF;

  -- Un même administrateur reprend d'abord son document courant.
  IF p_item_id IS NULL THEN
    SELECT * INTO v_item
    FROM public.hesed_association_queue
    WHERE status = 'reviewing' AND claimed_by = auth.uid()
    ORDER BY claimed_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
  END IF;

  IF NOT FOUND OR p_item_id IS NOT NULL THEN
    SELECT * INTO v_item
    FROM public.hesed_association_queue
    WHERE
      (p_item_id IS NOT NULL AND id = p_item_id)
      OR
      (p_item_id IS NULL AND (
        status IN ('queued','failed')
        OR (status = 'reviewing' AND claim_expires_at < now())
      ))
    ORDER BY
      CASE WHEN status = 'reviewing' AND claimed_by = auth.uid() THEN 0 ELSE 1 END,
      created_at ASC,
      id ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
  END IF;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_item.status = 'published' THEN
    RAISE EXCEPTION 'Ce document est déjà publié.' USING ERRCODE = '23505';
  END IF;

  IF v_item.status = 'reviewing'
     AND v_item.claimed_by IS DISTINCT FROM auth.uid()
     AND v_item.claim_expires_at > now() THEN
    RAISE EXCEPTION 'Ce document est déjà pris en charge.' USING ERRCODE = '55P03';
  END IF;

  UPDATE public.hesed_association_queue
  SET status = 'reviewing',
      claimed_by = auth.uid(),
      claimed_at = now(),
      claim_expires_at = now() + interval '45 minutes',
      last_error = NULL,
      updated_at = now()
  WHERE id = v_item.id
  RETURNING * INTO v_item;

  RETURN to_jsonb(v_item);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_release_association_item(
  p_item_id uuid,
  p_error text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_item public.hesed_association_queue%ROWTYPE;
  v_error text := nullif(left(btrim(coalesce(p_error,'')),1000),'');
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur requis.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.hesed_association_queue
  SET status = CASE WHEN v_error IS NULL THEN 'queued' ELSE 'failed' END,
      claimed_by = NULL,
      claimed_at = NULL,
      claim_expires_at = NULL,
      last_error = v_error,
      updated_at = now()
  WHERE id = p_item_id
    AND status = 'reviewing'
    AND claimed_by = auth.uid()
  RETURNING * INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document non pris en charge par cette session.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('id',v_item.id,'status',v_item.status,'last_error',v_item.last_error);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_publish_association_item(
  p_item_id uuid,
  p_targets jsonb,
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_item public.hesed_association_queue%ROWTYPE;
  v_meta jsonb := coalesce(p_metadata,'{}'::jsonb);
  v_first jsonb;
  v_node_name text;
  v_subject_name text;
  v_title text;
  v_level text;
  v_subject text;
  v_resource_type text;
  v_field text;
  v_document_id bigint;
  v_placement_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur requis.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(v_meta) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Les métadonnées doivent être un objet JSON.' USING ERRCODE = '22023';
  END IF;
  IF p_targets IS NULL OR jsonb_typeof(p_targets) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_targets) < 1 OR jsonb_array_length(p_targets) > 50 THEN
    RAISE EXCEPTION 'Sélectionne entre 1 et 50 emplacements valides.' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p_notes,'')) > 1000 THEN
    RAISE EXCEPTION 'La note dépasse 1000 caractères.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item
  FROM public.hesed_association_queue
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document de la file Association introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_item.status = 'published' OR v_item.published_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'Ce document a déjà été publié.' USING ERRCODE = '23505';
  END IF;
  IF v_item.status <> 'reviewing'
     OR v_item.claimed_by IS DISTINCT FROM auth.uid()
     OR v_item.claim_expires_at <= now() THEN
    RAISE EXCEPTION 'Reprends le document dans la file Association avant de le publier.' USING ERRCODE = '42501';
  END IF;

  IF coalesce(v_meta->>'rights_confirmed','false') <> 'true' THEN
    RAISE EXCEPTION 'La confirmation des droits de publication est obligatoire.' USING ERRCODE = '42501';
  END IF;

  v_first := p_targets -> 0;
  BEGIN
    SELECT n.name,s.name
      INTO v_node_name,v_subject_name
    FROM public.aurore_pedagogical_nodes n
    JOIN public.aurore_pedagogical_node_subjects ns ON ns.node_id = n.id
    JOIN public.aurore_pedagogical_subjects s ON s.id = ns.subject_id
    WHERE n.id = nullif(v_first->>'node_id','')::uuid
      AND s.id = nullif(v_first->>'subject_id','')::uuid
      AND n.active = true AND s.active = true;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Le premier emplacement sélectionné est invalide.' USING ERRCODE = '22023';
  END;
  IF v_node_name IS NULL OR v_subject_name IS NULL THEN
    RAISE EXCEPTION 'Le premier couple emplacement/matière ne figure pas dans le catalogue actif.' USING ERRCODE = '22023';
  END IF;

  v_title := coalesce(nullif(btrim(v_meta->>'title'),''),v_item.filename);
  v_level := coalesce(nullif(btrim(v_meta->>'level'),''),v_node_name);
  v_subject := coalesce(nullif(btrim(v_meta->>'subject'),''),v_subject_name);
  v_resource_type := coalesce(nullif(btrim(v_meta->>'document_type'),''),nullif(btrim(v_first->>'resource_type'),''),'Document');
  v_field := CASE upper(btrim(coalesce(v_meta->>'field','')))
    WHEN 'A' THEN 'A' WHEN 'B' THEN 'B' WHEN 'C' THEN 'C' WHEN 'D' THEN 'D'
    WHEN 'E' THEN 'E' WHEN 'F' THEN 'F' WHEN 'F1' THEN 'F1' WHEN 'F2' THEN 'F2'
    WHEN 'F3' THEN 'F3' WHEN 'F4' THEN 'F4' WHEN 'G' THEN 'G' WHEN 'G1' THEN 'G1'
    WHEN 'G2' THEN 'G2' WHEN 'H' THEN 'H' ELSE NULL END;

  IF length(v_title) > 255 OR length(v_level) > 180 OR length(v_subject) > 180 THEN
    RAISE EXCEPTION 'Le titre, le niveau ou la matière dépasse la longueur autorisée.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public."Document" (
    "Titre","Niveau","Classe","Matière","Fichier_url","Auteur","Catégorie",
    "Publie","Genre","Filiere","Telechargement_autorise","Source","Droits_confirmes"
  ) VALUES (
    v_title,
    v_level,
    nullif(btrim(v_meta->>'class'),''),
    v_subject,
    v_item.file_url,
    nullif(btrim(v_meta->>'author'),''),
    coalesce(nullif(btrim(v_meta->>'category'),''),'Documents'),
    false,
    v_resource_type,
    v_field,
    coalesce((v_meta->>'download_allowed')::boolean,true),
    'Hesed — Association',
    true
  )
  RETURNING id INTO v_document_id;

  -- Le RPC canonique vérifie chaque paire (nœud, matière), le type de ressource,
  -- les doublons et le statut actif du catalogue avant toute insertion.
  v_placement_result := public.aurora_set_document_pedagogical_placements(
    v_document_id,p_targets,p_notes
  );

  -- Le PDF n'entre dans le catalogue public qu'après l'écriture complète des associations.
  UPDATE public."Document"
  SET "Publie" = true
  WHERE id = v_document_id;

  UPDATE public.hesed_association_queue
  SET status = 'published',
      published_document_id = v_document_id,
      published_at = now(),
      metadata = v_meta,
      claimed_by = NULL,
      claimed_at = NULL,
      claim_expires_at = NULL,
      last_error = NULL,
      updated_at = now()
  WHERE id = p_item_id;

  RETURN jsonb_build_object(
    'queue_item_id',p_item_id,
    'document_id',v_document_id,
    'title',v_title,
    'published',true,
    'placement_count',jsonb_array_length(v_placement_result->'placements')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.aurora_claim_next_association_item(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.aurora_release_association_item(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.aurora_publish_association_item(uuid,jsonb,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aurora_claim_next_association_item(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_release_association_item(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_publish_association_item(uuid,jsonb,jsonb,text) TO authenticated;

    AND file_url LIKE (
      'https://hesed-archives-r2.oualikevin9.workers.dev/perso_' ||
      created_by::text || '_association_%'
    )
  ),
  CONSTRAINT hesed_association_claim_state_check CHECK (
    (status = 'reviewing' AND claimed_by IS NOT NULL AND claimed_at IS NOT NULL AND claim_expires_at IS NOT NULL)
    OR
    (status <> 'reviewing' AND claimed_by IS NULL AND claimed_at IS NULL AND claim_expires_at IS NULL)
  ),
  CONSTRAINT hesed_association_published_state_check CHECK (
    (status = 'published' AND published_at IS NOT NULL)
    OR
    (status <> 'published' AND published_document_id IS NULL AND published_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS hesed_association_queue_status_created_idx
  ON public.hesed_association_queue(status, created_at, id);
CREATE INDEX IF NOT EXISTS hesed_association_queue_claim_idx
  ON public.hesed_association_queue(claimed_by, claim_expires_at)
  WHERE status = 'reviewing';

ALTER TABLE public.hesed_association_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hesed_association_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.hesed_association_queue TO authenticated;
GRANT ALL ON TABLE public.hesed_association_queue TO service_role;

DROP POLICY IF EXISTS hesed_association_admin_read ON public.hesed_association_queue;
CREATE POLICY hesed_association_admin_read
  ON public.hesed_association_queue
  FOR SELECT TO authenticated
  USING ((SELECT private.is_aurora_admin()));

DROP POLICY IF EXISTS hesed_association_admin_insert ON public.hesed_association_queue;
CREATE POLICY hesed_association_admin_insert
  ON public.hesed_association_queue
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT private.is_aurora_admin())
    AND created_by = (SELECT auth.uid())
    AND status = 'queued'
    AND claimed_by IS NULL
    AND published_document_id IS NULL
  );

COMMENT ON TABLE public.hesed_association_queue IS
  'Réservoir privé de fichiers destinés au workflow de proposition et validation d’emplacements.';

CREATE OR REPLACE FUNCTION public.aurora_claim_next_association_item(p_item_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_item public.hesed_association_queue%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur requis.' USING ERRCODE = '42501';
  END IF;

  -- Un même administrateur reprend d'abord son document courant.
  IF p_item_id IS NULL THEN
    SELECT * INTO v_item
    FROM public.hesed_association_queue
    WHERE status = 'reviewing' AND claimed_by = auth.uid()
    ORDER BY claimed_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
  END IF;

  IF NOT FOUND OR p_item_id IS NOT NULL THEN
    SELECT * INTO v_item
    FROM public.hesed_association_queue
    WHERE
      (p_item_id IS NOT NULL AND id = p_item_id)
      OR
      (p_item_id IS NULL AND (
        status IN ('queued','failed')
        OR (status = 'reviewing' AND claim_expires_at < now())
      ))
    ORDER BY
      CASE WHEN status = 'reviewing' AND claimed_by = auth.uid() THEN 0 ELSE 1 END,
      created_at ASC,
      id ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
  END IF;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_item.status = 'published' THEN
    RAISE EXCEPTION 'Ce document est déjà publié.' USING ERRCODE = '23505';
  END IF;

  IF v_item.status = 'reviewing'
     AND v_item.claimed_by IS DISTINCT FROM auth.uid()
     AND v_item.claim_expires_at > now() THEN
    RAISE EXCEPTION 'Ce document est déjà pris en charge.' USING ERRCODE = '55P03';
  END IF;

  UPDATE public.hesed_association_queue
  SET status = 'reviewing',
      claimed_by = auth.uid(),
      claimed_at = now(),
      claim_expires_at = now() + interval '45 minutes',
      last_error = NULL,
      updated_at = now()
  WHERE id = v_item.id
  RETURNING * INTO v_item;

  RETURN to_jsonb(v_item);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_release_association_item(
  p_item_id uuid,
  p_error text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_item public.hesed_association_queue%ROWTYPE;
  v_error text := nullif(left(btrim(coalesce(p_error,'')),1000),'');
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur requis.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.hesed_association_queue
  SET status = CASE WHEN v_error IS NULL THEN 'queued' ELSE 'failed' END,
      claimed_by = NULL,
      claimed_at = NULL,
      claim_expires_at = NULL,
      last_error = v_error,
      updated_at = now()
  WHERE id = p_item_id
    AND status = 'reviewing'
    AND claimed_by = auth.uid()
  RETURNING * INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document non pris en charge par cette session.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('id',v_item.id,'status',v_item.status,'last_error',v_item.last_error);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_publish_association_item(
  p_item_id uuid,
  p_targets jsonb,
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_item public.hesed_association_queue%ROWTYPE;
  v_meta jsonb := coalesce(p_metadata,'{}'::jsonb);
  v_first jsonb;
  v_node_name text;
  v_subject_name text;
  v_title text;
  v_level text;
  v_subject text;
  v_resource_type text;
  v_field text;
  v_document_id bigint;
  v_placement_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aurora_admin() THEN
    RAISE EXCEPTION 'Accès administrateur requis.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(v_meta) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Les métadonnées doivent être un objet JSON.' USING ERRCODE = '22023';
  END IF;
  IF p_targets IS NULL OR jsonb_typeof(p_targets) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_targets) < 1 OR jsonb_array_length(p_targets) > 50 THEN
    RAISE EXCEPTION 'Sélectionne entre 1 et 50 emplacements valides.' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p_notes,'')) > 1000 THEN
    RAISE EXCEPTION 'La note dépasse 1000 caractères.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item
  FROM public.hesed_association_queue
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document de la file Association introuvable.' USING ERRCODE = 'P0002';
  END IF;
  IF v_item.status = 'published' OR v_item.published_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'Ce document a déjà été publié.' USING ERRCODE = '23505';
  END IF;
  IF v_item.status <> 'reviewing'
     OR v_item.claimed_by IS DISTINCT FROM auth.uid()
     OR v_item.claim_expires_at <= now() THEN
    RAISE EXCEPTION 'Reprends le document dans la file Association avant de le publier.' USING ERRCODE = '42501';
  END IF;

  IF coalesce(v_meta->>'rights_confirmed','false') <> 'true' THEN
    RAISE EXCEPTION 'La confirmation des droits de publication est obligatoire.' USING ERRCODE = '42501';
  END IF;

  v_first := p_targets -> 0;
  BEGIN
    SELECT n.name,s.name
      INTO v_node_name,v_subject_name
    FROM public.aurore_pedagogical_nodes n
    JOIN public.aurore_pedagogical_node_subjects ns ON ns.node_id = n.id
    JOIN public.aurore_pedagogical_subjects s ON s.id = ns.subject_id
    WHERE n.id = nullif(v_first->>'node_id','')::uuid
      AND s.id = nullif(v_first->>'subject_id','')::uuid
      AND n.active = true AND s.active = true;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Le premier emplacement sélectionné est invalide.' USING ERRCODE = '22023';
  END;
  IF v_node_name IS NULL OR v_subject_name IS NULL THEN
    RAISE EXCEPTION 'Le premier couple emplacement/matière ne figure pas dans le catalogue actif.' USING ERRCODE = '22023';
  END IF;

  v_title := coalesce(nullif(btrim(v_meta->>'title'),''),v_item.filename);
  v_level := coalesce(nullif(btrim(v_meta->>'level'),''),v_node_name);
  v_subject := coalesce(nullif(btrim(v_meta->>'subject'),''),v_subject_name);
  v_resource_type := coalesce(nullif(btrim(v_meta->>'document_type'),''),nullif(btrim(v_first->>'resource_type'),''),'Document');
  v_field := CASE upper(btrim(coalesce(v_meta->>'field','')))
    WHEN 'A' THEN 'A' WHEN 'B' THEN 'B' WHEN 'C' THEN 'C' WHEN 'D' THEN 'D'
    WHEN 'E' THEN 'E' WHEN 'F' THEN 'F' WHEN 'F1' THEN 'F1' WHEN 'F2' THEN 'F2'
    WHEN 'F3' THEN 'F3' WHEN 'F4' THEN 'F4' WHEN 'G' THEN 'G' WHEN 'G1' THEN 'G1'
    WHEN 'G2' THEN 'G2' WHEN 'H' THEN 'H' ELSE NULL END;

  IF length(v_title) > 255 OR length(v_level) > 180 OR length(v_subject) > 180 THEN
    RAISE EXCEPTION 'Le titre, le niveau ou la matière dépasse la longueur autorisée.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public."Document" (
    "Titre","Niveau","Classe","Matière","Fichier_url","Auteur","Catégorie",
    "Publie","Genre","Filiere","Telechargement_autorise","Source","Droits_confirmes"
  ) VALUES (
    v_title,
    v_level,
    nullif(btrim(v_meta->>'class'),''),
    v_subject,
    v_item.file_url,
    nullif(btrim(v_meta->>'author'),''),
    coalesce(nullif(btrim(v_meta->>'category'),''),'Documents'),
    false,
    v_resource_type,
    v_field,
    coalesce((v_meta->>'download_allowed')::boolean,true),
    'Hesed — Association',
    true
  )
  RETURNING id INTO v_document_id;

  -- Le RPC canonique vérifie chaque paire (nœud, matière), le type de ressource,
  -- les doublons et le statut actif du catalogue avant toute insertion.
  v_placement_result := public.aurora_set_document_pedagogical_placements(
    v_document_id,p_targets,p_notes
  );

  -- Le PDF n'entre dans le catalogue public qu'après l'écriture complète des associations.
  UPDATE public."Document"
  SET "Publie" = true
  WHERE id = v_document_id;

  UPDATE public.hesed_association_queue
  SET status = 'published',
      published_document_id = v_document_id,
      published_at = now(),
      metadata = v_meta,
      claimed_by = NULL,
      claimed_at = NULL,
      claim_expires_at = NULL,
      last_error = NULL,
      updated_at = now()
  WHERE id = p_item_id;

  RETURN jsonb_build_object(
    'queue_item_id',p_item_id,
    'document_id',v_document_id,
    'title',v_title,
    'published',true,
    'placement_count',jsonb_array_length(v_placement_result->'placements')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.aurora_claim_next_association_item(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.aurora_release_association_item(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.aurora_publish_association_item(uuid,jsonb,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aurora_claim_next_association_item(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_release_association_item(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_publish_association_item(uuid,jsonb,jsonb,text) TO authenticated;
