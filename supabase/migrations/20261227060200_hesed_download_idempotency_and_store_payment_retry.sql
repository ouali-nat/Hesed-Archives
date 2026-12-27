-- Correct retry handling and idempotent one-credit-per-download enforcement.

DROP INDEX IF EXISTS public.hesed_payment_transactions_store_order_uidx;
CREATE INDEX IF NOT EXISTS hesed_payment_transactions_store_order_history_idx
  ON public.hesed_payment_transactions(store_order_id,status,created_at DESC)
  WHERE store_order_id IS NOT NULL;

REVOKE ALL ON FUNCTION public.hesed_consume_download_credit(bigint,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.hesed_consume_download_credit(
  p_document_id bigint,
  p_file_key text,
  p_request_id uuid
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
  v_previous public.hesed_download_consumptions%rowtype;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='28000'; END IF;
  IF p_document_id IS NULL OR length(coalesce(p_file_key,''))<1 OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'DOWNLOAD_REFERENCE_REQUIRED' USING ERRCODE='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text,0));

  SELECT * INTO v_previous FROM public.hesed_download_consumptions
  WHERE request_id=p_request_id FOR UPDATE;
  IF FOUND THEN
    IF v_previous.user_id<>v_user OR v_previous.document_id<>p_document_id OR v_previous.file_key<>p_file_key THEN
      RAISE EXCEPTION 'DOWNLOAD_REQUEST_ID_REUSED' USING ERRCODE='22023';
    END IF;
    SELECT COALESCE(SUM(e.quantity-(
      SELECT COUNT(*)::bigint FROM public.hesed_download_consumptions c WHERE c.entitlement_id=e.id
    )),0)::bigint INTO v_remaining
    FROM public.hesed_user_entitlements e
    WHERE e.user_id=v_user AND e.entitlement_type='download_credits' AND e.status='active'
      AND e.valid_from<=now() AND (e.valid_until IS NULL OR e.valid_until>now());
    RETURN jsonb_build_object('ok',true,'already_consumed',true,'remaining',v_remaining);
  END IF;

  SELECT d.id INTO v_document FROM public."Document" d
  WHERE d.id=p_document_id AND COALESCE(d."Telechargement_autorise",true)=true
    AND regexp_replace(split_part(COALESCE(d."Fichier_url",''),'?',1),'^.*/','')=p_file_key
  LIMIT 1;
  IF v_document IS NULL THEN RAISE EXCEPTION 'DOCUMENT_DOWNLOAD_NOT_ALLOWED' USING ERRCODE='42501'; END IF;

  SELECT e.* INTO v_entitlement FROM public.hesed_user_entitlements e
  WHERE e.user_id=v_user AND e.entitlement_type='download_credits'
    AND e.status='active' AND e.valid_from<=now()
    AND (e.valid_until IS NULL OR e.valid_until>now())
    AND e.quantity>(
      SELECT COUNT(*)::bigint FROM public.hesed_download_consumptions c WHERE c.entitlement_id=e.id
    )
  ORDER BY e.valid_until ASC NULLS LAST,e.valid_from ASC,e.created_at ASC
  FOR UPDATE OF e LIMIT 1;

  IF v_entitlement.id IS NULL THEN RAISE EXCEPTION 'DOWNLOAD_CREDITS_EXHAUSTED' USING ERRCODE='P0001'; END IF;

  INSERT INTO public.hesed_download_consumptions(request_id,user_id,entitlement_id,document_id,file_key)
  VALUES(p_request_id,v_user,v_entitlement.id,v_document,p_file_key);

  SELECT COALESCE(SUM(e.quantity-(
    SELECT COUNT(*)::bigint FROM public.hesed_download_consumptions c WHERE c.entitlement_id=e.id
  )),0)::bigint INTO v_remaining
  FROM public.hesed_user_entitlements e
  WHERE e.user_id=v_user AND e.entitlement_type='download_credits' AND e.status='active'
    AND e.valid_from<=now() AND (e.valid_until IS NULL OR e.valid_until>now());
  RETURN jsonb_build_object('ok',true,'already_consumed',false,'remaining',v_remaining);
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_consume_download_credit(bigint,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hesed_consume_download_credit(bigint,text,uuid) TO authenticated,service_role;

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

  IF v_payment.status='succeeded' AND v_order.status='fulfilled' THEN
    RETURN jsonb_build_object('ok',true,'already_applied',true,'order_id',v_order.id);
  END IF;
  IF v_order.status='fulfilled' THEN RAISE EXCEPTION 'ORDER_ALREADY_FULFILLED'; END IF;
  IF v_payment.status NOT IN ('pending','processing') THEN RAISE EXCEPTION 'PAYMENT_NOT_PAYABLE'; END IF;
  IF v_order.amount_minor IS NULL OR v_order.amount_minor<=0
     OR v_payment.amount_minor<>v_order.amount_minor OR v_payment.currency<>v_order.currency THEN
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
      jsonb_build_object('offer_code',v_snapshot->>'code','category','storage','billing_interval',v_snapshot->>'billing_interval'));
  END IF;

  IF v_downloads IS NOT NULL AND v_downloads>0 THEN
    v_valid_until:=CASE WHEN v_duration>0 THEN v_paid_at+make_interval(days=>v_duration) ELSE NULL END;
    INSERT INTO public.hesed_user_entitlements(user_id,source_order_id,entitlement_type,quantity,valid_from,valid_until,metadata)
    VALUES(v_order.user_id,v_order.id,'download_credits',v_downloads,v_paid_at,v_valid_until,
      jsonb_build_object('offer_code',v_snapshot->>'code','category',v_snapshot->>'category'));
  END IF;

  IF v_position IS NOT NULL THEN
    IF v_position NOT IN ('top','bottom') OR v_duration IS NULL OR v_duration<=0 THEN
      RAISE EXCEPTION 'AD_DURATION_REQUIRED';
    END IF;
    v_valid_until:=v_paid_at+make_interval(days=>v_duration);
    INSERT INTO public.hesed_user_entitlements(user_id,source_order_id,entitlement_type,quantity,valid_from,valid_until,metadata)
    VALUES(v_order.user_id,v_order.id,'ad_slot',1,v_paid_at,v_valid_until,
      jsonb_build_object('offer_code',v_snapshot->>'code','category','advertising','ad_position',v_position,'duration_days',v_duration));
  END IF;

  IF (v_storage IS NULL OR v_storage<=0) AND (v_downloads IS NULL OR v_downloads<=0) AND v_position IS NULL THEN
    RAISE EXCEPTION 'OFFER_HAS_NO_ENTITLEMENT';
  END IF;

  UPDATE public.hesed_payment_transactions SET status='succeeded',paid_at=v_paid_at,updated_at=now()
  WHERE id=v_payment.id;
  UPDATE public.hesed_store_orders SET status='fulfilled',payment_transaction_id=v_payment.id,updated_at=now()
  WHERE id=v_order.id;
  RETURN jsonb_build_object('ok',true,'already_applied',false,'order_id',v_order.id);
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_apply_store_payment(uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_apply_store_payment(uuid,text,timestamptz) TO service_role;
