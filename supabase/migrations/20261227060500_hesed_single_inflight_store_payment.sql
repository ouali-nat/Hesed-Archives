-- At most one in-flight store payment per order; failed attempts can be retried.
CREATE UNIQUE INDEX IF NOT EXISTS hesed_payment_transactions_one_inflight_store_order
  ON public.hesed_payment_transactions(store_order_id)
  WHERE store_order_id IS NOT NULL
    AND status IN ('pending','processing');
