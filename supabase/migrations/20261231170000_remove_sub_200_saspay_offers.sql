-- Retire du catalogue les packs dont le prix est inférieur au minimum accepté par SasPay.
-- Les commandes déjà créées et les droits déjà attribués ne sont pas modifiés.
UPDATE public.hesed_store_offers
SET is_active = false,
    validation_status = 'rejected',
    validation_notes = 'Retirée du catalogue : montant inférieur au minimum de transaction SasPay (200 FCFA).',
    updated_at = now()
WHERE code IN ('downloads-40','downloads-60')
  AND (price_minor IS NULL OR price_minor < 200);

-- Défense supplémentaire : aucune offre payante inférieure à 200 FCFA ne reste activable.
UPDATE public.hesed_store_offers
SET is_active = false,
    validation_status = 'rejected',
    validation_notes = 'Montant inférieur au minimum de transaction SasPay (200 FCFA).',
    updated_at = now()
WHERE price_minor IS NOT NULL
  AND price_minor < 200
  AND is_active = true;
