ALTER TABLE public.hesed_store_offers
  DROP CONSTRAINT IF EXISTS hesed_store_offer_active_requires_price;

ALTER TABLE public.hesed_store_offers
  ADD CONSTRAINT hesed_store_offer_active_requires_price
  CHECK (NOT is_active OR price_minor IS NOT NULL);
