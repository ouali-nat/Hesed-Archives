ALTER TABLE public.hesed_store_orders
  ALTER COLUMN amount_minor DROP NOT NULL;

ALTER TABLE public.hesed_store_orders
  DROP CONSTRAINT IF EXISTS hesed_store_orders_amount_required_after_draft;

ALTER TABLE public.hesed_store_orders
  ADD CONSTRAINT hesed_store_orders_amount_required_after_draft
  CHECK (status = 'draft' OR amount_minor IS NOT NULL);
