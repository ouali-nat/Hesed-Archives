UPDATE public.hesed_store_offers
SET price_minor = NULL,
    validation_notes = COALESCE(validation_notes || ' ', '') ||
      'Tarif non confirmé : le montant doit être saisi et validé avant publication.',
    updated_at = now()
WHERE validation_status = 'draft' AND is_active = false;
