CREATE UNIQUE INDEX IF NOT EXISTS hesed_store_orders_one_draft_per_user_offer
  ON public.hesed_store_orders (user_id, offer_id)
  WHERE status = 'draft';
