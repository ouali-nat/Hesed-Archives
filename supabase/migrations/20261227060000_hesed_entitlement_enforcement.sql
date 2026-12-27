-- Hesed: enforce actual personal uploads, consumable download credits,
-- paid advertising campaigns and a store-specific SasPay lifecycle.

-- Personal files: server-created reservations bind one R2 key to one account,
-- declared size and MIME type. The R2 Worker verifies the real byte count.
ALTER TABLE public.documents_personnels_prives
  ADD COLUMN IF NOT EXISTS r2_object_key text,
  ADD COLUMN IF NOT EXISTS upload_request_id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS upload_state text NOT NULL DEFAULT 'complete',
  ADD COLUMN IF NOT EXISTS upload_expires_at timestamptz;

UPDATE public.documents_personnels_prives
SET r2_object_key = regexp_replace(split_part(fichier_url, '?', 1), '^.*/', '')
WHERE r2_object_key IS NULL AND fichier_url IS NOT NULL;

UPDATE public.documents_personnels_prives
SET upload_state = 'complete', upload_expires_at = NULL
WHERE upload_state IS NULL;

ALTER TABLE public.documents_personnels_prives
  DROP CONSTRAINT IF EXISTS documents_personnels_prives_upload_state_check;
ALTER TABLE public.documents_personnels_prives
  ADD CONSTRAINT documents_personnels_prives_upload_state_check
  CHECK (upload_state IN ('pending','complete'));

CREATE UNIQUE INDEX IF NOT EXISTS documents_personnels_prives_r2_object_key_uidx
  ON public.documents_personnels_prives(r2_object_key)
  WHERE r2_object_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS documents_personnels_prives_user_request_uidx
  ON public.documents_personnels_prives(user_id, upload_request_id)
  WHERE upload_request_id IS NOT NULL;

-- Storage entitlements represent the resulting total storage tier, not bytes
-- stacked on top of the free quota. The highest active tier wins.
CREATE OR REPLACE FUNCTION public.aurore_personal_storage_usage()
RETURNS TABLE(documents_count bigint, bytes_used bigint, storage_limit_bytes bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    COUNT(*)::bigint,
    COALESCE(SUM(d.taille_octets), 0)::bigint,
    GREATEST(
      1000000000::bigint,
      COALESCE((
        SELECT p.storage_bytes
        FROM public.hesed_subscriptions s
        JOIN public.hesed_storage_plans p ON p.id = s.plan_id
        WHERE s.user_id = auth.uid()
          AND s.status = 'active'
          AND s.current_period_end > now()
          AND p.is_active = true
        ORDER BY p.storage_bytes DESC, s.current_period_end DESC
        LIMIT 1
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

CREATE OR REPLACE FUNCTION private.eneles_guard_personal_storage_quota()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private'
AS $function$
DECLARE
  current_bytes bigint;
  current_limit bigint;
  entitlement_limit bigint;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.taille_octets IS DISTINCT FROM OLD.taille_octets
       OR NEW.r2_object_key IS DISTINCT FROM OLD.r2_object_key THEN
      RAISE EXCEPTION 'La taille, le propriétaire et la clé R2 du fichier sont immuables.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.taille_octets IS NULL OR NEW.taille_octets <= 0 OR NEW.taille_octets > 104857600 THEN
    RAISE EXCEPTION 'TAILLE_FICHIER_INVALIDE' USING ERRCODE = '22023';
  END IF;
  IF NEW.type_fichier NOT IN ('application/pdf','image/jpeg','image/png','image/webp') THEN
    RAISE EXCEPTION 'TYPE_FICHIER_NON_AUTORISE' USING ERRCODE = '22023';
  END IF;
  IF NEW.r2_object_key IS NOT NULL
     AND NEW.r2_object_key NOT LIKE ('perso_' || NEW.user_id::text || '_%') THEN
    RAISE EXCEPTION 'CLE_R2_PERSONNELLE_INVALIDE' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 0));

  SELECT p.storage_bytes INTO current_limit
  FROM public.hesed_subscriptions s
  JOIN public.hesed_storage_plans p ON p.id = s.plan_id
  WHERE s.user_id = NEW.user_id
    AND s.status = 'active'
    AND s.current_period_end > now()
    AND p.is_active = true
  ORDER BY p.storage_bytes DESC, s.current_period_end DESC
  LIMIT 1;

  SELECT COALESCE(MAX(e.quantity), 0)::bigint INTO entitlement_limit
  FROM public.hesed_user_entitlements e
  WHERE e.user_id = NEW.user_id
    AND e.entitlement_type = 'storage_bytes'
    AND e.status = 'active'
    AND e.valid_from <= now()
    AND (e.valid_until IS NULL OR e.valid_until > now());

  current_limit := GREATEST(1000000000::bigint, COALESCE(current_limit,0), COALESCE(entitlement_limit,0));

  SELECT COALESCE(SUM(d.taille_octets),0)::bigint INTO current_bytes
  FROM public.documents_personnels_prives d
  WHERE d.user_id = NEW.user_id;

  IF current_bytes + NEW.taille_octets > current_limit THEN
    RAISE EXCEPTION 'QUOTA_STOCKAGE_DEPASSE' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

-- A server-side reservation must be completed by the Worker or expire.
CREATE OR REPLACE FUNCTION public.hesed_expire_stale_personal_upload_reservations()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE v_count integer;
BEGIN
  DELETE FROM public.documents_personnels_prives
  WHERE upload_state = 'pending'
    AND upload_expires_at IS NOT NULL
    AND upload_expires_at <= now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_expire_stale_personal_upload_reservations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_expire_stale_personal_upload_reservations() TO service_role;

-- Transactional credit ledger. A single transaction lock per account prevents
-- two simultaneous requests from spending the final credit twice.
CREATE TABLE IF NOT EXISTS public.hesed_download_consumptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entitlement_id uuid NOT NULL REFERENCES public.hesed_user_entitlements(id) ON DELETE RESTRICT,
  document_id bigint NOT NULL REFERENCES public."Document"(id) ON DELETE RESTRICT,
  file_key text NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hesed_download_consumptions_user_idx
  ON public.hesed_download_consumptions(user_id, consumed_at DESC);
CREATE INDEX IF NOT EXISTS hesed_download_consumptions_entitlement_idx
  ON public.hesed_download_consumptions(entitlement_id, consumed_at);
ALTER TABLE public.hesed_download_consumptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hesed_download_consumptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.hesed_download_consumptions TO service_role;

CREATE OR REPLACE FUNCTION public.hesed_consume_download_credit(
  p_document_id bigint,
  p_file_key text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_document bigint;
  v_entitlement public.hesed_user_entitlements%rowtype;
  v_remaining bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000'; END IF;
  IF p_document_id IS NULL OR length(coalesce(p_file_key,'')) < 1 THEN
    RAISE EXCEPTION 'DOCUMENT_REFERENCE_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT d.id INTO v_document
  FROM public."Document" d
  WHERE d.id = p_document_id
    AND COALESCE(d."Telechargement_autorise", true) = true
    AND regexp_replace(split_part(COALESCE(d."Fichier_url",''), '?', 1), '^.*/', '') = p_file_key
  LIMIT 1;
  IF v_document IS NULL THEN RAISE EXCEPTION 'DOCUMENT_DOWNLOAD_NOT_ALLOWED' USING ERRCODE = '42501'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text, 0));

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
    RAISE EXCEPTION 'DOWNLOAD_CREDITS_EXHAUSTED' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.hesed_download_consumptions(request_id,user_id,entitlement_id,document_id,file_key)
  VALUES (gen_random_uuid(),v_user,v_entitlement.id,v_document,p_file_key);

  SELECT COALESCE(SUM(e.quantity - (
    SELECT COUNT(*)::bigint FROM public.hesed_download_consumptions c WHERE c.entitlement_id=e.id
  )),0)::bigint INTO v_remaining
  FROM public.hesed_user_entitlements e
  WHERE e.user_id=v_user
    AND e.entitlement_type='download_credits'
    AND e.status='active'
    AND e.valid_from<=now()
    AND (e.valid_until IS NULL OR e.valid_until>now());

  RETURN jsonb_build_object('ok',true,'document_id',v_document,'remaining',v_remaining);
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_consume_download_credit(bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hesed_consume_download_credit(bigint,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hesed_download_credit_balance()
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
  SELECT COALESCE(SUM(e.quantity - (
    SELECT COUNT(*)::bigint FROM public.hesed_download_consumptions c WHERE c.entitlement_id=e.id
  )),0)::bigint
  FROM public.hesed_user_entitlements e
  WHERE e.user_id=auth.uid()
    AND e.entitlement_type='download_credits'
    AND e.status='active'
    AND e.valid_from<=now()
    AND (e.valid_until IS NULL OR e.valid_until>now());
$function$;
REVOKE ALL ON FUNCTION public.hesed_download_credit_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hesed_download_credit_balance() TO authenticated;

-- The existing payment ledger is extended to support store orders as well as
-- legacy storage subscriptions. plan_id remains populated for legacy payments.
ALTER TABLE public.hesed_payment_transactions
  ALTER COLUMN plan_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS store_order_id uuid REFERENCES public.hesed_store_orders(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS hesed_payment_transactions_store_order_uidx
  ON public.hesed_payment_transactions(store_order_id)
  WHERE store_order_id IS NOT NULL;

-- Paid advertising campaigns are owned, reviewed and time-bounded. Existing
-- admin-created Publicites are left untouched.
CREATE TABLE IF NOT EXISTS public.hesed_ad_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entitlement_id uuid NOT NULL REFERENCES public.hesed_user_entitlements(id) ON DELETE RESTRICT,
  position text NOT NULL CHECK (position IN ('top','bottom')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 100),
  image_url text NOT NULL,
  target_url text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','approved','rejected','expired')),
  starts_at timestamptz,
  ends_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hesed_ad_campaign_dates CHECK (
    (status NOT IN ('approved','expired') OR (starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at))
  )
);
CREATE INDEX IF NOT EXISTS hesed_ad_campaigns_public_idx
  ON public.hesed_ad_campaigns(position,status,starts_at,ends_at);
CREATE INDEX IF NOT EXISTS hesed_ad_campaigns_owner_idx
  ON public.hesed_ad_campaigns(owner_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS hesed_ad_campaigns_one_active_per_entitlement
  ON public.hesed_ad_campaigns(entitlement_id)
  WHERE status='approved';

ALTER TABLE public.hesed_ad_campaigns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hesed_ad_campaigns_owner_read ON public.hesed_ad_campaigns;
CREATE POLICY hesed_ad_campaigns_owner_read ON public.hesed_ad_campaigns
  FOR SELECT TO authenticated USING (owner_id=(SELECT auth.uid()));
DROP POLICY IF EXISTS hesed_ad_campaigns_public_read ON public.hesed_ad_campaigns;
CREATE POLICY hesed_ad_campaigns_public_read ON public.hesed_ad_campaigns
  FOR SELECT TO anon,authenticated
  USING (status='approved' AND starts_at<=now() AND ends_at>now());
REVOKE ALL ON public.hesed_ad_campaigns FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.hesed_ad_campaigns TO anon,authenticated;
GRANT ALL ON public.hesed_ad_campaigns TO service_role;

CREATE OR REPLACE FUNCTION public.hesed_review_ad_campaign(
  p_campaign_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_campaign public.hesed_ad_campaigns%rowtype;
  v_entitlement public.hesed_user_entitlements%rowtype;
  v_days integer;
  v_end timestamptz;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'INVALID_DECISION' USING ERRCODE='22023'; END IF;

  SELECT * INTO v_campaign FROM public.hesed_ad_campaigns
  WHERE id=p_campaign_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CAMPAIGN_NOT_FOUND'; END IF;
  IF p_decision='rejected' THEN
    UPDATE public.hesed_ad_campaigns SET status='rejected',reviewed_by=auth.uid(),
      reviewed_at=now(),review_note=left(coalesce(p_note,''),1000),updated_at=now()
    WHERE id=p_campaign_id;
    RETURN jsonb_build_object('ok',true,'status','rejected');
  END IF;

  SELECT * INTO v_entitlement FROM public.hesed_user_entitlements
  WHERE id=v_campaign.entitlement_id AND user_id=v_campaign.owner_id
    AND entitlement_type='ad_slot' AND status='active'
    AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now())
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AD_ENTITLEMENT_INACTIVE'; END IF;
  IF v_entitlement.metadata->>'ad_position' IS DISTINCT FROM v_campaign.position THEN
    RAISE EXCEPTION 'AD_POSITION_MISMATCH';
  END IF;
  v_days := NULLIF(v_entitlement.metadata->>'duration_days','')::integer;
  v_end := COALESCE(v_entitlement.valid_until, CASE WHEN v_days>0 THEN now()+make_interval(days=>v_days) END);
  IF v_end IS NULL OR v_end<=now() THEN RAISE EXCEPTION 'AD_DURATION_REQUIRED'; END IF;

  UPDATE public.hesed_ad_campaigns SET status='approved',starts_at=now(),ends_at=v_end,
    reviewed_by=auth.uid(),reviewed_at=now(),review_note=left(coalesce(p_note,''),1000),updated_at=now()
  WHERE id=p_campaign_id;
  RETURN jsonb_build_object('ok',true,'status','approved','ends_at',v_end);
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_review_ad_campaign(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hesed_review_ad_campaign(uuid,text,text) TO authenticated;

-- Atomically mark a store payment successful and grant all entitlements once.
CREATE OR REPLACE FUNCTION public.hesed_apply_store_payment(
  p_payment_id uuid,
  p_provider_reference text,
  p_paid_at timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_payment public.hesed_payment_transactions%rowtype;
  v_order public.hesed_store_orders%rowtype;
  v_snapshot jsonb;
  v_valid_until timestamptz;
  v_duration integer;
  v_storage bigint;
  v_downloads bigint;
  v_position text;
  v_paid_at timestamptz := COALESCE(p_paid_at,now());
  v_created integer := 0;
BEGIN
  SELECT * INTO v_payment FROM public.hesed_payment_transactions
  WHERE id=p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_payment.store_order_id IS NULL THEN RAISE EXCEPTION 'STORE_PAYMENT_NOT_FOUND'; END IF;
  IF COALESCE(p_provider_reference,'')='' OR v_payment.provider_reference IS DISTINCT FROM p_provider_reference THEN
    RAISE EXCEPTION 'PROVIDER_REFERENCE_MISMATCH';
  END IF;

  SELECT * INTO v_order FROM public.hesed_store_orders
  WHERE id=v_payment.store_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id<>v_payment.user_id THEN RAISE EXCEPTION 'STORE_ORDER_NOT_FOUND'; END IF;
  IF v_order.status='fulfilled' AND v_payment.status='succeeded' THEN
    RETURN jsonb_build_object('ok',true,'already_applied',true,'order_id',v_order.id);
  END IF;
  IF v_payment.status NOT IN ('pending','processing','succeeded') THEN RAISE EXCEPTION 'PAYMENT_NOT_PAYABLE'; END IF;
  IF v_order.amount_minor IS NULL OR v_order.amount_minor<=0
     OR v_payment.amount_minor<>v_order.amount_minor
     OR v_payment.currency<>v_order.currency THEN
    RAISE EXCEPTION 'PAYMENT_ORDER_AMOUNT_MISMATCH';
  END IF;

  v_snapshot:=v_order.offer_snapshot;
  v_duration:=NULLIF(v_snapshot->>'duration_days','')::integer;
  v_storage:=NULLIF(v_snapshot->>'storage_bytes','')::bigint;
  v_downloads:=NULLIF(v_snapshot->>'download_credits','')::bigint;
  v_position:=NULLIF(v_snapshot->>'ad_position','');

  IF v_storage IS NOT NULL AND v_storage>0 THEN
    v_valid_until:=CASE
      WHEN v_snapshot->>'billing_interval'='month' THEN v_paid_at+interval '1 month'
      WHEN v_duration>0 THEN v_paid_at+make_interval(days=>v_duration)
      ELSE NULL END;
    INSERT INTO public.hesed_user_entitlements(user_id,source_order_id,entitlement_type,quantity,valid_from,valid_until,metadata)
    VALUES(v_order.user_id,v_order.id,'storage_bytes',v_storage,v_paid_at,v_valid_until,
      jsonb_build_object('offer_code',v_snapshot->>'code','category','storage','billing_interval',v_snapshot->>'billing_interval'))
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_created = ROW_COUNT;
  END IF;

  IF v_downloads IS NOT NULL AND v_downloads>0 THEN
    v_valid_until:=CASE WHEN v_duration>0 THEN v_paid_at+make_interval(days=>v_duration) ELSE NULL END;
    INSERT INTO public.hesed_user_entitlements(user_id,source_order_id,entitlement_type,quantity,valid_from,valid_until,metadata)
    VALUES(v_order.user_id,v_order.id,'download_credits',v_downloads,v_paid_at,v_valid_until,
      jsonb_build_object('offer_code',v_snapshot->>'code','category',v_snapshot->>'category'))
    ON CONFLICT DO NOTHING;
  END IF;

  IF v_position IS NOT NULL THEN
    IF v_duration IS NULL OR v_duration<=0 THEN RAISE EXCEPTION 'AD_DURATION_REQUIRED'; END IF;
    v_valid_until:=v_paid_at+make_interval(days=>v_duration);
    INSERT INTO public.hesed_user_entitlements(user_id,source_order_id,entitlement_type,quantity,valid_from,valid_until,metadata)
    VALUES(v_order.user_id,v_order.id,'ad_slot',1,v_paid_at,v_valid_until,
      jsonb_build_object('offer_code',v_snapshot->>'code','category','advertising','ad_position',v_position,'duration_days',v_duration))
    ON CONFLICT DO NOTHING;
  END IF;

  IF v_storage IS NULL AND v_downloads IS NULL AND v_position IS NULL THEN
    RAISE EXCEPTION 'OFFER_HAS_NO_ENTITLEMENT';
  END IF;

  UPDATE public.hesed_payment_transactions SET status='succeeded',
    paid_at=v_paid_at,updated_at=now()
  WHERE id=v_payment.id;
  UPDATE public.hesed_store_orders SET status='fulfilled',
    payment_transaction_id=v_payment.id,updated_at=now()
  WHERE id=v_order.id;

  RETURN jsonb_build_object('ok',true,'already_applied',false,'order_id',v_order.id);
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_apply_store_payment(uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_apply_store_payment(uuid,text,timestamptz) TO service_role;
