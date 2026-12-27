import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = async (path) => readFile(new URL(path, root), 'utf8');

const personalFolders = await read('js/aurore-personal-folders.js');
const pdfReader = await read('js/aurore-pdf-reader.js');
const downloadGuard = await read('js/aurore-download-navigation-guard.js');
const adRuntime = await read('js/hesed-ad-crossfade.js');
const adCampaignUi = await read('js/hesed-paid-ad-campaigns.js');
const billing = await read('js/hesed-cloud-billing.js');
const workerReserve = await read('supabase/functions/hesed-personal-upload-reserve/index.ts');
const storeCheckout = await read('supabase/functions/hesed-store-checkout/index.ts');
const storeStatus = await read('supabase/functions/hesed-store-payment-status/index.ts');
const adSubmit = await read('supabase/functions/hesed-ad-campaign-submit/index.ts');
const webhook = await read('supabase/functions/hesed-cloud-saspay-webhook/index.ts');
const enforcement = await read('supabase/migrations/20261227060000_hesed_entitlement_enforcement.sql');
const retry = await read('supabase/migrations/20261227060200_hesed_download_idempotency_and_store_payment_retry.sql');
const quotaNotices = await read('supabase/migrations/20261227081000_hesed_user_quota_notifications_and_dashboard.sql');
const expiry = await read('supabase/migrations/20261227060100_hesed_expiry_maintenance.sql');
const r2Worker = await read('cloudflare/hesed-archives-r2/worker.js');

test('les dépôts privés acceptent PDF et photos et passent par une réservation serveur', () => {
  assert.match(personalFolders, /application\/pdf,image\/jpeg,image\/png,image\/webp/);
  assert.match(personalFolders, /hesed-personal-upload-reserve/);
  assert.match(personalFolders, /Idempotency-Key/);
  assert.match(personalFolders, /r2_object_key/);
  assert.match(workerReserve, /upload_state: "pending"/);
  assert.match(workerReserve, /upload_expires_at/);
});

test('le quota personnel est vérifié en base et les photos utilisent le même calcul', () => {
  assert.match(enforcement, /PERFORM pg_advisory_xact_lock/);
  assert.match(enforcement, /QUOTA_STOCKAGE_DEPASSE/);
  assert.match(enforcement, /image\/jpeg/);
  assert.match(enforcement, /image\/png/);
  assert.match(enforcement, /image\/webp/);
  assert.match(enforcement, /storage_limit_bytes/);
});

test('le téléchargement facturé est validé côté Worker et débité de manière atomique', () => {
  assert.match(pdfReader, /params\.set\('download','1'\)/);
  assert.match(pdfReader, /DOWNLOAD_CREDITS_EXHAUSTED/);
  assert.match(downloadGuard, /res\.status===402/);
  assert.match(enforcement, /CREATE TABLE IF NOT EXISTS public\.hesed_download_consumptions/);
  assert.match(retry, /p_request_id uuid/);
  assert.match(retry, /DOWNLOAD_CREDITS_EXHAUSTED/);
  assert.match(retry, /already_consumed/);
  assert.match(r2Worker, /const hasDownloadReference=Boolean\(downloadDocumentId\|\|downloadRequestId\)/);
  assert.match(r2Worker, /const enforcedDownload=requestedDownload&&!isPersonalKey&&hasDownloadReference/);
  assert.match(r2Worker, /Transitional: old Vercel clients/);
  assert.match(r2Worker, /DOWNLOAD_REFERENCE_INVALID/);
  assert.match(r2Worker, /DOWNLOAD_CREDITS_EXHAUSTED/);
  assert.match(pdfReader, /creerIdentifiantRequeteTelechargement/);
  assert.match(downloadGuard, /createSecureRequestId/);
});

test('les campagnes publicitaires sont liées à un droit de position et à une période', () => {
  assert.match(enforcement, /CREATE TABLE IF NOT EXISTS public\.hesed_ad_campaigns/);
  assert.match(enforcement, /AD_POSITION_MISMATCH/);
  assert.match(adSubmit, /entitlement_type !== "ad_slot"/);
  assert.match(adSubmit, /metadata\?\.ad_position !== position/);
  assert.match(adRuntime, /hesed_ad_campaigns/);
  assert.match(adCampaignUi, /hesed-ad-campaign-submit/);
  assert.match(adCampaignUi, /hesed_review_ad_campaign/);
});

test('le paiement boutique exige une offre active, un prix exact et une confirmation SasPay', () => {
  assert.match(storeCheckout, /is_active !== true/);
  assert.match(storeCheckout, /validation_status !== "validated"/);
  assert.match(storeCheckout, /OFFER_PRICE_CHANGED_REFRESH_ORDER/);
  assert.match(storeStatus, /checkout-sessions/);
  assert.match(storeStatus, /PAYMENT_AMOUNT_MISMATCH/);
  assert.match(storeStatus, /PAYMENT_CURRENCY_MISMATCH/);
  assert.match(enforcement, /hesed_apply_store_payment/);
  assert.match(retry, /ORDER_ALREADY_FULFILLED/);
  assert.match(webhook, /X-Webhook-Signature/);
  assert.match(webhook, /hesed_apply_store_payment/);
  assert.match(billing, /hesed-store-checkout/);
  assert.match(billing, /hesed-store-payment-status/);
});

test('les expirations sont traitées automatiquement par une tâche planifiée', () => {
  assert.match(expiry, /hesed_expire_store_entitlements/);
  assert.match(expiry, /cron\.schedule/);
  assert.match(expiry, /\*\/15 \* \* \* \*/);
});


test('les téléchargements renvoient le solde et ne débitent pas un objet R2 introuvable', () => {
  const getAt = r2Worker.indexOf('if(request.method==="GET"){');
  const objectAt = r2Worker.indexOf('const object=await bucket.get', getAt);
  const debitAt = r2Worker.indexOf('/rpc/hesed_consume_download_credit', getAt);
  assert.ok(getAt >= 0 && objectAt > getAt && debitAt > objectAt);
  assert.match(r2Worker, /X-Hesed-Downloads-Remaining/);
  assert.match(r2Worker, /Access-Control-Expose-Headers/);
  assert.match(pdfReader, /X-Hesed-Downloads-Remaining/);
  assert.match(pdfReader, /Il vous reste .* téléchargement\(s\)/);
});

test('les notifications de quotas sont créées côté serveur sans ouvrir les insertions RLS aux utilisateurs', () => {
  assert.match(quotaNotices, /hesed_notify_entitlement_change/);
  assert.match(quotaNotices, /hesed_notify_subscription_change/);
  assert.match(quotaNotices, /hesed_notify_personal_storage_threshold/);
  assert.match(quotaNotices, /INSERT INTO public\."Notifications"/);
  assert.match(quotaNotices, /REVOKE ALL ON FUNCTION private\.hesed_notify_entitlement_change\(\) FROM PUBLIC, anon, authenticated/);
  assert.match(quotaNotices, /storage_limit_bytes/);
  assert.match(quotaNotices, /GREATEST\(/);
});
