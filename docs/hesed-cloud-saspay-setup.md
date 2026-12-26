# Hesed Cloud — configuration SasPay (Sandbox)

La structure de données, les fonctions serveur et la carte d'abonnement sont installées. Le forfait actuellement enregistré est **Hesed Cloud 4 Gio**, à **102 FCFA par mois**. Les fonctions de paiement utilisent exclusivement l'API Sandbox.

## La seule clé nécessaire pour commencer les tests

Dans le projet Supabase Hesed Archives, ouvre **Edge Functions → Secrets** et ajoute :

- `SASPAY_API_KEY` : ta clé API SasPay **Sandbox**.

N'ajoute pas la clé dans le code, GitHub, le navigateur ou cette conversation. Les fonctions utilisent les variables Supabase natives du projet pour communiquer avec la base de données.

Après avoir ajouté la clé, tu pourras te connecter à Hesed Archives, ouvrir **Mon profil → Hesed Cloud** et lancer le paiement de test. Au retour du prestataire, Hesed interroge lui-même le statut de la session SasPay avant d'activer le quota. Le webhook n'est pas requis pour le premier parcours de test.

## Webhook (facultatif pour la première vérification)

Pour recevoir aussi les notifications SasPay côté serveur, ajoute ensuite ce secret :

- `SASPAY_WEBHOOK_SECRET` : secret de signature du webhook Sandbox.

Puis déclare cette URL dans les paramètres webhook du tableau de bord SasPay Sandbox :

`https://qseownsycfvocxenvkwp.supabase.co/functions/v1/hesed-cloud-saspay-webhook`

La signature est validée en HMAC-SHA256 sur `${timestamp}.${rawBody}`, avec une fenêtre de 300 secondes. Le webhook ne crédite jamais un abonnement à lui seul : le statut de la session est toujours relu auprès de SasPay par la fonction serveur.

## Fonctionnement du quota

Un abonnement actif applique le plafond du forfait. À son expiration, le compte revient au quota de base de **1 000 000 000 octets**. Les documents déjà enregistrés sont conservés ; seuls les nouveaux dépôts dépassant le plafond courant sont bloqués.

Aucun paiement réel n'est activé par cette intégration. Ne configure pas de clé Live dans cette phase. Une éventuelle activation commerciale réelle devra être effectuée séparément par le titulaire adulte du compte marchand, après vérification des conditions du prestataire.
