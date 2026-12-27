-- Active, server-issued storage entitlements participate in quota display and upload enforcement.
CREATE OR REPLACE FUNCTION public.aurore_personal_storage_usage()
RETURNS TABLE(documents_count bigint, bytes_used bigint, storage_limit_bytes bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    COUNT(*)::bigint,
    COALESCE(SUM(d.taille_octets), 0)::bigint,
    (
      COALESCE((
        SELECT p.storage_bytes
        FROM public.hesed_subscriptions s
        JOIN public.hesed_storage_plans p ON p.id = s.plan_id
        WHERE s.user_id = auth.uid() AND s.status = 'active'
          AND s.current_period_end > now() AND p.is_active = true
        ORDER BY s.current_period_end DESC, s.updated_at DESC LIMIT 1
      ), 1000000000)::bigint
      +
      COALESCE((
        SELECT SUM(e.quantity)::bigint
        FROM public.hesed_user_entitlements e
        WHERE e.user_id = auth.uid() AND e.entitlement_type = 'storage_bytes'
          AND e.status = 'active' AND e.valid_from <= now()
          AND (e.valid_until IS NULL OR e.valid_until > now())
      ), 0)::bigint
    )::bigint
  FROM public.documents_personnels_prives AS d
  WHERE d.user_id = auth.uid();
$function$;

CREATE OR REPLACE FUNCTION private.eneles_guard_personal_storage_quota()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  current_bytes bigint;
  current_limit bigint;
  entitlement_bytes bigint;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.taille_octets IS DISTINCT FROM OLD.taille_octets THEN
      RAISE EXCEPTION 'La taille et le propriétaire du fichier sont immuables.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 0));

  SELECT p.storage_bytes INTO current_limit
  FROM public.hesed_subscriptions s
  JOIN public.hesed_storage_plans p ON p.id = s.plan_id
  WHERE s.user_id = NEW.user_id AND s.status = 'active'
    AND s.current_period_end > now() AND p.is_active = true
  ORDER BY s.current_period_end DESC, s.updated_at DESC
  LIMIT 1;

  current_limit := COALESCE(current_limit, 1000000000);

  SELECT COALESCE(SUM(e.quantity), 0)::bigint INTO entitlement_bytes
  FROM public.hesed_user_entitlements e
  WHERE e.user_id = NEW.user_id AND e.entitlement_type = 'storage_bytes'
    AND e.status = 'active' AND e.valid_from <= now()
    AND (e.valid_until IS NULL OR e.valid_until > now());

  current_limit := current_limit + COALESCE(entitlement_bytes, 0);

  SELECT COALESCE(SUM(d.taille_octets), 0)::bigint INTO current_bytes
  FROM public.documents_personnels_prives AS d WHERE d.user_id = NEW.user_id;

  IF current_bytes + COALESCE(NEW.taille_octets, 0) > current_limit THEN
    RAISE EXCEPTION 'QUOTA_STOCKAGE_DEPASSE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE INDEX IF NOT EXISTS hesed_user_entitlements_storage_lookup_idx
  ON public.hesed_user_entitlements(user_id, entitlement_type, status, valid_until);
