-- Keep subscription and store entitlement status synchronized with expiry.
CREATE OR REPLACE FUNCTION public.hesed_expire_store_entitlements()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE v_entitlements integer; v_ads integer; v_subscriptions integer; v_reservations integer;
BEGIN
  UPDATE public.hesed_user_entitlements SET status='expired'
  WHERE status='active' AND valid_until IS NOT NULL AND valid_until<=now();
  GET DIAGNOSTICS v_entitlements = ROW_COUNT;

  UPDATE public.hesed_ad_campaigns SET status='expired',updated_at=now()
  WHERE status='approved' AND ends_at IS NOT NULL AND ends_at<=now();
  GET DIAGNOSTICS v_ads = ROW_COUNT;

  UPDATE public.hesed_subscriptions SET status='suspended',suspended_at=coalesce(suspended_at,now()),updated_at=now()
  WHERE status='active' AND current_period_end IS NOT NULL AND current_period_end<=now();
  GET DIAGNOSTICS v_subscriptions = ROW_COUNT;

  DELETE FROM public.documents_personnels_prives
  WHERE upload_state='pending' AND upload_expires_at IS NOT NULL AND upload_expires_at<=now();
  GET DIAGNOSTICS v_reservations = ROW_COUNT;

  RETURN jsonb_build_object(
    'expired_entitlements',v_entitlements,
    'expired_ads',v_ads,
    'suspended_subscriptions',v_subscriptions,
    'expired_upload_reservations',v_reservations
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hesed_expire_store_entitlements() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hesed_expire_store_entitlements() TO service_role;

DO $schedule$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname='hesed-expire-store-entitlements') THEN
    PERFORM cron.schedule('hesed-expire-store-entitlements','*/15 * * * *',
      'SELECT public.hesed_expire_store_entitlements();');
  END IF;
END
$schedule$;
