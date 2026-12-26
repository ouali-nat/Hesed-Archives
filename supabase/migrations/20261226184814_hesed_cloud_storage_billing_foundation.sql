-- Hesed Cloud : catalogue des forfaits, abonnements et transactions.
CREATE TABLE IF NOT EXISTS public.hesed_storage_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  storage_bytes bigint NOT NULL CHECK (storage_bytes > 0),
  price_minor integer NOT NULL CHECK (price_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'XOF' CHECK (currency = 'XOF'),
  billing_interval text NOT NULL DEFAULT 'month' CHECK (billing_interval = 'month'),
  duration_months smallint NOT NULL DEFAULT 1 CHECK (duration_months > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hesed_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.hesed_storage_plans(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','grace_period','suspended','cancelled','expired')),
  started_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_period_end timestamptz,
  suspended_at timestamptz,
  cancelled_at timestamptz,
  last_payment_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hesed_subscriptions_pending_started_check
    CHECK ((status = 'pending' AND started_at IS NULL) OR status <> 'pending')
);

CREATE TABLE IF NOT EXISTS public.hesed_payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  subscription_id uuid REFERENCES public.hesed_subscriptions(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.hesed_storage_plans(id) ON DELETE RESTRICT,
  provider text NOT NULL DEFAULT 'saspay' CHECK (provider = 'saspay'),
  provider_reference text UNIQUE,
  checkout_reference text UNIQUE,
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL DEFAULT 'XOF' CHECK (currency = 'XOF'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','succeeded','failed','cancelled','refunded','expired')),
  checkout_url text,
  idempotency_key text NOT NULL UNIQUE,
  provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  paid_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS hesed_payment_transactions_status_idx
  ON public.hesed_payment_transactions(status, created_at);
CREATE INDEX IF NOT EXISTS hesed_payment_transactions_user_created_idx
  ON public.hesed_payment_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hesed_subscriptions_expiry_idx
  ON public.hesed_subscriptions(status, current_period_end);
CREATE INDEX IF NOT EXISTS hesed_subscriptions_user_status_idx
  ON public.hesed_subscriptions(user_id, status);

ALTER TABLE public.hesed_storage_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hesed_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hesed_payment_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hesed_storage_plans_read_active ON public.hesed_storage_plans;
CREATE POLICY hesed_storage_plans_read_active ON public.hesed_storage_plans
  FOR SELECT TO anon, authenticated USING (is_active = true);

DROP POLICY IF EXISTS hesed_subscriptions_read_own ON public.hesed_subscriptions;
CREATE POLICY hesed_subscriptions_read_own ON public.hesed_subscriptions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS hesed_payments_read_own ON public.hesed_payment_transactions;
CREATE POLICY hesed_payments_read_own ON public.hesed_payment_transactions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Les écritures des utilisateurs restent bloquées par RLS (aucune policy INSERT/UPDATE/DELETE).
GRANT SELECT ON public.hesed_storage_plans TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hesed_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hesed_payment_transactions TO authenticated;
GRANT ALL ON public.hesed_storage_plans TO service_role;
GRANT ALL ON public.hesed_subscriptions TO service_role;
GRANT ALL ON public.hesed_payment_transactions TO service_role;

INSERT INTO public.hesed_storage_plans
  (code, name, storage_bytes, price_minor, currency, billing_interval, duration_months, is_active)
VALUES
  ('cloud-4g-monthly', 'Hesed Cloud 4 Go', 4294967296, 102, 'XOF', 'month', 1, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  storage_bytes = EXCLUDED.storage_bytes,
  price_minor = EXCLUDED.price_minor,
  currency = EXCLUDED.currency,
  billing_interval = EXCLUDED.billing_interval,
  duration_months = EXCLUDED.duration_months,
  is_active = EXCLUDED.is_active,
  updated_at = now();
