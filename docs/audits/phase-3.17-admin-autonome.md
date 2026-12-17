# ONZE CI — Phase 3.17 : Centre d'Administration Autonome des Données Sportives (`/administration`)

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Compétition & Saison** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027`
- **Date d'exécution** : `2026-12-17`
- **Nature de la phase** : Construction locale du back-office autonome `/administration`, API serveur RBAC, registre dynamique d'alias, détecteur automatique d'anomalies, scripts SQL de gouvernance **proposés (non appliqués)** et suite complète de tests (**zéro écriture STAGING, zéro écriture Production, zéro migration distante, `sync-ligue1` V6 intact, J2 et J5 intacts, zéro commit/push/déploiement**).
- **Documents de référence audités** :
  - `docs/audits/phase-3.14b-rapport-execution.md`
  - `docs/audits/phase-3.16b-arbitrage-j2.md`
  - `docs/audits/phase-3.17-normalisation-sol-fc.md`

---

## 1. Audit de l'existant avant modification

### 1.1 Fonctionnalités déjà présentes et conservées
1. **Authentification serveur admin** (`src/lib/server/admin-auth.ts`) :
   - `verifySupabaseAdminRequest` vérifiait déjà le jeton Bearer contre `${SUPABASE_URL}/auth/v1/user` via `SUPABASE_SERVICE_ROLE_KEY` en lisant exclusivement `app_metadata` (ignorant `user_metadata`).
2. **Pont sécurisé Node ↔ Python et STAGING** (`src/lib/server/python-scraper-bridge.ts`, `src/lib/server/staging-pg.ts`, `src/routes/api.internal.staging-status.ts`) :
   - Isolation stricte STAGING vs Production (blocage si collision de référence projet), épinglage TLS PostgreSQL (`prod-ca-2021.crt`), rédaction automatique des secrets (`redactSecrets`), exécution contrôlée `--dry-run` / lecture seule.
3. **Schéma d'ingestion STAGING et RPC transactionnelles** (`supabase/proposals/20261215000000_*`, `20261215000001_*`) :
   - Tables `ingest_runs`, `ingest_raw_snapshots`, `ingest_staging_clubs`, `ingest_staging_players`, `ingest_staging_matches`, `ingest_staging_standings`, `ingest_discrepancies`, `ingest_error_logs`, versioning `is_current` / `previous_version_id`, RLS stricte sans accès `anon`, RPC `ingest_stage_record` et `can_promote_staging_record`.
4. **Normalisation et registre éditorial Python** (`scraper/onze_scraper/canonical.py`, `scraper/onze_scraper/editorial_decisions.py`) :
   - `21` clubs canoniques dans `CANONICAL_CLUBS`, `strip_accents_and_punct()`, `normalize_club_name()`, et les `5` alias `stars olympic* → sol-fc` déjà ajoutés en Phase 3.17 (normalisation).
   - `9` décisions éditoriales (`APPROVED_EDITORIAL_DECISIONS`, dont `DEC-316B-J2-ASEC-STELLA-10NAMIC` pour J2 `0-0 finished validated`) et `8` verrous (`APPROVED_DISCREPANCY_LOCKS`).
5. **Invariants sportifs vérifiés avant travaux** :
   - **J2** `ASEC Mimosas – Stella Club` (`match:2026-2027:j2:asec-mimosas-vs-stella-club`) : **`0–0, finished, validated`**.
   - **J5** `SOL FC – ES Agboville` (`match:2026-2027:j5:sol-fc-vs-es-agboville`) : **`1–1, pending`**.

### 1.2 Manques identifiés lors de l'audit
1. `src/routes/administration.tsx` n'était qu'un écran statique en lecture seule sans authentification ni actions d'administration.
2. Aucune table de gouvernance dynamique pour gérer les alias de clubs, leur cycle de validation (`proposed` / `approved` / `rejected` / `deactivated`), l'historique des modifications et la détection de collisions en base.
3. Aucun endpoint API sécurisé (`/api/admin/governance` et `/api/internal/approved-aliases`) pour piloter les alias, les propositions d'anomalies, l'arbitrage des matchs et les relances contrôlées.
4. Aucun module unifié de détection des `9` familles d'anomalies avec indice de confiance et preuves séparées de la validation humaine.
5. `admin-auth.ts` renvoyait uniquement un booléen sans distinguer explicitement `401` vs `403` ni exposer l'acteur authentifié pour l'audit.

---

## 2. Nouvelles fonctionnalités développées

### 2.1 Interface back-office `/administration` (`src/routes/administration.tsx`, `src/components/admin/*`)
- Respecte la direction artistique ONZE CI (typographie, palette, cartes structurées, lisible sur mobile et desktop avec rail latéral desktop et barre d'onglets mobile).
- Organisée en **7 sections métier cohérentes** :
  1. **Vue générale** : alertes prioritaires, file des interventions humaines requises, rappel des invariants J2/J5 et du blocage strict STAGING/Production.
  2. **Clubs et identités** : consultation et recherche des `21` clubs canoniques, affichage des noms officiels/courts/alias avec provenance et valeurs sources brutes, file de validation des alias proposés (incluant `stars olympic football club dabobo → sol-fc`), ajout, édition, rattachement à un club existant, désactivation/suppression selon les règles d'historique, alerte de collision et interdiction stricte de fusion automatique.
  3. **Joueurs** : quarantaine et vérification de provenance/appartenance club sans validation spéculative.
  4. **Matchs et résultats** : état de validation des rencontres, provenance multi-sources et raccourci direct vers l'arbitrage.
  5. **Arbitrages (Centre d'arbitrage des matchs)** : comparaison des scores par source, dates/statuts, snapshots et URLs de preuves, divergences, historique des versions et décisions antérieures ; actions `Accepter une source`, `Corriger le score`, `Maintenir en attente`, `Refuser la proposition` avec justification obligatoire (≥ 8 caractères), verrouillage Phase 3.17 sur J2 et J5, et blocage de toute validation fondée uniquement sur les calculs de classement.
  6. **Sources et collectes** : santé des sources (`10namic`, `afad`, `asec`, `fifciv`), détecteur automatique des `9` types d'anomalies (confiance + preuves + statut séparé de la validation éditoriale), lancement contrôlé du scanner Python `onze_scraper.anomalies`, collecte `--dry-run` et diagnostic STAGING lecture seule.
  7. **Historique et audit** : journal immuable des actions d'administration avec acteur, justification, horodatage et état avant/après, plus liste de contrôle des migrations SQL locales proposées.

### 2.2 Authentification, APIs serveur & moteur de gouvernance (`src/lib/server/*`, `src/routes/api.*.ts`)
- **`src/lib/server/admin-auth.ts`** : ajout de `authenticateSupabaseAdminRequest` (`401` si jeton absent/invalide, `403` si `app_metadata.role !== 'admin'`, insensible à `user_metadata`) et `verifyCollectorOrAdminRequest` (jeton constant-time `x-onze-collector-token` ou JWT admin).
- **`src/lib/server/admin-governance.ts`** : registre local isolé non destructif (`ONZE_ADMIN_GOVERNANCE_PATH` ou répertoire temporaire système) garantissant zéro écriture STAGING/Production durant la Phase 3.17, gestion des alias avec contrôle d'unicité/collision et historique, protection anti-fusion `merge_clubs`, protection stricte des invariants J2 et J5, invocation sécurisée du scanner Python et de `runStagingPipelineFromServer({ mode: 'dry-run' })`.
- **`src/routes/api.admin.governance.ts`** (`/api/admin/governance`) : lecture et actions d'administration protégées fail-closed.
- **`src/routes/api.internal.approved-aliases.ts`** (`/api/internal/approved-aliases`) : interface serveur sécurisée exposant uniquement les alias `approved` au collecteur Python.

### 2.3 Collecteur Python dynamique et détection des anomalies (`scraper/onze_scraper/*`)
- **`canonical.py`** : `DynamicAliasRegistry`, `AliasRule`, `AliasCollisionError`, détection de collision, désactivation traçable conservant l'historique, loaders sécurisés HTTPS/PostgREST/JSON (`load_approved_aliases_from_server`, `load_approved_aliases_from_postgrest`, `load_approved_aliases_from_json`, `build_runtime_alias_registry`), rétrocompatibilité totale de `normalize_club_name(raw_name, *, registry=None)`.
- **`anomalies.py`** : détection systématique des **9 catégories** (`unknown_club`, `unknown_player`, `probable_alias`, `potential_duplicate`, `divergent_score`, `inconsistent_standing`, `unreliable_match_status`, `stale_season_data`, `source_inaccessible`), avec score de confiance, preuves et indicateurs explicites `editorial_validated = False` / `requires_human_validation = True`.
- **`editorial_decisions.py`** : constantes `PROTECTED_PHASE317_MATCH_KEYS`, `validate_editorial_decision_safety()` (bloque l'auto-validation depuis le seul classement et le contournement de J2/J5), `merge_editorial_decisions()`, `export_editorial_registry_snapshot()`.
- **`pipeline.py`** : support optionnel `--alias-file` et variable `ONZE_APPROVED_ALIASES_URL`, plus métriques `dynamic_aliases_loaded` et `anomalies_detected` dans le résumé JSON.

---

## 3. Liste des fichiers créés et modifiés

### Fichiers créés
- `supabase/proposals/20261217000000_admin_governance_pre_audit.sql`
- `supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql`
- `scraper/onze_scraper/anomalies.py`
- `src/lib/admin-types.ts`
- `src/lib/server/admin-governance.ts`
- `src/routes/api.admin.governance.ts`
- `src/routes/api.internal.approved-aliases.ts`
- `src/components/admin/clubs-aliases-panel.tsx`
- `src/components/admin/arbitration-matches-panel.tsx`
- `src/components/admin/anomalies-players-sources-audit.tsx`
- `src/components/admin/admin-workspace.tsx`
- `scraper/tests/test_phase317_admin_governance.py`
- `scraper/tests/test_admin_permissions_and_governance.mjs`
- `docs/audits/phase-3.17-admin-autonome.md` (ce rapport)

### Fichiers modifiés
- `.env.example` (documentation des variables serveur optionnelles `ONZE_APPROVED_ALIASES_URL` et `ONZE_INTERNAL_COLLECTOR_TOKEN`, sans secret)
- `tsconfig.json` (ajout de `"allowImportingTsExtensions": true` compatible avec `noEmit: true` et Node `--experimental-strip-types`)
- `scraper/onze_scraper/canonical.py`
- `scraper/onze_scraper/editorial_decisions.py`
- `scraper/onze_scraper/pipeline.py`
- `src/lib/server/admin-auth.ts`
- `src/lib/server/python-scraper-bridge.ts`
- `src/routes/administration.tsx`
- `src/routeTree.gen.ts` (régénéré pour inclure `/api/admin/governance` et `/api/internal/approved-aliases`)

*(Aucun fichier de Production, aucune Edge Function `sync-ligue1` V6, ni aucune donnée sportive STAGING/Production n'ont été modifiés.)*

---

## 4. Migrations Supabase proposées (NON APPLIQUÉES)

Les scripts suivants ont été préparés localement dans `supabase/proposals/` mais **n'ont pas été exécutés sur STAGING ni sur Production** :

1. **`supabase/proposals/20261217000000_admin_governance_pre_audit.sql`** *(lecture seule)* :
   - Vérifie l'état initial de J2 (`match:2026-2027:j2:asec-mimosas-vs-stella-club`), J5 (`match:2026-2027:j5:sol-fc-vs-es-agboville`) et l'absence de conflit avec les tables existantes.
2. **`supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql`** *(additif et transactionnel)* :
   - Fonction `public.is_onze_admin()` lisant exclusivement `auth.jwt()->'app_metadata'` (`role = 'admin'` ou `roles ? 'admin'`).
   - Tables : `admin_club_identities`, `admin_club_aliases` (avec contrainte partielle anti-collision `uq_admin_club_aliases_active_normalized` sur `(normalized_alias)` pour `validation_status = 'approved'`), `admin_club_alias_history`, `admin_anomaly_proposals` (contraintes `chk_anomaly_editorial_separation` et `chk_anomaly_review_traceable`), `admin_editorial_decisions`, `admin_audit_logs` (rendue immuable par trigger `trg_admin_audit_logs_immutable`).
   - RPC serveur sécurisée `public.get_approved_club_aliases()` réservée exclusivement à `service_role`.
   - RLS activée et `anon` / `public` révoqués sur l'ensemble des 6 tables.

---

## 5. Protections de sécurité et invariants vérifiés

| Protection | Mécanisme vérifié |
| --- | --- |
| **RBAC strict côté serveur** | Vérification systématique via Supabase Auth (`/auth/v1/user`) et `app_metadata` uniquement ; `user_metadata` ignoré ; réponses explicites `401` / `403`. |
| **Protection des clés secrètes** | `SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_PG_DSN` et `ONZE_INTERNAL_COLLECTOR_TOKEN` absents de tout bundle client `.output/public/assets/` (`CLEAN_PUBLIC_ASSETS`). |
| **RLS & séparation des rôles** | Scripts SQL proposés révoquant `public` et `anon`, limitant la lecture JWT aux administrateurs `is_onze_admin()` et la RPC collecteur à `service_role`. |
| **Anti-collision & anti-fusion** | Index unique partiel + validation applicative (`409 Conflict` sur alias actif déjà attribué à un autre club) ; refus strict (`400`) de toute fusion automatique de clubs. |
| **Historique & traçabilité** | Désactivation conservatrice (`deactivated`) des alias déjà approuvés/historiques ; journal d'audit append-only ; versionnement complet des arbitrages avec justification obligatoire. |
| **Invariants sportifs & humains** | J2 (`0-0 finished validated`) et J5 (`1-1 pending`) verrouillés (`403`) ; aucune auto-validation depuis les calculs de classement (`400` / `ValueError`) ; propositions d'anomalies séparées des décisions éditoriales ; zéro écriture STAGING/Production et `sync-ligue1` V6 intact. |

---

## 6. Résultats des tests et vérifications exécutés

| Contrôle | Commande exécutée | Résultat vérifié |
| --- | --- | --- |
| **Suite complète Python (`unittest`)** | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -v` | **PASS — `67/67` tests OK** (`6.612s`, incluant les `4` suites Phase 3.17 gouvernance dynamique, 9 catégories d'anomalies, garde-fous J2/J5/classement et validation SQL RLS) |
| **Compilation bytecode Python** | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **PASS — code de sortie `0`** |
| **Tests Node permissions, alias, collisions & arbitrage** | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs scraper/tests/test_admin_permissions_and_governance.mjs` | **PASS — `7/7` tests OK** (`1352.88ms`, couvrant `401`/`403`, spoofing `user_metadata`, validation `stars olympic football club dabobo → sol-fc`, collision `409`, anti-fusion `400`, conservation historique, protection J2/J5, blocage auto-validation classement, arbitrage J8 + scanner Python) |
| **Vérification TypeScript** | `npm run typecheck` (`tsc --noEmit`) | **PASS — `0` erreur** |
| **Build complet Vite + Nitro SSR + PWA** | `npm run build` / `compile_applet` | **PASS — client + SSR + Nitro + PWA OK** |
| **Audit absence de secrets dans le bundle client** | `grep` sur `.output/public/assets/` | **PASS — `CLEAN_PUBLIC_ASSETS` (`0` fuite)** |

*(Note technique : `package.json` ne définit pas de script `"lint"`, le contrôle statique étant assuré par `tsc --noEmit`.)*

---

## 7. Opérations nécessitant une autorisation ultérieure

1. **Application de la migration SQL sur STAGING** : exécuter d'abord `supabase/proposals/20261217000000_admin_governance_pre_audit.sql`, puis `supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql` sur STAGING uniquement après accord explicite.
2. **Provisionnement des administrateurs Supabase Auth** : attribuer `app_metadata: { "role": "admin" }` côté serveur aux comptes éditeurs autorisés et configurer `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` (ou `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` côté serveur) pour l'environnement cible.
3. **Branchement de persistance STAGING PostgreSQL** : une fois la migration STAGING appliquée, raccorder `src/lib/server/admin-governance.ts` à `admin_*` dans STAGING en remplacement du registre local sandbox, et configurer `ONZE_APPROVED_ALIASES_URL` + `ONZE_INTERNAL_COLLECTOR_TOKEN` pour le collecteur.
4. **Arbitrage humain futur de J5 (`SOL FC – ES Agboville`)** : conserver à `1–1, pending` tant qu'aucune source officielle primaire corroborante n'est validée par un administrateur.
5. **Contrôle de version et déploiement** : tout `git commit`, `push` ou déploiement reste soumis à validation préalable.
