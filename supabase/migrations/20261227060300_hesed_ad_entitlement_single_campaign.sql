-- One purchased ad-slot entitlement can back only one submitted or approved campaign.
DROP INDEX IF EXISTS public.hesed_ad_campaigns_one_active_per_entitlement;
CREATE UNIQUE INDEX IF NOT EXISTS hesed_ad_campaigns_one_campaign_per_entitlement
  ON public.hesed_ad_campaigns(entitlement_id)
  WHERE status IN ('submitted','approved');
