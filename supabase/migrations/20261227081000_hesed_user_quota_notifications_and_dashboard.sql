-- Hesed Archives: quota visibility, consistent storage limits and user notifications.
-- Existing entitlement and notification ledgers are reused; no parallel quota table is introduced.

CREATE INDEX IF NOT EXISTS hesed_notifications_user_unread_created_idx
  ON public."Notifications"(user_id, created_at DESC)
  WHERE lue = false;

-- The profile usage RPC must return the same storage ceiling as the upload guard:
-- the highest active tier wins; paid storage is not added on top of the free tier.
CREATE OR REPLACE FUNCTION public.aurore_personal_storage_usage()
RETURNS TABLE(documents_count bigint, bytes_used bigint, storage_limit_bytes bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    COUNT(*)::bigint,
    COALESCE(SUM(d.taille_octets), 0)::bigint,
    GREATEST(
      1000000000::bigint,
      COALESCE((
        SELECT MAX(p.storage_bytes)::bigint
        FROM public.hesed_subscriptions s
        JOIN public.hesed_storage_plans p ON p.id = s.plan_id
        WHERE s.user_id = auth.uid()
          AND s.status = 'active'
          AND s.current_period_end > now()
          AND p.is_active = true
      ), 0)::bigint,
      COALESCE((
        SELECT MAX(e.quantity)::bigint
        FROM public.hesed_user_entitlements e
        WHERE e.user_id = auth.uid()
          AND e.entitlement_type = 'storage_bytes'
          AND e.status = 'active'
          AND e.valid_from <= now()
          AND (e.valid_until IS NULL OR e.valid_until > now())
      ), 0)::bigint
    )
  FROM public.documents_personnels_prives d
  WHERE d.user_id = auth.uid();
$function$;
REVOKE ALL ON FUNCTION public.aurore_personal_storage_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aurore_personal_storage_usage() TO authenticated;

-- Atomically charge one credit, preserve request idempotency, and persist a
-- user-specific notice containing the balance returned to the download Worker.
CREATE OR REPLACE FUNCTION public.hesed_consume_download_credit(
  p_document_id bigint,
  p_file_key text,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_document bigint;
  v_document_title text;
  v_entitlement public.hesed_user_entitlements%rowtype;
  v_previous public.hesed_download_consumptions%rowtype;
  v_remaining bigint;
  v_notification_id bigint;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='28000';
  END IF;
  IF p_document_id IS NULL OR length(coalesce(p_file_key,'')) < 1 OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'DOWNLOAD_REFERENCE_REQUIRED' USING ERRCODE='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text,0));

  SELECT * INTO v_previous
  FROM public.hesed_download_consumptions
  WHERE request_id = p_request_id
  FOR UPDATE;
  IF FOUND THEN
    IF v_previous.user_id <> v_user
       OR v_previous.document_id <> p_document_id
       OR v_previous.file_key <> p_file_key THEN
      RAISE EXCEPTION 'DOWNLOAD_REQUEST_ID_REUSED' USING ERRCODE='22023';
    END IF;

    SELECT COALESCE(SUM(e.quantity - (
      SELECT COUNT(*)::bigint
      FROM public.hesed_download_consumptions c
      WHERE c.entitlement_id = e.id
    )),0)::bigint
    INTO v_remaining
    FROM public.hesed_user_entitlements e
    WHERE e.user_id = v_user
      AND e.entitlement_type = 'download_credits'
      AND e.status = 'active'
      AND e.valid_from <= now()
      AND (e.valid_until IS NULL OR e.valid_until > now());

    RETURN jsonb_build_object('ok',true,'already_consumed',true,'remaining',v_remaining);
  END IF;

  SELECT d.id, COALESCE(NULLIF(btrim(d."Titre"),''),'Document')
  INTO v_document, v_document_title
  FROM public."Document" d
  WHERE d.id = p_document_id
    AND COALESCE(d."Telechargement_autorise",true) = true
    AND regexp_replace(split_part(COALESCE(d."Fichier_url",''),'?',1),'^.*/','') = p_file_key
  LIMIT 1;
  IF v_document IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_DOWNLOAD_NOT_ALLOWED' USING ERRCODE='42501';
  END IF;

  SELECT e.* INTO v_entitlement
  FROM public.hesed_user_entitlements e
  WHERE e.user_id = v_user
    AND e.entitlement_type = 'download_credits'
    AND e.status = 'active'
    AND e.valid_from <= now()
    AND (e.valid_until IS NULL OR e.valid_until > now())
    AND e.quantity > (
      SELECT COUNT(*)::bigint
      FROM public.hesed_download_consumptions c
      WHERE c.entitlement_id = e.id
    )
  ORDER BY e.valid_until ASC NULLS LAST, e.valid_from ASC, e.created_at ASC
  FOR UPDATE OF e
  LIMIT 1;

  IF v_entitlement.id IS NULL THEN
    RAISE EXCEPTION 'DOWNLOAD_CREDITS_EXHAUSTED' USING ERRCODE='P0001';
  END IF;

  INSERT INTO public.hesed_download_consumptions(request_id,user_id,entitlement_id,document_id,file_key)
  VALUES(p_request_id,v_user,v_entitlement.id,v_document,p_file_key);

  SELECT COALESCE(SUM(e.quantity - (
    SELECT COUNT(*)::bigint
    FROM public.hesed_download_consumptions c
    WHERE c.entitlement_id = e.id
  )),0)::bigint
  INTO v_remaining
  FROM public.hesed_user_entitlements e
  WHERE e.user_id = v_user
    AND e.entitlement_type = 'download_credits'
    AND e.status = 'active'
    AND e.valid_from <= now()
    AND (e.valid_until IS NULL OR e.valid_until > now());

  INSERT INTO public."Notifications"(user_id,titre_document,statut,message)
  VALUES(
    v_user,
    'Téléchargement',
    'information',
    format('Téléchargement de « %s » effectué. Il vous reste %s téléchargement(s).',
      left(coalesce(v_document_title,'Document'),160),
      v_remaining)
  )
  RETURNING id INTO v_notification_id;

  RETURN jsonb_build_object(
    'ok',true,
    'already_consumed',false,
    'remaining',v_remaining,
    'notification_id',v_notification_id
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_consume_download_credit(bigint,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hesed_consume_download_credit(bigint,text,uuid) TO authenticated, service_role;

-- Paid entitlements produce a durable notice for their owner only.
CREATE OR REPLACE FUNCTION private.hesed_notify_entitlement_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private'
AS $function$
DECLARE
  v_balance bigint := 0;
  v_limit bigint := 1000000000;
  v_expiry text := '';
  v_title text;
  v_message text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.entitlement_type = 'download_credits' THEN
      SELECT COALESCE(SUM(e.quantity - (
        SELECT COUNT(*)::bigint
        FROM public.hesed_download_consumptions c
        WHERE c.entitlement_id = e.id
      )),0)::bigint
      INTO v_balance
      FROM public.hesed_user_entitlements e
      WHERE e.user_id = NEW.user_id
        AND e.entitlement_type = 'download_credits'
        AND e.status = 'active'
        AND e.valid_from <= now()
        AND (e.valid_until IS NULL OR e.valid_until > now());
      v_title := 'Crédits de téléchargement';
      v_message := format('Votre pack a été activé : %s téléchargement(s) disponibles au total. Solde actuel : %s.',
        NEW.quantity, v_balance);
    ELSIF NEW.entitlement_type = 'storage_bytes' THEN
      SELECT GREATEST(
        1000000000::bigint,
        COALESCE((
          SELECT MAX(p.storage_bytes)::bigint
          FROM public.hesed_subscriptions s
          JOIN public.hesed_storage_plans p ON p.id = s.plan_id
          WHERE s.user_id = NEW.user_id
            AND s.status = 'active'
            AND s.current_period_end > now()
            AND p.is_active = true
        ),0)::bigint,
        COALESCE((
          SELECT MAX(e.quantity)::bigint
          FROM public.hesed_user_entitlements e
          WHERE e.user_id = NEW.user_id
            AND e.entitlement_type = 'storage_bytes'
            AND e.status = 'active'
            AND e.valid_from <= now()
            AND (e.valid_until IS NULL OR e.valid_until > now())
        ),0)::bigint
      )
      INTO v_limit;
      v_title := 'Stockage Hesed Cloud';
      v_expiry := CASE WHEN NEW.valid_until IS NULL THEN ' sans date d’expiration' ELSE ' jusqu’au ' || to_char(NEW.valid_until AT TIME ZONE 'UTC','DD/MM/YYYY') END;
      v_message := format('Votre quota de stockage Hesed est maintenant de %s%s.',
        pg_size_pretty(v_limit), v_expiry);
    ELSIF NEW.entitlement_type = 'ad_slot' THEN
      v_title := 'Espace publicitaire Hesed';
      v_message := 'Votre droit de réservation publicitaire a été activé. Vous pouvez préparer votre campagne depuis votre espace.';
    END IF;

    IF v_title IS NOT NULL THEN
      INSERT INTO public."Notifications"(user_id,titre_document,statut,message)
      VALUES(NEW.user_id,v_title,'information',v_message);
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status IN ('expired','revoked') THEN
      v_title := CASE NEW.entitlement_type
        WHEN 'download_credits' THEN 'Crédits de téléchargement'
        WHEN 'storage_bytes' THEN 'Stockage Hesed Cloud'
        ELSE 'Droits Hesed'
      END;
      v_message := CASE NEW.entitlement_type
        WHEN 'download_credits' THEN 'Un pack de téléchargements est arrivé à expiration ou a été révoqué. Consultez votre solde dans votre profil.'
        WHEN 'storage_bytes' THEN 'Un droit de stockage Hesed Cloud est arrivé à expiration ou a été révoqué. Votre quota actuel est recalculé automatiquement.'
        ELSE 'Un droit associé à votre compte Hesed est arrivé à expiration ou a été révoqué.'
      END;
      INSERT INTO public."Notifications"(user_id,titre_document,statut,message)
      VALUES(NEW.user_id,v_title,'information',v_message);
    ELSIF NEW.status = 'active' THEN
      v_title := CASE NEW.entitlement_type
        WHEN 'download_credits' THEN 'Crédits de téléchargement'
        WHEN 'storage_bytes' THEN 'Stockage Hesed Cloud'
        ELSE 'Droits Hesed'
      END;
      v_message := 'Un droit Hesed associé à votre compte vient d’être activé.';
      INSERT INTO public."Notifications"(user_id,titre_document,statut,message)
      VALUES(NEW.user_id,v_title,'information',v_message);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.hesed_notify_entitlement_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hesed_entitlement_notify_owner ON public.hesed_user_entitlements;
CREATE TRIGGER hesed_entitlement_notify_owner
AFTER INSERT OR UPDATE OF status ON public.hesed_user_entitlements
FOR EACH ROW EXECUTE FUNCTION private.hesed_notify_entitlement_change();

-- Notify a user when a paid storage subscription is activated, renewed, or stopped.
CREATE OR REPLACE FUNCTION private.hesed_notify_subscription_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private'
AS $function$
DECLARE
  v_message text;
BEGIN
  IF NEW.status = 'active'
     AND (OLD.status IS DISTINCT FROM 'active'
       OR NEW.current_period_end IS DISTINCT FROM OLD.current_period_end) THEN
    v_message := CASE
      WHEN OLD.status = 'active' THEN 'Votre abonnement Hesed Cloud a été renouvelé.'
      ELSE 'Votre abonnement Hesed Cloud est maintenant actif.'
    END;
    IF NEW.current_period_end IS NOT NULL THEN
      v_message := v_message || ' Prochaine échéance : ' || to_char(NEW.current_period_end AT TIME ZONE 'UTC','DD/MM/YYYY') || '.';
    END IF;
    INSERT INTO public."Notifications"(user_id,titre_document,statut,message)
    VALUES(NEW.user_id,'Abonnement Hesed Cloud','information',v_message);
  ELSIF NEW.status IN ('suspended','expired','cancelled')
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_message := CASE NEW.status
      WHEN 'suspended' THEN 'Votre abonnement Hesed Cloud est suspendu. Vérifiez son état depuis votre profil.'
      WHEN 'expired' THEN 'Votre abonnement Hesed Cloud a expiré. Votre espace est revenu au quota applicable à votre compte.'
      ELSE 'Votre abonnement Hesed Cloud a été annulé.'
    END;
    INSERT INTO public."Notifications"(user_id,titre_document,statut,message)
    VALUES(NEW.user_id,'Abonnement Hesed Cloud','information',v_message);
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.hesed_notify_subscription_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hesed_subscription_notify_owner ON public.hesed_subscriptions;
CREATE TRIGGER hesed_subscription_notify_owner
AFTER UPDATE OF status,current_period_end ON public.hesed_subscriptions
FOR EACH ROW EXECUTE FUNCTION private.hesed_notify_subscription_change();

-- Personal storage warnings are emitted only when a completed upload crosses
-- a threshold (80/90/100%), never on every subsequent upload above that mark.
CREATE OR REPLACE FUNCTION private.hesed_notify_personal_storage_threshold()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private'
AS $function$
DECLARE
  v_used bigint;
  v_before bigint;
  v_limit bigint;
  v_percent numeric;
  v_threshold integer;
  v_message text;
BEGIN
  IF COALESCE(NEW.upload_state,'complete') <> 'complete' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND COALESCE(OLD.upload_state,'') = 'complete' THEN RETURN NEW; END IF;

  SELECT GREATEST(
    1000000000::bigint,
    COALESCE((
      SELECT MAX(p.storage_bytes)::bigint
      FROM public.hesed_subscriptions s
      JOIN public.hesed_storage_plans p ON p.id = s.plan_id
      WHERE s.user_id = NEW.user_id
        AND s.status = 'active'
        AND s.current_period_end > now()
        AND p.is_active = true
    ),0)::bigint,
    COALESCE((
      SELECT MAX(e.quantity)::bigint
      FROM public.hesed_user_entitlements e
      WHERE e.user_id = NEW.user_id
        AND e.entitlement_type = 'storage_bytes'
        AND e.status = 'active'
        AND e.valid_from <= now()
        AND (e.valid_until IS NULL OR e.valid_until > now())
    ),0)::bigint
  )
  INTO v_limit;

  SELECT COALESCE(SUM(d.taille_octets),0)::bigint
  INTO v_used
  FROM public.documents_personnels_prives d
  WHERE d.user_id = NEW.user_id;

  v_before := GREATEST(0,v_used-COALESCE(NEW.taille_octets,0));
  v_percent := CASE WHEN v_limit > 0 THEN (v_used::numeric * 100 / v_limit::numeric) ELSE 0 END;

  FOREACH v_threshold IN ARRAY ARRAY[80,90,100] LOOP
    IF (v_before::numeric * 100) < (v_limit::numeric * v_threshold)
       AND (v_used::numeric * 100) >= (v_limit::numeric * v_threshold) THEN
      v_message := CASE v_threshold
        WHEN 80 THEN format('Votre espace de stockage Hesed est utilisé à 80 %% (%s sur %s).',pg_size_pretty(v_used),pg_size_pretty(v_limit))
        WHEN 90 THEN format('Attention : votre espace de stockage Hesed est utilisé à 90 %% (%s sur %s). Pensez à libérer de l’espace.',pg_size_pretty(v_used),pg_size_pretty(v_limit))
        ELSE format('Votre espace de stockage Hesed a atteint sa limite (%s sur %s). Supprimez des fichiers ou augmentez votre quota.',pg_size_pretty(v_used),pg_size_pretty(v_limit))
      END;
      INSERT INTO public."Notifications"(user_id,titre_document,statut,message)
      VALUES(NEW.user_id,'Stockage presque plein','information',v_message);
    END IF;
  END LOOP;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.hesed_notify_personal_storage_threshold() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hesed_personal_storage_threshold_notice ON public.documents_personnels_prives;
CREATE TRIGGER hesed_personal_storage_threshold_notice
AFTER INSERT OR UPDATE OF upload_state ON public.documents_personnels_prives
FOR EACH ROW EXECUTE FUNCTION private.hesed_notify_personal_storage_threshold();
