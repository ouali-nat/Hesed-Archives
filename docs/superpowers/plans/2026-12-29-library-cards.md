# Hesed Library Cards Implementation Plan

> For agentic workers: use the executing-plans workflow. Steps use checkbox syntax.

**Goal:** Ajouter une page Cartes, son carrousel téléchargeable et son administration.

**Architecture:** Un écran public distinct partage une navigation à deux onglets avec la Bibliothèque. Les métadonnées de production résident dans Supabase avec RLS ; les fichiers utilisent le Worker R2 existant. L'aperçu local utilise un CRUD Python indépendant dans .local-preview.

**Tech Stack:** HTML/CSS/JavaScript vanilla, Node.js node:test, Python http.server, Supabase Postgres/RLS, Cloudflare R2 Worker.

**Spec:** docs/superpowers/specs/2026-12-29-library-cards-design.md

## Global Constraints
- Travailler uniquement dans test/google-oauth-local-20261229.
- Ne pas reset, clean, stash ou annuler les modifications existantes.
- Ne jamais écrire dans Supabase/R2 de production depuis le laboratoire.
- Aucun merge, déploiement Vercel ou publication Worker.
- Ne pas modifier le carrousel publicitaire actuel.
- Le visuel ne doit pas être rogné ; le téléchargement conserve le nom du fichier.

## Review Focus
- Une requête publique ne retourne aucun brouillon.
- Un non-administrateur ne peut créer, publier, modifier ou supprimer une carte.
- Le serveur local bloque chemins traversants et accès à .env.local, .git et .local-preview.
- Les fichiers vides, types interdits et fichiers trop volumineux sont rejetés.
- Un swipe sur la carte fait avancer le carrousel ; il ne change pas la page parente.
- Les boutons, menus et champs ne déclenchent pas de swipe.

---

### Task 1: Données et API du laboratoire

**Files:**
- Create: supabase/migrations/20261229165834_hesed_library_cards.sql
- Modify: .local-preview/local-preview-server.py
- Test: tests/local-library-cards-api.test.mjs

**Interfaces:**
- GET /api/library-cards: retourne les cartes publiées triées.
- GET /api/admin/library-cards: retourne toutes les cartes pour une requête admin locale same-origin.
- POST /api/admin/library-cards: crée une carte validée.
- PATCH /api/admin/library-cards/<uuid>: modifie une carte.
- DELETE /api/admin/library-cards/<uuid>: supprime la carte et ses fichiers locaux.
- PUT /api/local-library-card-files/<filename>?kind=cover|file: téléverse un fichier local.
- GET /__local_library_cards/<filename>: sert une ressource ; download=1 force le téléchargement.
- Table de production : public.hesed_library_cards avec RLS, SELECT public uniquement publié et écritures réservées à public.is_admin().

- [ ] **Step 1: Write failing tests** for public-only listing, admin CRUD, filename safety, MIME/size validation and attachment headers.
- [ ] **Step 2: Run** node --test tests/local-library-cards-api.test.mjs; confirm failure because routes are absent.
- [ ] **Step 3: Implement** the Python local API, with an overridable data directory for tests and strict same-origin writes.
- [ ] **Step 4: Fill** the CLI-generated Supabase migration with table, constraints, indexes, grants and RLS.
- [ ] **Step 5: Run** the API test and python3 -m py_compile .local-preview/local-preview-server.py.

### Task 2: Administration Cartes

**Files:**
- Modify: index.html
- Create: js/hesed-library-cards-admin.js
- Create: css/hesed-library-cards-admin.css
- Test: tests/library-cards-contract.test.mjs

**Interfaces:**
- Admin tab and panel key: cartes.
- Admin module: window.HesedLibraryCardsAdmin.refresh().
- Local mode uses only the local API when HES_LOCAL_PREVIEW is true.
- Production mode uses Supabase REST hesed_library_cards and R2 Worker uploads.
- Fields: title, optional description, cover asset, downloadable file, status and sort order.

- [ ] **Step 1: Write failing tests** for mode-specific API selection, status handling and safe asset metadata.
- [ ] **Step 2: Run** node --test tests/library-cards-contract.test.mjs; confirm expected failures.
- [ ] **Step 3: Add** an admin tile and panel without changing existing admin blocks.
- [ ] **Step 4: Implement** create/edit/publish/draft/delete with role checks and upload progress.
- [ ] **Step 5: Run** contract tests and inspect the local admin screen.

### Task 3: Public navigation and carousel

**Files:**
- Modify: index.html
- Modify: js/aurore-navigation.js
- Create: js/hesed-library-cards.js
- Create: css/hesed-library-cards.css
- Test: tests/library-cards-navigation.test.mjs

**Interfaces:**
- Shared nav id: hesedLibraryHubNav.
- Public screen id: screen-library-cards.
- Public module: window.HesedLibraryCards.refresh().
- Card menu has exactly one action: Télécharger.
- Production reads RLS-filtered hesed_library_cards; local mode reads GET /api/library-cards.

- [ ] **Step 1: Write failing tests** for tab navigation, swipe thresholds, carousel wrap and safe download URL construction.
- [ ] **Step 2: Run** node --test tests/library-cards-navigation.test.mjs; confirm expected failures.
- [ ] **Step 3: Add** the two-tab nav and card screen without moving or reconstructing existing homepage blocks.
- [ ] **Step 4: Implement** swipe, arrows/dots, top-right menu and download.
- [ ] **Step 5: Add** reload restoration for screen-library-cards.
- [ ] **Step 6: Run** navigation tests and verify local card browsing and download.

### Task 4: Regression and handoff

**Files:**
- Modify: index.html cache versions as needed.
- Test: full npm test.

- [ ] **Step 1: Run** node --check for every modified/new JS file.
- [ ] **Step 2: Run** full npm test and read the complete summary.
- [ ] **Step 3: Verify** local HTTP 200, list/create/publish/download and admin UI.
- [ ] **Step 4: Verify** git diff --check and the local test branch.
- [ ] **Step 5: Leave** everything in the lab; no merge or deployment.
