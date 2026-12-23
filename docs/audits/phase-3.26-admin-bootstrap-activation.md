# ONZE CI — Phase 3.26 : Bootstrap du premier administrateur et activation finale de STAGING

- **Date** : 2026-12-21
- **Dépôt** : `futuristic77/ONZE-CI-V1` (état local sans répertoire `.git` — `NO_GIT`)
- **Projet STAGING autorisé** : `rolpapzbszmfdhrfqkfy` (`https://rolpapzbszmfdhrfqkfy.supabase.co`, PostgreSQL `17.12`)
- **Production strictement interdite** : `nbstkcvovldxjqddvrvn` (zéro contact, zéro requête, zéro écriture, zéro fallback)
- **Verdict final** : **`TERMINÉ — ADMINISTRATEUR CRÉÉ ET BACK-OFFICE STAGING OPÉRATIONNEL`**

---

## 1. Prévol et présence des secrets (valeurs jamais révélées)

Contrôle exécuté sur les variables d'environnement du processus Vite/serveur et sur la base STAGING en lecture seule (`BEGIN READ ONLY`) :

| Variable / Composant | Statut | Détails vérifiés |
| --- | :---: | --- |
| `STAGING_SUPABASE_URL` | **Présente** | Cible exclusive `rolpapzbszmfdhrfqkfy.supabase.co` (HTTPS, `/auth/v1/settings` HTTP `200`) |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | **Présente** | Clé publique `sb_publishable_*` propagée côté navigateur via `NEXT_PUBLIC_STAGING_*` |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | **Présente** | Strictement confinée côté serveur |
| `STAGING_PG_DSN` | **Présente** | TLSv1.3 épinglé (`Supabase Root 2021 CA`), référence `rolpapzbszmfdhrfqkfy`, 0 référence Production |
| `STAGING_ADMIN_EMAIL` | **Présente** | Format e-mail valide vérifié (non affiché) |
| `STAGING_ADMIN_PASSWORD` | **Présente** | Longueur >= 12 caractères vérifiée (non affiché, ajouté à `redactSecrets`) |
| `ONZE_INTERNAL_COLLECTOR_TOKEN` | **Présente** | Jeton robuste >= 16 caractères hors mots réservés, strictement serveur |
| Node.js & `scripts/bootstrap-staging-admin.mjs` | **OK** | `Node v22.24.0`, `node --check` OK, pagination complète, refus Prod `403`, auto-fermeture `409` |

---

## 2. Création du premier administrateur et verrouillage automatique du bootstrap

- État initial STAGING vérifié avant exécution (`BEGIN READ ONLY`) : `auth.users = 0`, `admin_count = 0`.
- Exécution de `bootstrapFirstStagingAdmin()` (`scripts/bootstrap-staging-admin.mjs`) via l'API Admin officielle Supabase Auth (`POST /auth/v1/admin/users` + vérification `GET /auth/v1/admin/users/{id}`) :
  - **Création** : HTTP `201`, `code = "created_first_admin_and_closed"`, `appRole = "admin"`, `emailConfirmed = true`.
  - **Ré-exécution idempotente** avec le même premier administrateur : HTTP `200`, `code = "already_initialized_bootstrap_closed"`.
  - **Fermeture automatique sur second compte** : tentative avec un deuxième e-mail refusée en **HTTP `409 BOOTSTRAP_CLOSED_ADMIN_EXISTS`**, `bootstrapClosed = true`.
  - **Contrôle PostgreSQL (`BEGIN READ ONLY`)** : `auth.users = 1`, `admin_count = 1` (`raw_app_meta_data->>'role' = 'admin'`), `confirmed_count = 1`, `user_meta_role_count = 0`.

---

## 3. Activation du runtime STAGING et des RPC atomiques

Afin d'activer la persistance réelle STAGING tout en conservant le mode `'sandbox'` pour les tests unitaires isolés sans secrets :

- **`src/lib/server/admin-auth.ts`** : export de `isStrongCollectorToken()` partagé par le contrôle collecteur et la résolution runtime.
- **`src/lib/server/governance/governance-service.ts` & `src/lib/server/admin-governance.ts`** : ajout de `resolveActivatedStagingRuntimeEnv()`, activant `ONZE_ADMIN_STORAGE_MODE=staging` et `ONZE_ADMIN_USE_ATOMIC_RPCS=1` uniquement lorsque `ONZE_ADMIN_STORAGE_MODE` n'est pas surchargé, que la configuration STAGING isolée (`rolpapzbszmfdhrfqkfy`) est complète et que `ONZE_INTERNAL_COLLECTOR_TOKEN` est fort.
- **`src/routes/api.admin.governance.ts` & `src/routes/api.internal.approved-aliases.ts`** : branchement de `resolveActivatedStagingRuntimeEnv()` dans les gestionnaires `Route` HTTP live (compatibilité préservée pour tous les tests passant `sourceEnv`).
- **`vite.config.ts`** : activation en mémoire côté serveur de `ONZE_ADMIN_STORAGE_MODE=staging` et `ONZE_ADMIN_USE_ATOMIC_RPCS=1` au démarrage Vite lorsque les identifiants STAGING et le jeton collecteur sont présents, sans aucune référence à `SUPABASE_SERVICE_ROLE_KEY`.
- **`src/lib/server/python-scraper-bridge.ts`** : ajout de `STAGING_ADMIN_PASSWORD` à `redactSecrets()`.
- Serveur redémarré sur `http://127.0.0.1:3000` et contrôlé après redémarrage.

---

## 4. Validation réelle de l'authentification, des permissions et des mutations

| Contrôle live (`http://127.0.0.1:3000` & STAGING Auth) | Résultat |
| --- | --- |
| `GET /administration` | **HTTP `200`** (aucun secret serveur dans le HTML ni dans les assets JS) |
| Connexion réelle STAGING (`POST /auth/v1/token?grant_type=password`) | **HTTP `200`** (`app_metadata.role = "admin"`, `iss = https://rolpapzbszmfdhrfqkfy.supabase.co/auth/v1`) |
| `GET /api/admin/governance` avec session admin STAGING | **HTTP `200`** (`environmentMode = "staging_supabase"`, `stagingWritesDisabled = false`, `productionWritesDisabled = true`, `21` clubs) |
| `GET /api/internal/staging-status` avec session admin STAGING | **HTTP `200`** (`connection_ok = true`, `migration_applied = true`, `staging_distinct_from_production = true`) |
| Déconnexion (`POST /auth/v1/logout`) puis réutilisation du JWT | **HTTP `401`** (`INVALID_SESSION_TOKEN` sur `/api/admin/governance`) |
| Rejet des jetons invalides / expirés / malformés | **HTTP `401`** (absent, malformé, expiré) |
| Rejet JWT Production (`nbstkcvovldxjqddvrvn`) & `service_role` | **HTTP `403`** (`PRODUCTION_JWT_REFUSED`, `SERVICE_ROLE_TOKEN_FORBIDDEN`) |
| Rejet non-admin / usurpation `user_metadata` (`app_metadata != admin`) | **HTTP `403`** (`ADMIN_ROLE_REQUIRED`, tests serveur + route HTTP) |
| Endpoint collecteur `/api/internal/approved-aliases` | **HTTP `401`** (absent / invalide / faible) · **HTTP `200`** avec `ONZE_INTERNAL_COLLECTOR_TOKEN` (refusé en `401` sur `/api/admin/governance`) |
| Garde-fou J2 (`arbitrate_match`) via API live | **HTTP `403`** (aucune écriture) |
| Test réversible hors données protégées (`add_alias` brouillon + `delete_alias`) | **HTTP `200`**, persistance RPC + audit tracés (`audit_logs = 2`, `alias_history = 2`), brouillon nettoyé (`0` résidu) |
| Contrôle transactionnel `BEGIN ... ROLLBACK` des 5 RPC `admin_rpc_*` sur STAGING | **5/5 OK** (`upsert_club_alias`, `delete_draft_alias`, `upsert_anomalies`, `review_anomaly`, `record_match_arbitration`) |

---

## 5. Non-régression des données et suites de tests complètes

- **État final STAGING vérifié (`BEGIN READ ONLY`)** :
  - `auth.users` : **`1`** (`admin_count = 1`)
  - `admin_club_identities` : **`21`**
  - `admin_club_aliases` : **`1`** (`stars olympic football club dabobo → sol-fc`, `proposed`)
  - `admin_audit_logs` : **`2`** (trace du test réversible `add_alias` / `delete_alias`) · `admin_editorial_decisions` : **`0`**
  - `ingest_staging_matches` : **`80` matchs actifs (`is_current = true`), `171` versions**
  - **J2** (`match:2026-2027:j2:asec-mimosas-vs-stella-club`) : **`0–0`, `finished`, `validated`** (intact)
  - **J5** (`match:2026-2027:j5:sol-fc-vs-es-agboville`) : **`1–1`, `finished`, `pending`** (intact)
  - Tables RLS actives : **`8` `ingest_*` + `6` `admin_*`** · **`5` RPC atomiques `admin_rpc_*`**
- **Suites de tests et vérifications de build** :
  - **Python** (`PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` + `compileall`) : **80/80 tests OK**
  - **Node.js** (`node --test` sur 8 fichiers incluant `test_phase326_runtime_activation.mjs`) : **25/25 tests OK**
  - **TypeScript & sécurité** (`tsc --noEmit` + `scripts/lint-security-boundaries.mjs`) : **0 erreur, 0 violation**
  - **Build complet (`vite build`) & scan de 16 bundles JS** (`.output/public/assets/*.js`) : **Build OK, `0` secret ni pattern `sb_secret_*` détecté**
