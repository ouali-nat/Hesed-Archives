-- Ajuste les offres validées existantes sans activer les offres en brouillon.
-- Les montants sont en XOF (FCFA) ; les crédits de stockage sont mensuels.
UPDATE public.hesed_store_offers
SET price_minor = CASE code
  WHEN 'storage-4gb-monthly' THEN 200
  WHEN 'storage-8gb-monthly' THEN 300
  WHEN 'storage-16gb-monthly' THEN 450
  WHEN 'storage-32gb-monthly' THEN 700
  WHEN 'storage-64gb-monthly' THEN 1200
  WHEN 'storage-128gb-monthly' THEN 2000
  WHEN 'downloads-40' THEN 100
  WHEN 'downloads-60' THEN 150
  WHEN 'downloads-100' THEN 200
  WHEN 'downloads-200' THEN 350
  WHEN 'downloads-300' THEN 500
  WHEN 'downloads-400' THEN 650
  ELSE price_minor
END,
download_credits = CASE code
  WHEN 'storage-4gb-monthly' THEN 50
  WHEN 'storage-8gb-monthly' THEN 75
  WHEN 'storage-16gb-monthly' THEN 100
  WHEN 'storage-32gb-monthly' THEN 150
  WHEN 'storage-64gb-monthly' THEN 250
  WHEN 'storage-128gb-monthly' THEN 400
  ELSE download_credits
END,
entitlements = CASE code
  WHEN 'storage-4gb-monthly' THEN jsonb_build_object('storage_bytes',4294967296,'download_credits',50)
  WHEN 'storage-8gb-monthly' THEN jsonb_build_object('storage_bytes',8589934592,'download_credits',75)
  WHEN 'storage-16gb-monthly' THEN jsonb_build_object('storage_bytes',17179869184,'download_credits',100)
  WHEN 'storage-32gb-monthly' THEN jsonb_build_object('storage_bytes',34359738368,'download_credits',150)
  WHEN 'storage-64gb-monthly' THEN jsonb_build_object('storage_bytes',68719476736,'download_credits',250)
  WHEN 'storage-128gb-monthly' THEN jsonb_build_object('storage_bytes',137438953472,'download_credits',400)
  ELSE entitlements
END,
description = CASE code
  WHEN 'storage-4gb-monthly' THEN '4 Go de stockage Cloud et 50 quotas de téléchargement inclus par mois.'
  WHEN 'storage-8gb-monthly' THEN '8 Go de stockage Cloud et 75 quotas de téléchargement inclus par mois.'
  WHEN 'storage-16gb-monthly' THEN '16 Go de stockage Cloud et 100 quotas de téléchargement inclus par mois.'
  WHEN 'storage-32gb-monthly' THEN '32 Go de stockage Cloud et 150 quotas de téléchargement inclus par mois.'
  WHEN 'storage-64gb-monthly' THEN '64 Go de stockage Cloud et 250 quotas de téléchargement inclus par mois.'
  WHEN 'storage-128gb-monthly' THEN '128 Go de stockage Cloud et 400 quotas de téléchargement inclus par mois.'
  WHEN 'downloads-40' THEN 'Pack de 40 quotas de téléchargement supplémentaires.'
  WHEN 'downloads-60' THEN 'Pack de 60 quotas de téléchargement supplémentaires.'
  WHEN 'downloads-100' THEN 'Pack de 100 quotas de téléchargement supplémentaires.'
  WHEN 'downloads-200' THEN 'Pack de 200 quotas de téléchargement supplémentaires.'
  WHEN 'downloads-300' THEN 'Pack de 300 quotas de téléchargement supplémentaires.'
  WHEN 'downloads-400' THEN 'Pack de 400 quotas de téléchargement supplémentaires.'
  ELSE description
END
WHERE code IN (
  'storage-4gb-monthly','storage-8gb-monthly','storage-16gb-monthly',
  'storage-32gb-monthly','storage-64gb-monthly','storage-128gb-monthly',
  'downloads-40','downloads-60','downloads-100','downloads-200','downloads-300','downloads-400'
);
