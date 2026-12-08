# Modèles d'e-mails d'authentification — Hesed Archives

Ces fichiers sont les sources versionnées des modèles à copier dans Supabase.
Ils ne changent pas les modèles du projet tant qu'ils ne sont pas collés dans Authentication → Emails → Templates.

## 1. Confirmation d'inscription
- Fichier : `confirm-signup.html`
- Sujet : `Confirmez votre adresse e-mail — Hesed Archives`
- À coller dans : Authentication → Emails → Templates → Confirm signup

## 2. Connexion par lien e-mail
- Fichier : `magic-link.html`
- Sujet : `Votre lien de connexion — Hesed Archives`
- À coller dans : Authentication → Emails → Templates → Magic link

## Variables
Les deux modèles utilisent `{{ .ConfirmationURL }}`, variable officielle Supabase adaptée à chaque parcours. Elle conserve le mécanisme de vérification et le redirectTo fournis par l'application.

## Logo
Le logo utilise l'URL publique R2 actuellement référencée par le site :
https://pub-0433751d08eb49fcafb7355ef0bf42ab.r2.dev/site-logo-auraster

## Configuration et tests requis
- Configurer le SMTP personnalisé dans Supabase avec les identifiants SMTP Brevo (jamais une clé API).
- Ne jamais enregistrer la clé SMTP dans ce dépôt.
- Désactiver le suivi/click tracking des liens chez le fournisseur d'e-mail : la réécriture des liens peut casser les liens Supabase.
- Tester séparément une inscription et une connexion par lien magique.
- Vérifier que les URLs de redirection autorisées correspondent aux parcours réels de Hesed Archives.
- Vérifier que l'organisation Supabase n'est plus soumise à une restriction de quota avant les tests d'envoi.

## Important
Ce dépôt contient les sources HTML, pas la configuration Auth hébergée. Le tableau de bord Supabase reste nécessaire pour enregistrer les sujets et corps des modèles.
