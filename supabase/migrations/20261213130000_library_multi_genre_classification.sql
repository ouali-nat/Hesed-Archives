-- Multi-genre classification for Library books (separate from pedagogical placements).
CREATE TABLE IF NOT EXISTS public.aurore_document_library_genres (
  document_id bigint NOT NULL REFERENCES public."Document"(id) ON DELETE CASCADE,
  genre_id uuid NOT NULL REFERENCES public.aurore_library_genres(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public."Profils"(id) ON DELETE SET NULL,
  PRIMARY KEY (document_id, genre_id)
);
CREATE INDEX IF NOT EXISTS aurore_document_library_genres_genre_idx
  ON public.aurore_document_library_genres(genre_id, document_id);

ALTER TABLE public.aurore_document_library_genres ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.aurore_document_library_genres FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.aurore_document_library_genres TO anon, authenticated;

DROP POLICY IF EXISTS "Public read genres for published library books" ON public.aurore_document_library_genres;
CREATE POLICY "Public read genres for published library books"
  ON public.aurore_document_library_genres FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public."Document" d
      WHERE d.id = document_id
        AND d."Catégorie" = 'Livres'
        AND coalesce(d."Publie", false) = true
    )
  );

-- Backfill existing scalar genres. Existing rows are preserved and remain the compatibility source.
INSERT INTO public.aurore_document_library_genres(document_id, genre_id)
SELECT d.id, g.id
FROM public."Document" d
JOIN public.aurore_library_genres g
  ON lower(btrim(g.name)) = lower(btrim(d."Genre"))
WHERE d."Catégorie" = 'Livres'
  AND nullif(btrim(coalesce(d."Genre",'')),'') IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.aurora_list_published_library_books(p_genre_slug text)
RETURNS SETOF public."Document"
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT DISTINCT d.*
  FROM public."Document" d
  JOIN public.aurore_library_genres g
    ON g.slug = p_genre_slug AND g.active = true
  WHERE d."Catégorie" = 'Livres'
    AND coalesce(d."Publie",false) = true
    AND (
      EXISTS (
        SELECT 1 FROM public.aurore_document_library_genres x
        WHERE x.document_id = d.id AND x.genre_id = g.id
      )
      OR (
        NOT EXISTS (
          SELECT 1 FROM public.aurore_document_library_genres x
          WHERE x.document_id = d.id
        )
        AND lower(btrim(coalesce(d."Genre",''))) = lower(btrim(g.name))
      )
    )
  ORDER BY d.id DESC;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_count_published_library_books()
RETURNS TABLE(genre_slug text, genre_name text, book_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT g.slug, g.name, count(DISTINCT d.id)::bigint
  FROM public.aurore_library_genres g
  LEFT JOIN public."Document" d
    ON d."Catégorie" = 'Livres'
   AND coalesce(d."Publie",false) = true
   AND (
     EXISTS (
       SELECT 1 FROM public.aurore_document_library_genres x
       WHERE x.document_id = d.id AND x.genre_id = g.id
     )
     OR (
       NOT EXISTS (
         SELECT 1 FROM public.aurore_document_library_genres x
         WHERE x.document_id = d.id
       )
       AND lower(btrim(coalesce(d."Genre",''))) = lower(btrim(g.name))
     )
   )
  WHERE g.active = true
  GROUP BY g.id,g.slug,g.name,g.sort_order
  ORDER BY g.sort_order,g.name;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_get_document_library_genres(p_document_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_document public."Document"%ROWTYPE;
  v_genres jsonb;
BEGIN
  IF NOT private.is_aurora_admin() THEN RAISE EXCEPTION 'Accès administrateur requis'; END IF;
  SELECT * INTO v_document FROM public."Document" WHERE id = p_document_id;
  IF NOT FOUND OR v_document."Catégorie" IS DISTINCT FROM 'Livres' THEN
    RAISE EXCEPTION 'Livre Hesed introuvable';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',g.id,'name',g.name,'slug',g.slug,'sort_order',g.sort_order
  ) ORDER BY g.sort_order,g.name),'[]'::jsonb)
  INTO v_genres
  FROM public.aurore_document_library_genres x
  JOIN public.aurore_library_genres g ON g.id=x.genre_id
  WHERE x.document_id=p_document_id;

  IF jsonb_array_length(v_genres)=0 AND nullif(btrim(coalesce(v_document."Genre",'')),'') IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',g.id,'name',g.name,'slug',g.slug,'sort_order',g.sort_order
    ) ORDER BY g.sort_order,g.name),'[]'::jsonb)
    INTO v_genres
    FROM public.aurore_library_genres g
    WHERE lower(btrim(g.name))=lower(btrim(v_document."Genre")) AND g.active=true;
  END IF;

  RETURN jsonb_build_object('document_id',p_document_id,'genres',v_genres);
END;
$function$;

CREATE OR REPLACE FUNCTION public.aurora_set_document_library_genres(
  p_document_id bigint,
  p_genre_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'pg_catalog','public','private','auth','pg_temp'
AS $function$
DECLARE
  v_document public."Document"%ROWTYPE;
  v_count integer;
  v_primary text;
  v_result jsonb;
BEGIN
  IF NOT private.is_aurora_admin() THEN RAISE EXCEPTION 'Accès administrateur requis'; END IF;
  SELECT * INTO v_document FROM public."Document" WHERE id=p_document_id FOR UPDATE;
  IF NOT FOUND OR v_document."Catégorie" <> 'Livres' THEN
    RAISE EXCEPTION 'Livre Hesed introuvable';
  END IF;

  SELECT count(DISTINCT x)::integer INTO v_count
  FROM unnest(coalesce(p_genre_ids,ARRAY[]::uuid[])) x;
  IF v_count > 20 THEN RAISE EXCEPTION 'Maximum 20 genres par livre.'; END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(coalesce(p_genre_ids,ARRAY[]::uuid[])) x
    LEFT JOIN public.aurore_library_genres g ON g.id=x AND g.active=true
    WHERE g.id IS NULL
  ) THEN RAISE EXCEPTION 'Un ou plusieurs genres sont inconnus ou désactivés.'; END IF;

  DELETE FROM public.aurore_document_library_genres WHERE document_id=p_document_id;
  INSERT INTO public.aurore_document_library_genres(document_id,genre_id,created_by)
  SELECT p_document_id,g.id,auth.uid()
  FROM public.aurore_library_genres g
  WHERE g.id = ANY(coalesce(p_genre_ids,ARRAY[]::uuid[]))
  ORDER BY g.sort_order,g.name
  ON CONFLICT DO NOTHING;

  SELECT g.name INTO v_primary
  FROM public.aurore_library_genres g
  WHERE g.id = ANY(coalesce(p_genre_ids,ARRAY[]::uuid[])) AND g.active=true
  ORDER BY g.sort_order,g.name LIMIT 1;

  -- Keep the legacy scalar field synchronized with the first selected genre.
  UPDATE public."Document" SET "Genre"=v_primary WHERE id=p_document_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',g.id,'name',g.name,'slug',g.slug,'sort_order',g.sort_order
  ) ORDER BY g.sort_order,g.name),'[]'::jsonb)
  INTO v_result
  FROM public.aurore_document_library_genres x
  JOIN public.aurore_library_genres g ON g.id=x.genre_id
  WHERE x.document_id=p_document_id;

  RETURN jsonb_build_object('document_id',p_document_id,'genres',v_result,'legacy_genre',v_primary);
END;
$function$;

REVOKE ALL ON FUNCTION public.aurora_list_published_library_books(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.aurora_count_published_library_books() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.aurora_get_document_library_genres(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.aurora_set_document_library_genres(bigint,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aurora_list_published_library_books(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_count_published_library_books() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_get_document_library_genres(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.aurora_set_document_library_genres(bigint,uuid[]) TO authenticated;
