# ONZE CI — Phase 3.24 : Finalisation et validation du back-office administrateur

- **Date** : 2026-12-20
- **Dépôt** : `futuristic77/ONZE-CI-V1` (état local workspace sans répertoire `.git` — `NO_GIT`)
- **Projet STAGING autorisé** : `rolpapzbszmfdhrfqkfy` (`https://rolpapzbszmfdhrfqkfy.supabase.co`)
- **Production strictement interdite** : `nbstkcvovldxjqddvrvn` (zéro contact, zéro requête, zéro écriture, zéro fallback)
- **Rapport précédent vérifié** : `docs/audits/phase-3.23-staging-controlled-deployment.md` (intégral, 286 lignes)
- **Verdict Phase 3.24** : **`DÉPLOIEMENT PARTIEL — ACTIONS RESTANTES`**
  - La base Supabase STAGING (`PostgreSQL 17.12`), les 6 tables `admin_*`, les 5 RPC atomiques `admin_rpc_*`, les 8 tables `ingest_*`, les garde-fous RLS/RBAC, les corrections applicatives Phase 3.24, les 80 tests Python, les 21 tests Node, `typecheck`, le build Vite et le scan des 16 bundles JS client sont **validés**.
  - La création du premier compte administrateur (`auth.users = 0`, `admin_count = 0`), l'authentification interactive réelle par mot de passe sur `/administration` et l'activation runtime de `ONZE_ADMIN_STORAGE_MODE=staging` + `ONZE_ADMIN_USE_ATOMIC_RPCS=1` restent **bloquées** par l'absence des variables `STAGING_ADMIN_EMAIL`, `STAGING_ADMIN_PASSWORD`, `ONZE_ADMIN_STORAGE_MODE` et `ONZE_ADMIN_USE_ATOMIC_RPCS` dans l'environnement runtime externe (aucun identifiant ni mot de passe inventé).

---

## 1. Synthèse exécutive et matrice de statut

| Composant / Contrôle | Statut | Justification factuelle |
| --- | :---: | --- |
| Isolation STAGING vs Production (`nbstkcvovldxjqddvrvn`) | **VALIDÉ** | `resolveStrictStagingAuthConfig()` + `staging-pg.ts` (TLSv1.3 épinglé `Supabase Root 2021 CA` SHA-256) vérifiés ; 0 secret/URL Production utilisé. |
| Schéma STAGING Phase 3.23 (`6` tables `admin_*` + `5` RPC `admin_rpc_*` + `2` correctifs `20261220*`) | **VALIDÉ** | RLS actif sur les `14` tables publiques (`6` `admin_*` + `8` `ingest_*`), 0 grant `PUBLIC`/`anon`, `authenticated` limité à `SELECT` sur `admin_*` et `is_onze_admin()`, `EXECUTE` RPC réservé à `service_role` (`SECURITY INVOKER`, `search_path = public`). |
| Smoke tests transactionnels PostgreSQL `17.12` (`BEGIN ... ROLLBACK`) | **VALIDÉ** | **8/8 cas réussis** sur STAGING avec savepoints imbriqués : `admin_rpc_upsert_club_alias`, collision `23505`, acteur manquant `22023`, `admin_rpc_delete_draft_alias` avec préservation UUID `alias_id` + blocage suppression approuvée `42501`, `admin_rpc_upsert_anomalies` + `admin_rpc_review_anomaly`, `admin_rpc_record_match_arbitration` + verrous J2/J5 (`42501`) + refus validation auto classement (`22023`), triggers d'immuabilité (`P0001`), blocage SQL `anon`/`authenticated` (`42501`). |
| Correctifs applicatifs découverts en Phase 3.24 (`4` corrections ciblées) | **VALIDÉ** | Correctif sélecteur exact J2/J5 dans `OverviewPanel`, superposition des décisions éditoriales actives dans `StagingSupabaseGovernanceRepository.loadStore()`, synchronisation du formulaire d'arbitrage et déconnexion propre sur `401`/code d'erreur Auth `403` (hors `403` métier J2/J5), plus libellé dynamique `AuditHistoryPanel`. |
| Intégrité des données sportives STAGING (avant & après tests) | **VALIDÉ** | `80` matchs actifs (`171` versions), J2 (`0-0`, `finished`, `validated`), J5 (`1-1`, `finished`, `pending`), `21` clubs canoniques actifs, `1` alias `stars olympic football club dabobo → sol-fc` (`proposed`, `0.960`), `8` tables `ingest_*` intactes, `0` ligne résiduelle dans les tables de test/audit. |
| Suites locales & sécurité des bundles (`80` Python + `21` Node + `tsc` + `lint` + build) | **VALIDÉ** | `80/80` unittest Python, `compileall`, `21/21` tests Node (dont 2 nouveaux tests Phase 3.24), `tsc --noEmit`, `lint-security-boundaries.mjs` (0 violation), build Vite OK, 0 secret dans les `16` bundles JS sous `.output/public/assets/`. |
| Initialisation du premier administrateur STAGING (`auth.users`) | **BLOQUÉ** | `STAGING_ADMIN_EMAIL` et `STAGING_ADMIN_PASSWORD` absents de l'environnement ; `auth.users` compte `0` utilisateur et `0` administrateur. |
| Connexion interactive navigateur `/administration` avec session STAGING réelle | **NON TESTÉ** | Impossible sans compte admin réel ni identifiants `STAGING_ADMIN_EMAIL` / `STAGING_ADMIN_PASSWORD`. |
| Activation serveur en mode `staging` (`ONZE_ADMIN_STORAGE_MODE=staging` + `ONZE_ADMIN_USE_ATOMIC_RPCS=1`) | **BLOQUÉ** | Variables absentes de l'environnement runtime externe (le code garde le mode `sandbox` par défaut lorsque non défini ; la bascule vers STAGING échoue volontairement *fail-closed* uniquement si activée sans secrets). |

---

## 2. Vérification de l'environnement et des variables

Audit exécuté sans jamais afficher ni journaliser aucune valeur secrète :

| Variable | Statut dans Vite / Serveur | Remarque |
| --- | :---: | --- |
| `STAGING_PG_DSN` | Présente | Pooler `aws-0-eu-west-1.pooler.supabase.com:5432`, projet `rolpapzbszmfdhrfqkfy`, TLSv1.3 `caSha256Verified: true`. |
| `STAGING_SUPABASE_URL` | Présente | `https://rolpapzbszmfdhrfqkfy.supabase.co` |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | Présente | Serveur uniquement (`sb_secret_*`). |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | Présente | Clé publique STAGING (`sb_publishable_*`). |
| `NEXT_PUBLIC_STAGING_SUPABASE_URL` | Propagée en mémoire par `vite.config.ts` | Absente de l'env brut, injectée dynamiquement depuis `STAGING_SUPABASE_URL` vérifiée pour le client navigateur `/administration`. |
| `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` | Propagée en mémoire par `vite.config.ts` | Absente de l'env brut, injectée dynamiquement si préfixe `sb_publishable_`. |
| `STAGING_ADMIN_EMAIL` | **Absente** | Bloque la création du premier admin STAGING sans inventer d'identifiant. |
| `STAGING_ADMIN_PASSWORD` | **Absente** | Bloque la création du premier admin STAGING sans inventer de mot de passe. |
| `ONZE_ADMIN_STORAGE_MODE` | **Absente** | Non définie -> défaut `'sandbox'` sur `/api/admin/governance` tant que l'environnement runtime ne positionne pas `staging`. |
| `ONZE_ADMIN_USE_ATOMIC_RPCS` | **Absente** | Non définie (`0`) -> `StagingSupabaseGovernanceRepository` prêt pour `=1` dès activation runtime. |
| `ONZE_INTERNAL_COLLECTOR_TOKEN` | **Absente** | Route `/api/internal/approved-aliases` reste protégée par JWT admin STAGING tant que le jeton machine n'est pas configuré. |

---

## 3. Audit STAGING réel et validation transactionnelle des 5 RPC (`BEGIN ... ROLLBACK`)

1. **Conformité schéma & RLS (PostgreSQL `17.12`, lecture seule `BEGIN READ ONLY`)** :
   - Les 7 migrations sous `supabase/migrations/` correspondent à l'état déployé en Phase 3.23 (`supabase_migrations.schema_migrations` non utilisée car application directe contrôlée via client PG TLS épinglé).
   - Toutes les **14 tables** (`6` `admin_*` + `8` `ingest_*`) ont `rls_enabled = true`.
   - Aucune permission `PUBLIC` ou `anon` sur les tables ou RPC `admin_*`.
   - Toutes les 5 RPC atomiques (`admin_rpc_upsert_club_alias`, `admin_rpc_delete_draft_alias`, `admin_rpc_review_anomaly`, `admin_rpc_record_match_arbitration`, `admin_rpc_upsert_anomalies`) sont en `SECURITY INVOKER` avec `set search_path = public` et `EXECUTE` réservé à `service_role`.
2. **Smoke tests transactionnels exécutés sur STAGING avec savepoints imbriqués et `ROLLBACK` intégral** :
   - `rpc1_upsert_alias_insert_and_update` : **OK** (insertion `proposed`, passage `approved` avec `decided_by` + `decided_at`, visibilité immédiate dans `get_approved_club_aliases()`).
   - `rpc1_collision_refused` : **OK** (code PostgreSQL `23505` sur doublon d'alias approuvé multi-clubs).
   - `rpc1_missing_actor_refused` : **OK** (code `22023` si `actor_id` vide).
   - `rpc2_delete_draft_preserves_history_and_forbids_approved` : **OK** (`2` entrées conservées dans `admin_club_alias_history` dont `deleted` avec `alias_id` UUID intact grâce au correctif `20261220000000` ; suppression d'un alias `approved` bloquée avec `42501`).
   - `rpc3_and_rpc5_anomalies_upsert_and_review` : **OK** (`admin_rpc_upsert_anomalies` + `admin_rpc_review_anomaly` approuvent atomiquement l'alias lié).
   - `rpc4_match_arbitration_and_guards` : **OK** (arbitrage nominal enregistré ; J2 et J5 bloqués avec `42501` ; validation automatique depuis classement bloquée avec `22023`).
   - `immutability_triggers_block_update_and_delete` : **OK** (`P0001` sur `UPDATE`/`DELETE` `admin_audit_logs` et `DELETE` `admin_club_alias_history`).
   - `rbac_sql_anon_authenticated_blocked_from_rpcs` : **OK** (`42501` sous `SET LOCAL ROLE anon` et `SET LOCAL ROLE authenticated`).
3. **Remarque importante relevée lors des tests RPC** :
   - La contrainte `chk_alias_decision_traceable` exige que `decided_by` **et** `decided_at` soient renseignés simultanément lors de la création/mise à jour d'un alias au statut `approved`/`rejected`/`deactivated`. Vérifié conforme côté serveur dans `governance-service.ts` et `staging-repository.ts`.

---

## 4. Anomalies applicatives identifiées et corrigées en Phase 3.24

Quatre bugs fonctionnels ou d'expérience administrateur découverts pendant l'audit en conditions STAGING réelles (`80` matchs) ont été corrigés :

1. **Sélecteur J2 / J5 approximatif sur la vue générale (`src/components/admin/anomalies-players-sources-audit.tsx`)** :
   - *Avant* : `state.matches.find((m) => m.dedupeKey.includes(':j2:'))` retournait le premier match de J2 (et de J5) sur les 80 matchs STAGING, pas nécessairement les invariants protégés.
   - *Après* : sélection exacte de `match:2026-2027:j2:asec-mimosas-vs-stella-club` et `match:2026-2027:j5:sol-fc-vs-es-agboville` (avec fallback ciblé `:j2:asec-mimosas` / `:j5:sol-fc`).
2. **Superposition des décisions éditoriales absente dans `StagingSupabaseGovernanceRepository.loadStore()` (`src/lib/server/governance/staging-repository.ts`)** :
   - *Avant* : après arbitrage d'un match non protégé en mode STAGING, la décision était enregistrée dans `admin_editorial_decisions`, mais `loadStore()` continuait d'afficher les champs bruts `ingest_staging_matches` + `ingest_discrepancies` au niveau principal de la fiche match et des compteurs KPI.
   - *Après* : la dernière décision active (`is_active !== false`) est appliquée en lecture sur les champs principaux des matchs non protégés (score retenu, statut officiel, `validationStatus`, levée de divergence lorsque validé ou rejeté), tout en laissant J2 et J5 strictement intouchés même en cas de ligne parasite.
3. **Synchronisation du formulaire d'arbitrage (`src/components/admin/arbitration-matches-panel.tsx`)** :
   - *Avant* : les champs `selectedSource`, `homeScore`, `awayScore`, `matchStatus` n'étaient réinitialisés qu'au clic dans la colonne de gauche, pas lors de l'ouverture depuis « Vue générale » (`Consulter`) ou « Matchs et résultats » (`Inspecter`).
   - *Après* : synchronisation réactive via `useEffect` sur changement de `activeMatch`.
4. **Gestion des sessions expirées / refusées en cours de session et libellé d'audit (`src/components/admin/admin-workspace.tsx` + `src/components/admin/anomalies-players-sources-audit.tsx`)** :
   - `handleGovernanceAction()` déconnecte désormais proprement la session et réaffiche le formulaire STAGING en cas de HTTP `401` ou d'un `403` lié à l'authentification (`ADMIN_ROLE_REQUIRED`, `PRODUCTION_JWT_REFUSED`, etc.), sans déconnecter l'administrateur sur un `403` métier (tentative sur J2/J5 protégés).
   - `AuditHistoryPanel` reflète désormais dynamiquement `environmentMode === 'staging_supabase'` vs `local_sandbox_non_destructive`.

---

## 5. Vérifications, tests et contrôle HTTP live après corrections

1. **Tests Python (`80/80` OK + `compileall` OK)** :
   - `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` → **80 tests OK**.
   - `python3 -m compileall -q scraper/onze_scraper scraper/tests` → **0 erreur**.
2. **Tests Node (`21/21` OK)** :
   - `test_node_python_bridge.mjs`, `test_admin_permissions_and_governance.mjs`, `test_phase319_staging_integration.mjs`, `test_phase320_auth_isolation_and_rpcs.mjs`, `test_phase321_preflight_and_fixes.mjs` et le nouveau **`test_phase324_finalization.mjs`** → **21/21 passés**.
3. **TypeScript, lint sécurité & build Vite** :
   - `npm run typecheck` (`tsc --noEmit`) → **0 erreur**.
   - `lint_applet` (`tsc --noEmit && node scripts/lint-security-boundaries.mjs`) → **Security boundary lint OK (0 violations)**.
   - `compile_applet` → **Build succeeded**.
   - Scan des **16 bundles JS** générés sous `.output/public/assets/*.js` → **0 secret serveur**, **0 DSN PG**, **0 clé `sb_secret_*`**.
4. **Contrôle serveur dev HTTP live (`http://127.0.0.1:3000` après `restart_dev_server`)** :
   - `GET /administration` → `200` (portail auth STAGING prêt, `hasConfigWarning: false`).
   - `GET /api/admin/governance` sans jeton → `401 MISSING_BEARER_TOKEN`.
   - `POST /api/admin/governance` sans jeton → `401 MISSING_BEARER_TOKEN`.
   - `GET /api/internal/staging-status` sans jeton → `401 MISSING_BEARER_TOKEN`.
   - `GET /api/internal/approved-aliases` sans jeton → `401 MISSING_BEARER_TOKEN`.
   - `GET /src/lib/supabase/staging-admin-client.ts` → `200`, URL STAGING `rolpapzbszmfdhrfqkfy` + clé `sb_publishable_*`, `hasSecretLeak: false`.
5. **Intégrité finale des données STAGING après tous les contrôles (`BEGIN READ ONLY`)** :
   - `auth.users`: `0`
   - `admin_club_identities`: `21` · `admin_club_aliases`: `1` (`stars olympic football club dabobo → sol-fc`, `proposed`, `0.960`)
   - `admin_club_alias_history`: `0` · `admin_anomaly_proposals`: `0` · `admin_editorial_decisions`: `0` · `admin_audit_logs`: `0`
   - `ingest_runs`: `4` · `ingest_raw_snapshots`: `6` · `ingest_staging_clubs`: `27` · `ingest_staging_players`: `61` · `ingest_staging_matches`: `171` (`80` actifs) · `ingest_staging_standings`: `33` · `ingest_discrepancies`: `4` · `ingest_error_logs`: `20`
   - Invariants : J2 `match:2026-2027:j2:asec-mimosas-vs-stella-club` (`finished`, `0–0`, `validated`) et J5 `match:2026-2027:j5:sol-fc-vs-es-agboville` (`finished`, `1–1`, `pending`) préservés à l'identique.

---

## 6. Actions restantes pour passer en exploitation STAGING complète

1. Définir dans les secrets runtime sécurisés (jamais dans Git) :
   - `STAGING_ADMIN_EMAIL` et `STAGING_ADMIN_PASSWORD` pour initialiser le premier compte administrateur dans `auth.users` STAGING (`app_metadata.role = 'admin'`).
   - `ONZE_ADMIN_STORAGE_MODE=staging` et `ONZE_ADMIN_USE_ATOMIC_RPCS=1` pour basculer `/api/admin/governance` sur la persistance transactionnelle STAGING.
   - `ONZE_INTERNAL_COLLECTOR_TOKEN` pour l'appel machine-à-machine du collecteur Python vers `GET /api/internal/approved-aliases`.
2. Initialiser le compte administrateur via l'API Auth Admin STAGING (`POST /auth/v1/admin/users` ou `scripts/init-staging-admin` avec `app_metadata: { role: 'admin' }`), puis valider la connexion interactive complète sur `/administration`.
3. Synchroniser les fichiers modifiés vers le dépôt Git (`futuristic77/ONZE-CI-V1`) si le workspace courant doit être poussé depuis l'environnement Git externe (aucun dépôt `.git` présent dans `/app/applet`).
