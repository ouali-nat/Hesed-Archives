-- RPCs réservées au rôle serveur pour appliquer les paiements et suspendre les expirations.
CREATE OR REPLACE FUNCTION public.hesed_apply_saspay_payment(
  p_payment_id uuid,
  p_provider_reference text,
  p_paid_at timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $function$
DECLARE
  v_payment public.hesed_payment_transactions%rowtype;
  v_subscription public.hesed_subscriptions%rowtype;
  v_start timestamptz;
  v_end timestamptz;
BEGIN
  SELECT * INTO v_payment
  FROM public.hesed_payment_transactions
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment_not_found';
  END IF;

  IF v_payment.provider_reference IS DISTINCT FROM p_provider_reference THEN
    RAISE EXCEPTION 'provider_reference_mismatch';
  END IF;

  IF v_payment.status = 'succeeded' THEN
    SELECT * INTO v_subscription
    FROM public.hesed_subscriptions WHERE id = v_payment.subscription_id;
    RETURN jsonb_build_object(
      'ok', true, 'already_applied', true,
      'subscription_id', v_subscription.id,
      'period_end', v_subscription.current_period_end
    );
  END IF;

  IF v_payment.status NOT IN ('pending','processing') THEN
    RAISE EXCEPTION 'payment_not_payable';
  END IF;

  SELECT * INTO v_subscription
  FROM public.hesed_subscriptions
  WHERE id = v_payment.subscription_id
  FOR UPDATE;

  IF NOT FOUND OR v_subscription.user_id <> v_payment.user_id THEN
    RAISE EXCEPTION 'subscription_not_found';
  END IF;

  v_start := greatest(coalesce(v_subscription.current_period_end, now()), now());
  v_end := v_start + interval '1 month';

  UPDATE public.hesed_payment_transactions
  SET status = 'succeeded',
      paid_at = coalesce(p_paid_at, now()),
      updated_at = now()
  WHERE id = p_payment_id;

  UPDATE public.hesed_subscriptions
  SET status = 'active',
      started_at = coalesce(started_at, v_start),
      current_period_start = v_start,
      current_period_end = v_end,
      grace_period_end = null,
      suspended_at = null,
      last_payment_id = p_payment_id,
      updated_at = now()
  WHERE id = v_subscription.id;

  RETURN jsonb_build_object(
    'ok', true, 'already_applied', false,
    'subscription_id', v_subscription.id,
    'period_start', v_start,
    'period_end', v_end
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.hesed_suspend_expired_subscriptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $function$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.hesed_subscriptions
  SET status = 'suspended',
      suspended_at = coalesce(suspended_at, now()),
      updated_at = now()
  WHERE status = 'active'
    AND current_period_end IS NOT NULL
    AND current_period_end <= now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.hesed_apply_saspay_payment(uuid, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_apply_saspay_payment(uuid, text, timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION public.hesed_suspend_expired_subscriptions()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_suspend_expired_subscriptions()
  TO service_role;
