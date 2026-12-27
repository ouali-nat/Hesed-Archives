DROP POLICY IF EXISTS hesed_ad_campaigns_admin_review_read ON public.hesed_ad_campaigns;
CREATE POLICY hesed_ad_campaigns_admin_review_read
  ON public.hesed_ad_campaigns
  FOR SELECT TO authenticated
  USING (public.is_admin());
