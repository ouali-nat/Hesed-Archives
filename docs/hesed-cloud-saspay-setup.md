# Hesed Cloud — branchement SasPay (mode Sandbox)

Le dépôt, la base de données et l'interface sont préparés pour l'abonnement **Hesed Cloud 4 Gio** (102 XOF par mois, tarif actuellement enregistré dans `hesed_storage_plans`). Le mode par défaut des fonctions est exclusivement Sandbox.

## Secrets à ajouter dans Supabase

Projet : Hesed Archives (`qseownsycfvocxenvkwp`), fonctions Edge → Secrets.

- `SASPAY_API_KEY` : clé API de test SasPay.
- `SASPAY_WEBHOOK_SECRET` : secret de signature du webhook de test SasPay.

Les fonctions Supabase utilisent également les variables standards du projet : `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY`. Ne pas copier la clé de service dans le navigateur ou le dépôt.

Option facultative : `SASPAY_BASE_URL`. Sans cette variable, l'API utilisée est `https://sandbox-api.saspay.me/api/v1`. Ne pas remplacer par l'URL Live dans cette phase.

## Webhook SasPay

URL à déclarer dans le tableau de bord Sandbox :
`https://qseownsycfvocxenvkwp.supabase.co/functions/v1/hesed-cloud-saspay-webhook`

Événements à activer : `transaction.success`, `transaction.failed`, `transaction.cancelled` et `transaction.expired` si ces événements sont proposés par le compte.

La signature est validée avec HMAC-SHA256 sur `${timestamp}.${rawBody}`, avec fenêtre de 300 secondes. Le webhook ne déclenche jamais seul l'activation : le statut de la session est relu côté serveur via l'API SasPay.

## Vérification

1. Ajouter les deux secrets Sandbox ci-dessus.
2. Déclarer l'URL webhook dans SasPay Sandbox.
3. Se connecter à Hesed Archives, ouvrir Mon profil → Hesed Cloud, puis lancer le test de paiement.
4. Terminer le parcours Sandbox, revenir sur Hesed et vérifier que l'état devient « Actif » et que le quota évolue.
5. Vérifier qu'un abonnement expiré repasse au quota gratuit de base de 1 000 000 000 octets. Aucun fichier déjà stocké n'est supprimé.

Aucun paiement Live n'est activé par ces fichiers. Toute activation Live doit être faite plus tard par le titulaire adulte du compte marchand, après validation de la configuration et des obligations applicables.
