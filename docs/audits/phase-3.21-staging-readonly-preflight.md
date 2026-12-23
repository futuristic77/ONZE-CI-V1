# ONZE CI — Phase 3.21 : Connexion réelle Supabase STAGING, audit complet du schéma et préparation de l'activation du back-office

- **Date** : 2026-12-19
- **Périmètre STAGING autorisé** : `rolpapzbszmfdhrfqkfy`
- **Périmètre Production interdit** : `nbstkcvovldxjqddvrvn` (zéro connexion, zéro lecture, zéro écriture, zéro fallback)
- **Drapeau `ONZE_ADMIN_USE_ATOMIC_RPCS`** : non activé (valeur maintenue hors `1`)
- **Écritures distantes / migrations appliquées** : **0 (aucune)**

---

## 1. Résumé exécutif

La Phase 3.21 a vérifié l'environnement réel, relu les rapports `3.18`, `3.19` et `3.20`, inspecté l'ensemble des propositions SQL, les politiques RLS proposées, les 21 clubs canoniques, les 5 RPC transactionnelles, le pipeline d'alias TypeScript/Python, l'authentification navigateur et serveur, et la compatibilité des repositories.

- **Connexion réelle STAGING** : **Bloquée** — les **6 variables** `STAGING_*` / `NEXT_PUBLIC_STAGING_SUPABASE_*` sont absentes dans ce conteneur. Conformément aux garde-fous, aucune connexion alternative ni repli vers la Production n'a été tenté.
- **Audit local & corrections réalisées** : **Terminé et vérifié** — 3 corrections locales ciblées ont été appliquées (déduplication sémantique des anomalies face aux UUID PostgreSQL, calcul de version `Math.max` pour `versionHistory` trié `desc` en mode STAGING, champ `code` structuré sur `POST /api/admin/governance`), plus création d'un script de pré-audit complet strictement en lecture seule (`supabase/proposals/20261219000000_phase321_staging_complete_preflight_readonly.sql`).
- **Qualité** : **80/80 tests Python OK**, **19/19 tests Node OK**, `npm run typecheck` OK, `npm run lint` OK (0 violation), build Vite réussi, zéro secret serveur dans les bundles JS.

---

## 2. État de l'environnement

- **Runtime** : TanStack Start, React 19, Vite 8, TypeScript, Python 3.11 (`scraper/onze_scraper/`). Aucun Next.js.
- **Dépôt Git** : absent (`fatal: not a git repository (or any of the parent directories): .git`). Aucun commit, reset ou push effectué.
- **Fichiers `.env*` locaux** : aucun (`.env`, `.env.local`, `.env.staging`, `.env.development` absents).
- **Statut du contrôle** : **Vérifié localement**.

---

## 3. Présence des six variables (valeurs jamais affichées)

| Variable | Présente | Format | Correspondance projet | Statut |
| --- | :---: | --- | --- | --- |
| `STAGING_PG_DSN` | `false` | Absent | Non vérifiable | **Bloqué** |
| `STAGING_SUPABASE_URL` | `false` | Absent | Non vérifiable | **Bloqué** |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | `false` | Absent | Non vérifiable | **Bloqué** |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | `false` | Absent | Non vérifiable | **Bloqué** |
| `NEXT_PUBLIC_STAGING_SUPABASE_URL` | `false` | Absent | Non vérifiable | **Bloqué** |
| `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` | `false` | Absent | Non vérifiable | **Bloqué** |

Variables de contrôle complémentaires : `ONZE_ADMIN_STORAGE_MODE` (`unset`), `ONZE_ADMIN_USE_ATOMIC_RPCS` (`unset`), `ONZE_APPROVED_ALIASES_URL` (`false`), `ONZE_INTERNAL_COLLECTOR_TOKEN` (`false`), `SUPABASE_URL` (`false`), `SUPABASE_SERVICE_ROLE_KEY` (`false`), `NEXT_PUBLIC_SUPABASE_URL` (`false`), `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`false`).

### Compatibilité des formats de clés Supabase (audit local)
- **Clés modernes opaques (`sb_publishable_*` / `sb_secret_*`)** : `resolveStagingAdminBrowserConfig()` accepte `sb_publishable_*` et rejette `sb_secret_*`. Une clé `sb_publishable_*` étant opaque (non-JWT), la référence projet est vérifiée via `NEXT_PUBLIC_STAGING_SUPABASE_URL`, le contrôle anti-collision et le serveur `/auth/v1/user`. **Vérifié localement (test Node #16)**.
- **Clés historiques JWT (`anon` / `service_role`)** : `resolveStagingAdminBrowserConfig()` rejette tout JWT `role === 'service_role'` et tout JWT dont le claim `ref` diffère de `rolpapzbszmfdhrfqkfy`. **Vérifié localement**.

---

## 4. Vérification de l'identité STAGING

- **Référence STAGING attendue** : `rolpapzbszmfdhrfqkfy` — **Vérifié localement** dans `src/lib/server/admin-auth.ts` et `src/lib/supabase/staging-admin-client.ts`.
- **Rejet absolu Production (`nbstkcvovldxjqddvrvn`)** : **Vérifié par simulation** (`403 PRODUCTION_TARGET_REFUSED` / `productionViolation: true`).
- **Identité distante en direct** : **Bloquée** (variables absentes).

---

## 5. Connexion PostgreSQL

- **Statut distant** : **Bloqué / Non exécuté** (`STAGING_PG_DSN` absente).
- **Contrôle TLS local (`staging-pg.ts`)** : TLS strict épinglé Supabase Root 2021 CA (SHA-256), refus `sslmode` faibles (`disable`, `allow`, `prefer`, `no-verify`) et refus des crochets non encodés. **Vérifié par simulation**.

---

## 6. Version PostgreSQL

- **Version STAGING distante** : **Non vérifiée / Bloquée** (aucune connexion PostgreSQL établie).
- La requête `current_setting('server_version')` et `current_setting('transaction_read_only')` est incluse en section 1 de `supabase/proposals/20261219000000_phase321_staging_complete_preflight_readonly.sql`.

---

## 7. Inventaire des tables

- **Tables distantes STAGING** : **Non vérifiées / Bloquées**.
- **Inventaire de référence local** (`supabase/migrations/20261214000000_ligue1_scraping_staging.sql` + `supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql`) :
  - **8 tables `ingest_*`** (migration de référence) : `ingest_runs`, `ingest_raw_snapshots`, `ingest_staging_clubs`, `ingest_staging_players`, `ingest_staging_matches`, `ingest_staging_standings`, `ingest_discrepancies`, `ingest_error_logs`.
  - **6 tables `admin_*`** (propositions locales **non appliquées**) : `admin_club_identities`, `admin_club_aliases`, `admin_club_alias_history`, `admin_anomaly_proposals`, `admin_editorial_decisions`, `admin_audit_logs`.

---

## 8. Structure des tables (comparaison locale migration / propositions)

Toutes les colonnes attendues par `StagingSupabaseGovernanceRepository` correspondent **exactement** aux définitions locales :
- `admin_club_identities` : `canonical_slug`, `official_name`, `short_name`, `city`, `stadium`, `is_active`, `metadata`, `created_at`, `updated_at`, `updated_by`.
- `admin_club_aliases` : `id` (`uuid`), `canonical_slug`, `raw_alias`, `normalized_alias`, `provenance`, `source_sample`, `validation_status`, `confidence`, `decided_by`, `decided_at`, `deactivated_at`, `deactivation_reason`, `created_at`, `updated_at`.
- `admin_club_alias_history` : `id`, `alias_id` (`nullable` sur `delete set null`), `action`, `canonical_slug`, `normalized_alias`, `previous_state`, `new_state`, `actor_id`, `actor_email`, `reason`, `created_at`.
- `admin_anomaly_proposals` : `id` (`uuid`), `season`, `entity_type`, `anomaly_type`, `dedupe_key`, `source`, `title`, `description`, `confidence`, `evidence`, `suggested_action`, `proposal_status`, `editorial_validated`, `reviewed_by`, `reviewed_at`, `review_reason`, `detected_at`.
- `admin_editorial_decisions` : `id`, `decision_id` (`unique`), `season`, `entity_type`, `dedupe_key`, `target_sources`, `action_type`, `expected_raw_values`, `retained_values`, `set_validated`, `justification`, `evidence_urls`, `provenance_notes`, `is_active`, `supersedes_decision_id`, `decided_by`, `decided_at`.
- `admin_audit_logs` : `id`, `actor_id`, `actor_email`, `actor_role`, `action`, `target_type`, `target_id`, `before_state`, `after_state`, `justification`, `environment`, `created_at`.
- **Statut distant** : **Non vérifié / Bloqué**.

---

## 9. Contraintes et relations (propositions locales)

- Clés étrangères : `admin_club_aliases.canonical_slug → admin_club_identities.canonical_slug (on update cascade on delete restrict)`, `admin_club_alias_history.alias_id → admin_club_aliases.id (on delete set null)`, `admin_editorial_decisions.supersedes_decision_id → admin_editorial_decisions.decision_id (on delete set null)`.
- Index uniques partiels : `uq_admin_club_aliases_active_normalized` sur `(normalized_alias)` où `validation_status in ('proposed', 'approved')` ; `uq_ingest_staging_*_current` sur `(source, season, dedupe_key)` où `is_current = true`.
- Contraintes métier V2 (`20261217000001_*`) : `chk_alias_deactivation_traceable`, `chk_alias_normalized_canonical` (`^[a-z0-9 ]+$`), `chk_editorial_no_standings_auto_validate`, `chk_editorial_action_validation_consistency`, `chk_anomaly_editorial_separation`, `chk_anomaly_review_traceable`.
- Triggers d'immuabilité : `trg_admin_audit_logs_immutable` et `trg_admin_club_alias_history_immutable` (before update/delete).
- **Statut distant** : **Non vérifié / Bloqué**.

---

## 10. Audit RLS (matrice de risques)

**Statut distant** : **Bloqué**. **Statut propositions locales** : **Vérifié localement**.

| Objet | État réel (proposition locale) | Risque | Correction proposée |
| --- | --- | --- | --- |
| 6 tables `admin_*` | RLS activée (`enable row level security`), `public`/`anon` révoqués, `service_role_all`, `admin_jwt_select` via `is_onze_admin()` (`app_metadata`) | Faible (non forcée pour owner ; `TRUNCATE` contourne les triggers de ligne) | Vérifier `relrowsecurity` et `role_table_grants` en direct lors de Phase 3.22 ; restreindre `TRUNCATE` opérationnellement |
| 8 tables `ingest_*` | RLS activée, `public`/`anon`/`authenticated` révoqués, `service_role_all` uniquement | Faible | Confirmer l'absence de policy permissive sur STAGING réel via le script Phase 3.21 |
| `public.is_onze_admin()` | `security invoker`, `set search_path = public`, lit `app_metadata` uniquement ; `public`/`anon` révoqués en V2 | Faible | Appliquer V2 (`20261217000001`) juste après `20261217000000` |
| `public.get_approved_club_aliases()` & `get_admin_governance_counts()` | `security invoker`, `set search_path = public`, `service_role` uniquement | Faible | Vérifier `role_routine_grants` post-application |
| 5 RPC `admin_rpc_*` | `security invoker`, `set search_path = public`, `public`/`anon`/`authenticated` révoqués, `service_role` uniquement | Moyen tant que non testées sur PG STAGING réel | Tester en Phase 3.22 après autorisation avant d'activer `ONZE_ADMIN_USE_ATOMIC_RPCS=1` |

---

## 11. Permissions

- `anon` : aucun privilège de lecture, écriture ou exécution sur `admin_*` / `ingest_*` / RPC.
- `authenticated` : lecture sélective sur `admin_*` uniquement si `public.is_onze_admin()` (`app_metadata`) est vrai ; aucune écriture directe ; aucune exécution des RPC `admin_rpc_*`.
- `service_role` : accès complet côté serveur uniquement (jamais exposé au navigateur).
- **Statut distant** : **Bloqué**.

---

## 12. Audit des 21 clubs canoniques

**Parité locale vérifiée à 100%** entre `CANONICAL_CLUBS` (Python `canonical.py`), `CANONICAL_CLUBS` (TypeScript `canonical-aliases.ts`) et `supabase/proposals/20261217000002_admin_governance_seed_clubs_proposed.sql` (`21/21`, `0` doublon, `0` écart de slug/nom/nom court). **Présence STAGING distante : Bloquée / Non vérifiée.**

| # | `canonical_slug` | `official_name` | `short_name` | Local TS/Py | Seed SQL | STAGING distant |
| --- | --- | --- | --- | :---: | :---: | :---: |
| 1 | `afad-plateau` | AFAD Plateau | AFAD | OK | OK | Bloqué |
| 2 | `asec-mimosas` | ASEC Mimosas | ASEC | OK | OK | Bloqué |
| 3 | `stella-club` | Stella Club | STELLA | OK | OK | Bloqué |
| 4 | `stade-abidjan` | Stade d’Abidjan | STADE ABJ | OK | OK | Bloqué |
| 5 | `fc-san-pedro` | FC San Pedro | SAN PEDRO | OK | OK | Bloqué |
| 6 | `soa` | SOA | SOA | OK | OK | Bloqué |
| 7 | `sol-fc` | SOL FC | SOL FC | OK | OK | Bloqué |
| 8 | `isca` | ISCA | ISCA | OK | OK | Bloqué |
| 9 | `bouake-fc` | Bouaké FC | BOUAKÉ | OK | OK | Bloqué |
| 10 | `fc-mouna` | FC Mouna | MOUNA | OK | OK | Bloqué |
| 11 | `es-agboville` | ES Agboville | AGBOVILLE | OK | OK | Bloqué |
| 12 | `ofc-adiake` | OFC Adiaké | ADIAKÉ | OK | OK | Bloqué |
| 13 | `yamoussoukro-fc` | Yamoussoukro FC | YAMOUSSOUKRO | OK | OK | Bloqué |
| 14 | `co-korhogo` | CO Korhogo | KORHOGO | OK | OK | Bloqué |
| 15 | `lys-sassandra` | LYS Sassandra | LYS | OK | OK | Bloqué |
| 16 | `rca` | RCA | RCA | OK | OK | Bloqué |
| 17 | `zoman-fc` | Zoman FC | ZOMAN | OK | OK | Bloqué |
| 18 | `us-tchologo` | US Tchologo | TCHOLOGO | OK | OK | Bloqué |
| 19 | `asi-abengourou` | ASI Abengourou | ASI | OK | OK | Bloqué |
| 20 | `es-baffing` | ES Bafing | BAFING | OK | OK | Bloqué |
| 21 | `denguele-odienne` | AS Denguélé | DENGUÉLÉ | OK | OK | Bloqué |

---

## 13. Audit des alias et pipeline TS/Python

- Registres `BASELINE_CLUB_ALIASES` (TS) et `CLUB_ALIASES` (Python) alignés bit à bit (**Vérifié localement**).
- Cas obligatoire : `stars olympic football club dabobo → sol-fc` :
  - Normalisation identique TS/Python (`"Stars Olympic Football Club d'Abobo"` → `stars olympic football club dabobo`).
  - Présent dans la baseline statique et conservé en statut `'proposed'` dans `20261217000002_admin_governance_seed_clubs_proposed.sql` (aucune auto-approbation).
- Point observé : la clé statique `'san-pedro'` dans `CLUB_ALIASES` / `BASELINE_CLUB_ALIASES` contient un tiret, mais `strip_accents_and_punct('san-pedro')` / `normalizeAliasKey('san-pedro')` produit `'san pedro'`, conforme à `chk_alias_normalized_canonical` (`^[a-z0-9 ]+$`). **Vérifié localement (test Python `test_phase321_preflight_sql.py`)**.
- Résilience `pipeline.py` : fichier `--alias-file` absent ou JSON corrompu → `alias_load_warning` renseigné, `dynamic_aliases_loaded == 0`, exit `0`.
- Collisions : `AliasCollisionError` (Python) / `409` (TS).

---

## 14. Audit des cinq RPC transactionnelles

Fichiers examinés : `20261217000003_admin_governance_atomic_rpcs_proposed.sql` et `20261217000003_admin_governance_atomic_rpcs_rollback.sql`.

- `public.admin_rpc_upsert_club_alias(p_payload jsonb)` : compatible avec `staging-repository.ts`, transactionnelle, historique + audit + anomalies liées.
- `public.admin_rpc_delete_draft_alias(p_payload jsonb)` : verrou `for update`, bloque suppression si `approved`/`canonical_baseline`.
- `public.admin_rpc_review_anomaly(p_payload jsonb)` : met à jour la proposition, approuve optionnellement l'alias `proposed` lié + historique + audit.
- `public.admin_rpc_record_match_arbitration(p_payload jsonb)` : bloque J2 et J5 (`42501 / PROTECTED_PHASE317_MATCH`), interdit `set_validated = true` si `derived_from_standings_only = true`, justification >= 8 caractères.
- `public.admin_rpc_upsert_anomalies(p_payload jsonb)` : force `proposal_status = 'pending_review'` et `editorial_validated = false`.
- Sécurité vérifiée : **5/5 `security invoker`**, **5/5 `set search_path = public`**, **0 `security definer`**, accès révoqué à `public`/`anon`/`authenticated`, réservé à `service_role`.
- **Statut distant** : **Non appliquées / Non exécutées**. `ONZE_ADMIN_USE_ATOMIC_RPCS` non activé.

---

## 15. Compatibilité des repositories (matrice)

| Fonctionnalité | Schéma attendu | Schéma réel (distant) | État |
| --- | --- | --- | --- |
| Lecture clubs / alias / anomalies / décisions / audit | `admin_club_identities`, `admin_club_aliases`, `admin_anomaly_proposals`, `admin_editorial_decisions`, `admin_audit_logs` | Bloqué | Prêt localement (mocks OK) |
| Lecture matchs / joueurs / divergences / erreurs | `ingest_staging_matches`, `ingest_staging_players`, `ingest_discrepancies`, `ingest_error_logs` | Bloqué | Compatible migration `20261214000000` |
| Export alias approuvés | `rpc/get_approved_club_aliases` | Bloqué | Contrat colonne par colonne vérifié |
| Scan anomalies (`run_anomaly_scan`) | `admin_anomaly_proposals` (UUID générés côté PG) | Bloqué | **Corrigé Phase 3.21** (déduplication sémantique) |
| Arbitrage match (`arbitrate_match`) | `admin_editorial_decisions` (`decided_at.desc`) | Bloqué | **Corrigé Phase 3.21** (`Math.max` versionHistory) |
| Écritures atomiques optionnelles | 5 RPC `admin_rpc_*` | Bloqué | Câblées derrière `ONZE_ADMIN_USE_ATOMIC_RPCS=1` |
| Mode sandbox par défaut | Fichier JSON local non destructif | N/A | **Vérifié localement** |

---

## 16. Authentification navigateur

- Client dédié `src/lib/supabase/staging-admin-client.ts` isolé (`storageKey: 'onze-ci-admin-staging-auth'`, `detectSessionInUrl: false`, HTTPS obligatoire, `rolpapzbszmfdhrfqkfy` requis, rejet Production et clés `sb_secret_*`/JWT `service_role`).
- Client public (`src/lib/supabase/client.ts`, `isSupabaseConfigured()` dans `src/lib/onze-data.ts`) **intact**.
- **Statut distant** : test de connexion réel avec compte administrateur STAGING **bloqué** (variables `NEXT_PUBLIC_STAGING_SUPABASE_*` absentes).

---

## 17. Contrôles JWT

- `precheckBearerJwtForStaging` actif avant `/auth/v1/user` : `401 MALFORMED_JWT`, `401 JWT_EXPIRED`, `403 SERVICE_ROLE_TOKEN_FORBIDDEN`, `403 PRODUCTION_JWT_REFUSED`, `403 JWT_ISSUER_MISMATCH`, `403 JWT_ISSUER_MISSING`, `403 JWT_PROJECT_REF_MISMATCH`.
- Autorisation exclusivement via `app_metadata` (`role === 'admin'` ou `roles.includes('admin')`), jamais `user_metadata`.
- **Vérifié par simulation** (`test_phase320_auth_isolation_and_rpcs.mjs` + `test_admin_permissions_and_governance.mjs`).

---

## 18. Tests exécutés (résultats exacts)

| Contrôle | Type | Résultat exact |
| --- | --- | --- |
| `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` | Local + SQL + mock | **80/80 OK** (`13.910s`) |
| `python3 -m compileall -q scraper/onze_scraper scraper/tests` | Local | **exit 0** |
| `node --test --experimental-strip-types` (5 fichiers de test) | Local + mock | **19/19 OK** (`6.204s`) |
| `npm run typecheck` (`tsc --noEmit`) | Local | **exit 0** |
| `npm run lint` (`tsc --noEmit && node scripts/lint-security-boundaries.mjs`) | Local | **exit 0 (0 violation)** |
| Build Vite (`compile_applet`) | Local | **Build succeeded** |
| Scan bundle `.output/public/assets/*.js` (16 fichiers, 2 129 932 octets) | Local | **0 secret serveur**, `sb_secret_` = `False`, `STAGING_PG_DSN` = `False`, `STAGING_SUPABASE_SERVICE_ROLE_KEY` = `False`, `SUPABASE_SERVICE_ROLE_KEY` = `False`, `ONZE_INTERNAL_COLLECTOR_TOKEN` = `False`, `onze-ci-admin-staging-auth` = `True`, `rolpapzbszmfdhrfqkfy.supabase.co` littéral = `False` |
| Pré-audit SQL STAGING en direct | Distant | **Bloqué** (6 variables absentes) |

---

## 19. Corrections locales effectuées en Phase 3.21

1. **`src/lib/server/governance/governance-service.ts`** :
   - Déduplication sémantique (`season|anomalyType|source|dedupeKey|title`) dans `run_anomaly_scan` afin d'éviter la création infinie de doublons dans `admin_anomaly_proposals` lorsque PostgreSQL renvoie des UUID différents des `proposal_id` déterministes de Python.
   - Calcul de `nextVersion` via `Math.max(0, ...updatedMatch.versionHistory.map(v => v.version)) + 1` pour rester exact lorsque STAGING renvoie `decided_at.desc`.
2. **`src/routes/api.admin.governance.ts`** : ajout du champ `code: auth.code` dans les réponses `401`/`403` de `POST /api/admin/governance` (alignement avec `GET` et `/api/internal/staging-status`).
3. **`supabase/proposals/20261219000000_phase321_staging_complete_preflight_readonly.sql`** : nouveau script unique de pré-audit strictement en lecture seule couvrant version PG, `transaction_read_only`, tables, colonnes, contraintes, index, RLS, politiques, privilèges, 11 fonctions/RPC (`SECURITY INVOKER`/`DEFINER` + `search_path`), triggers d'immuabilité, J2/J5 et clubs observés.
4. **`scraper/tests/test_phase321_preflight_and_fixes.mjs`** & **`scraper/tests/test_phase321_preflight_sql.py`** : tests unitaires/intégration couvrant toutes ces corrections et la parité des 21 clubs.

---

## 20. Écarts détectés

1. **Bloquant (environnement)** : absence des 6 variables STAGING empêchant toute inspection distante réelle.
2. **Mineur (documentation SQL)** : `20261217000000_admin_governance_rollback.sql` ne supprime pas les 5 RPC Phase 3.20 — l'ordre de rollback doit donc exécuter `20261217000003_admin_governance_atomic_rpcs_rollback.sql` en premier.
3. **Mineur (normalisation statique)** : la clé `'san-pedro'` dans `CLUB_ALIASES` / `BASELINE_CLUB_ALIASES` contient un tiret mais se normalise proprement en `'san pedro'` (conforme à la contrainte PostgreSQL).

---

## 21. Risques résiduels

- Comportement réel des 5 RPC `admin_rpc_*` sur PostgreSQL STAGING (types JSONB/UUID, codes d'erreur PostgREST, contraintes V2) non encore exécuté en live.
- Absence de dépôt Git local (historique de diffs non géré localement par Git).
- `sb_publishable_*` opaque ne permet pas au navigateur de vérifier la référence projet à l'intérieur de la clé seule (mitigé par la vérification d'URL STAGING, l'anti-collision et la validation serveur `/auth/v1/user`).

---

## 22. Plan de migration proposé pour la Phase 3.22 (NON EXÉCUTÉ)

| Ordre | Fichier | Objets SQL | Risque | Dépendance | Vérification attendue | Rollback |
| :---: | --- | --- | --- | --- | --- | --- |
| 1 | `20261219000000_phase321_staging_complete_preflight_readonly.sql` | Aucun (SELECT seul) | Nul | 4 vars `STAGING_*` | Version PG, 8 tables `ingest_*`, J2 `0–0 validated`, J5 `1–1 pending`, 0 droit `anon` | Aucun |
| 2 | `20261217000000_admin_governance_autonome_proposed.sql` | 6 tables `admin_*`, 3 fonctions, 1 trigger, RLS | Faible (additif) | Étape 1 OK | 6 tables présentes, RLS activée | `20261217000000_admin_governance_rollback.sql` |
| 3 | `20261217000001_admin_governance_v2_hardening_proposed.sql` | 1 trigger, 4 contraintes CHECK, 2 index, 1 RPC | Faible (additif) | Étape 2 OK | Contraintes + `trg_admin_club_alias_history_immutable` actifs | `20261217000000_admin_governance_rollback.sql` |
| 4 | `20261217000002_admin_governance_seed_clubs_proposed.sql` | 21 clubs + alias `sol-fc` en `'proposed'` | Très faible (`DO NOTHING`) | Étape 3 OK | 21 clubs présents, alias `sol-fc` à `'proposed'` | Suppression manuelle ciblée / rollback |
| 5 | `20261217000003_admin_governance_atomic_rpcs_proposed.sql` | 5 RPC `admin_rpc_*` (`service_role` uniquement) | Faible (fonctions seules) | Étape 4 OK | 5 fonctions `SECURITY INVOKER` sans droit `anon`/`authenticated` | `20261217000003_admin_governance_atomic_rpcs_rollback.sql` |
| 6 | `20261217000000_admin_governance_post_verify.sql` + §8–§10 du script Phase 3.21 | Aucun (SELECT seul) | Nul | Étape 5 OK | RLS/grants intacts, J2/J5/80 matchs inchangés | Aucun |

---

## 23. Plan de rollback

1. Repasser `ONZE_ADMIN_USE_ATOMIC_RPCS=0` et `ONZE_ADMIN_STORAGE_MODE=sandbox`.
2. Exécuter `supabase/proposals/20261217000003_admin_governance_atomic_rpcs_rollback.sql` sur `rolpapzbszmfdhrfqkfy` uniquement.
3. Si retrait complet souhaité : exporter un snapshot JSON des tables `admin_*`, puis exécuter `supabase/proposals/20261217000000_admin_governance_rollback.sql` (ne touche jamais `ingest_*`, J2, J5 ni `sync-ligue1` V6).

---

## 24. Conditions de passage à la Phase 3.22

1. Injection effective des **6 variables STAGING** (`rolpapzbszmfdhrfqkfy`) dans un runtime sécurisé.
2. Exécution réussie et archivage du résultat de `20261219000000_phase321_staging_complete_preflight_readonly.sql`.
3. Confirmation que J2 (`0–0, finished, validated`), J5 (`1–1, pending`) et `ingest_*` sont conformes.
4. Autorisation humaine explicite d'appliquer les migrations additives dans l'ordre du §22.

---

## 25. Confirmation d'absence d'écriture distante

**Confirmé : zéro requête d'écriture (`INSERT`, `UPDATE`, `DELETE`, `UPSERT`, `ALTER`, `CREATE`, `DROP`, `TRUNCATE`), zéro migration appliquée, zéro modification de compte Auth ou `app_metadata`, zéro exécution de RPC et zéro accès à Production (`nbstkcvovldxjqddvrvn`).** Les données J2 (`0–0, finished, validated`), J5 (`1–1, pending`) et `sync-ligue1` V6 sont strictement intactes.
