-- Hesed Store: draft catalogue, requests and server-issued entitlements.
CREATE TABLE IF NOT EXISTS public.hesed_store_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  category text NOT NULL CHECK (category IN ('storage','downloads','advertising')),
  name text NOT NULL,
  description text,
  price_minor integer CHECK (price_minor IS NULL OR price_minor >= 0),
  currency text NOT NULL DEFAULT 'XOF',
  billing_interval text CHECK (billing_interval IS NULL OR billing_interval IN ('month','one_time','day')),
  duration_days integer CHECK (duration_days IS NULL OR duration_days > 0),
  storage_bytes bigint CHECK (storage_bytes IS NULL OR storage_bytes > 0),
  download_credits integer CHECK (download_credits IS NULL OR download_credits >= 0),
  ad_position text CHECK (ad_position IS NULL OR ad_position IN ('top','bottom')),
  entitlements jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  validation_status text NOT NULL DEFAULT 'draft'
    CHECK (validation_status IN ('draft','validated','rejected')),
  validation_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hesed_store_offer_active_requires_validation
    CHECK (NOT is_active OR validation_status = 'validated')
);

CREATE INDEX IF NOT EXISTS hesed_store_offers_catalog_idx
  ON public.hesed_store_offers (category, is_active, price_minor);

CREATE TABLE IF NOT EXISTS public.hesed_store_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  offer_id uuid NOT NULL REFERENCES public.hesed_store_offers(id),
  offer_snapshot jsonb NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor >= 0),
  currency text NOT NULL DEFAULT 'XOF',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending','paid','failed','cancelled','fulfilled','refunded')),
  idempotency_key text NOT NULL,
  payment_transaction_id uuid REFERENCES public.hesed_payment_transactions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS hesed_store_orders_user_created_idx
  ON public.hesed_store_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hesed_store_orders_status_idx
  ON public.hesed_store_orders (status, created_at);

CREATE TABLE IF NOT EXISTS public.hesed_user_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_order_id uuid NOT NULL REFERENCES public.hesed_store_orders(id),
  entitlement_type text NOT NULL
    CHECK (entitlement_type IN ('storage_bytes','download_credits','ad_slot')),
  quantity bigint NOT NULL CHECK (quantity > 0),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','expired','revoked')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hesed_entitlement_validity
    CHECK (valid_until IS NULL OR valid_until > valid_from)
);

CREATE INDEX IF NOT EXISTS hesed_user_entitlements_user_status_idx
  ON public.hesed_user_entitlements (user_id, status, valid_until);

ALTER TABLE public.hesed_store_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hesed_store_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hesed_user_entitlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Active Hesed offers are readable" ON public.hesed_store_offers;
CREATE POLICY "Active Hesed offers are readable"
  ON public.hesed_store_offers FOR SELECT TO anon, authenticated
  USING (is_active = true AND validation_status = 'validated');

DROP POLICY IF EXISTS "Users can read their Hesed store orders" ON public.hesed_store_orders;
CREATE POLICY "Users can read their Hesed store orders"
  ON public.hesed_store_orders FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can read their active Hesed entitlements" ON public.hesed_user_entitlements;
CREATE POLICY "Users can read their active Hesed entitlements"
  ON public.hesed_user_entitlements FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON public.hesed_store_offers FROM anon, authenticated;
GRANT SELECT ON public.hesed_store_offers TO anon, authenticated;
REVOKE ALL ON public.hesed_store_orders FROM anon, authenticated;
GRANT SELECT ON public.hesed_store_orders TO authenticated;
REVOKE ALL ON public.hesed_user_entitlements FROM anon, authenticated;
GRANT SELECT ON public.hesed_user_entitlements TO authenticated;
GRANT ALL ON public.hesed_store_offers TO service_role;
GRANT ALL ON public.hesed_store_orders TO service_role;
GRANT ALL ON public.hesed_user_entitlements TO service_role;

INSERT INTO public.hesed_store_offers
  (code,category,name,description,price_minor,currency,billing_interval,storage_bytes,download_credits,ad_position,entitlements,validation_status,is_active,validation_notes)
VALUES
  ('storage-4gb-monthly','storage','Stockage 4 Go','Offre en attente de validation',NULL,'XOF','month',4294967296,40,NULL,'{"storage_bytes":4294967296,"download_credits":40}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('storage-8gb-monthly','storage','Stockage 8 Go','Offre en attente de validation',NULL,'XOF','month',8589934592,40,NULL,'{"storage_bytes":8589934592,"download_credits":40}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('storage-16gb-monthly','storage','Stockage 16 Go','Offre en attente de validation',NULL,'XOF','month',17179869184,40,NULL,'{"storage_bytes":17179869184,"download_credits":40}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('storage-32gb-monthly','storage','Stockage 32 Go','Offre en attente de validation',NULL,'XOF','month',34359738368,40,NULL,'{"storage_bytes":34359738368,"download_credits":40}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('storage-64gb-monthly','storage','Stockage 64 Go','Offre en attente de validation',NULL,'XOF','month',68719476736,40,NULL,'{"storage_bytes":68719476736,"download_credits":40}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('storage-128gb-monthly','storage','Stockage 128 Go','Offre en attente de validation',NULL,'XOF','month',137438953472,40,NULL,'{"storage_bytes":137438953472,"download_credits":40}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('downloads-40','downloads','Pack 40 téléchargements','Pack en attente de validation',NULL,'XOF','one_time',NULL,40,NULL,'{"download_credits":40}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('downloads-60','downloads','Pack 60 téléchargements','Pack en attente de validation',NULL,'XOF','one_time',NULL,60,NULL,'{"download_credits":60}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('downloads-100','downloads','Pack 100 téléchargements','Pack en attente de validation',NULL,'XOF','one_time',NULL,100,NULL,'{"download_credits":100}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('downloads-200','downloads','Pack 200 téléchargements','Pack en attente de validation',NULL,'XOF','one_time',NULL,200,NULL,'{"download_credits":200}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('downloads-300','downloads','Pack 300 téléchargements','Pack en attente de validation',NULL,'XOF','one_time',NULL,300,NULL,'{"download_credits":300}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('downloads-400','downloads','Pack 400 téléchargements','Pack en attente de validation',NULL,'XOF','one_time',NULL,400,NULL,'{"download_credits":400}'::jsonb,'draft',false,'Tarif et conditions à valider.'),
  ('advertising-top-slot','advertising','Emplacement publicitaire haut','Tarif et durée à confirmer',NULL,'XOF',NULL,NULL,NULL,'top','{"ad_position":"top"}'::jsonb,'draft',false,'Tarif et durée à confirmer.'),
  ('advertising-bottom-slot','advertising','Emplacement publicitaire bas','Tarif et durée à confirmer',NULL,'XOF',NULL,NULL,NULL,'bottom','{"ad_position":"bottom"}'::jsonb,'draft',false,'Tarif et durée à confirmer.')
ON CONFLICT (code) DO NOTHING;
