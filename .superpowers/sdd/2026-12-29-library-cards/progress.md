# SDD ledger — plan: docs/superpowers/plans/2026-12-29-library-cards.md

Base: 0c9ab1b (test/google-oauth-local-20261229)
Ruling: Keep the existing test branch and working directory — it is separate from main and contains the user's local preview configuration plus accepted edits; a second worktree would add risk without benefit.
Ruling: Store production files through hesed-archives-r2 — the current worker enforces owner prefixes for hesed_ad_<user_id>_ assets and supports download=1 attachment responses.
Ruling: Local preview uses JSON and files under .local-preview only — test authoring must not write to production Supabase/R2.
