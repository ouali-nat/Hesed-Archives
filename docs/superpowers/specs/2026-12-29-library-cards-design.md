# Hesed — bibliothèque et cartes : spécification

## Intention
Ajouter une seconde page « Cartes » à côté de « Bibliothèque », accessible par onglets et glissement horizontal. Les cartes sont des ressources téléchargeables publiées par les administrateurs. Leur présentation et leur navigation reprennent les carrousels publicitaires, sans actions publicitaires.

## Expérience publique
- Le premier onglet s'appelle « Bibliothèque » et conserve la page actuelle.
- Le second onglet ouvre une page « Cartes », extension de la zone centrale.
- Un glissement horizontal fait basculer entre les deux vues ; le défilement vertical reste natif.
- Une carte présente un visuel non rogné, un titre et une description facultative.
- Plusieurs cartes sont parcourables par glissement, flèches et indicateurs de position.
- Un menu à trois points en haut à droite propose uniquement « Télécharger ».
- Le téléchargement conserve le nom original du fichier.

## Administration
- Ajouter un bloc « Cartes » dans les catégories d'administration et son panneau.
- Un administrateur peut créer, modifier, publier, remettre en brouillon et supprimer une carte.
- Une carte comprend un titre, une description facultative, un visuel de couverture et un fichier téléchargeable.
- Seules les cartes publiées sont visibles aux visiteurs.
- Réutiliser le contrôle de rôle administrateur existant.

## Architecture retenue
- Table public.hesed_library_cards avec RLS : SELECT public limité au statut published ; SELECT complet et écritures réservées à public.is_admin().
- Les fichiers sont déposés via le Worker R2 hesed-archives-r2, déjà intégré à Hesed. Les clés utilisent le préfixe hesed_ad_<user_id>_ attendu par sa vérification de propriété.
- Le téléchargement passe par le Worker avec download=1 et filename=..., pour obtenir Content-Disposition: attachment.
- Le laboratoire local n'écrit ni dans Supabase ni dans R2 de production. Le serveur Python expose un CRUD local isolé sous .local-preview/.

## Approches considérées
1. Réutiliser les publicités telles quelles : écartée, car leur modèle comporte prix, campagnes et actions « Intéressé / Ignorer / Masquer ».
2. Réutiliser uniquement la présentation du carrousel publicitaire, avec un modèle de cartes indépendant : retenue.
3. Stocker les fichiers dans le bucket Supabase Pdfs : écartée, car ce bucket est privé, restreint et déjà soumis à des contraintes de quota.

## Contraintes et protections
- Ne pas modifier les campagnes publicitaires existantes.
- Ne pas toucher à la production, ne pas appliquer la migration distante et ne pas déployer le Worker.
- Les créations/éditions du laboratoire utilisent uniquement .local-preview/.
- Valider strictement noms, formats MIME et tailles ; bloquer les chemins traversants et listings de dossiers.
- Les couvertures conservent leur ratio ; les fichiers sont téléchargés sans transformation.
- Afficher les erreurs de chargement et proposer une nouvelle tentative.
- Les cartes publiées doivent avoir un titre, une couverture et un fichier valides.

## Décisions d'implémentation
- Les fichiers de couverture acceptent JPEG, PNG et WebP, limités à 8 Mio.
- Les fichiers téléchargeables acceptent PDF, documents bureautiques, images et archives, avec une limite de 60 Mio.
- Tri public par sort_order puis published_at décroissant.
- Une carte = un visuel et un fichier ; pas de sous-carrousel d'images dans cette première version.
