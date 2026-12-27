-- A store order can have at most one active or completed payment transaction.
-- Failed/cancelled/expired attempts remain in the audit ledger and can be replaced by a fresh order.
CREATE UNIQUE INDEX IF NOT EXISTS hesed_payment_one_live_attempt_per_order
ON public.hesed_payment_transactions(store_order_id)
WHERE store_order_id IS NOT NULL
  AND status IN ('pending','processing','succeeded');