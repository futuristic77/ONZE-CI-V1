# ONZE CI — Phase 3.22 : Connexion réelle STAGING, audit du schéma et préparation des migrations

- **Date** : 2026-12-19
- **Projet STAGING autorisé** : `rolpapzbszmfdhrfqkfy` (`https://rolpapzbszmfdhrfqkfy.supabase.co`)
- **Production strictement interdite** : `nbstkcvovldxjqddvrvn` (aucune connexion, aucune lecture, aucune écriture, aucune comparaison distante, aucun fallback)
- **Mode d'exécution distant** : **100 % LECTURE SEULE** (`BEGIN READ ONLY`, `SET LOCAL statement_timeout = 15000`, `ROLLBACK`)
- **Mutations distantes exécutées** : **0** (ni DDL, ni DML, ni migration, ni RPC à effet de bord, `ONZE_ADMIN_USE_ATOMIC_RPCS` non activé)
- **Dépôt Git local** : `NO_GIT` (`/app/applet` n'est pas un dépôt Git ; aucun `git init` exécuté)
- **Rapport de référence** : `docs/audits/phase-3.21-staging-readonly-preflight.md`

---

## 1. Résumé exécutif

La Phase 3.22 a exécuté **la première connexion réelle, chiffrée et strictement en lecture seule** vers Supabase STAGING (`rolpapzbszmfdhrfqkfy`, **PostgreSQL 17.12** via `TLSv1.3` / `TLS_AES_256_GCM_SHA384` et certificat `Supabase Root 2021 CA` vérifié par SHA-256).

- Les **4 variables serveur `STAGING_*`** sont présentes dans le runtime du serveur de développement (format moderne `sb_secret_*` / `sb_publishable_*`), strictement distinctes de la Production et opérationnelles sur PostgreSQL et PostgREST/Auth.
- Les **2 variables navigateur** `NEXT_PUBLIC_STAGING_SUPABASE_URL` et `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` sont **absentes** du runtime actuel (blocage *fail-closed* de la connexion navigateur `/administration`).
- **`auth.users`** sur STAGING contient actuellement **`0` utilisateur** (`0` compte avec `app_metadata.role = 'admin'`).
- Les **8 tables `ingest_*`** sont présentes, protégées par RLS (`service_role_all` uniquement, zéro grant `PUBLIC`/`anon`/`authenticated`), et conformes aux colonnes attendues par `StagingSupabaseGovernanceRepository.loadStore()`.
- Les **6 tables `admin_*`** et **les 5 RPC atomiques `admin_rpc_*`** sont **absentes** (aucune migration `admin_*` encore appliquée).
- Les invariants protégés **J2** (`0–0, finished, validated`) et **J5** (`1–1, finished, pending`) sont **intacts** sur STAGING.
- L'inspection de **`pg_default_acl`** sur STAGING PostgreSQL 17.12 a mis en évidence un défaut réel de privilèges par défaut dans `public` (grants automatiques à `anon` et `authenticated`). Un **correctif local défensif** a été appliqué dans les deux propositions SQL locales `20261217000000` et `20261217000001` (zéro écriture distante).
- **Verdict global** : **`PRÊT SOUS CONDITIONS`** (prêt pour autorisation explicite de migration additive STAGING en Phase 3.23 après ajout des 2 variables navigateur `NEXT_PUBLIC_STAGING_SUPABASE_*` et création d'au moins un compte admin STAGING dans `auth.users`).

---

## 2. Vérification de l'environnement et des variables STAGING

Les valeurs secrètes n'ont **jamais** été affichées ni journalisées. Seules la présence, la conformité structurelle et l'isolation vis-à-vis de la Production ont été contrôlées (dans le runtime du serveur de développement ; le sous-shell bash isolé n'hérite pas automatiquement de ces secrets).

| Variable | Présente | Format / Isolation | Statut |
| --- | :---: | --- | --- |
| `STAGING_PG_DSN` | Oui | URI `postgresql://`, session pooler `*.pooler.supabase.com:5432`, base `postgres`, `sslmode=require`, utilisateur suffixé par `.rolpapzbszmfdhrfqkfy`, sans crochets bruts, sans référence Production | `CONFORME` |
| `STAGING_SUPABASE_URL` | Oui | `https://rolpapzbszmfdhrfqkfy.supabase.co` | `CONFORME` |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | Oui | Clé opaque moderne `sb_secret_*`, distincte de la Production et de la clé publishable | `CONFORME` |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | Oui | Clé opaque moderne `sb_publishable_*`, distincte de la Production | `CONFORME` |
| `NEXT_PUBLIC_STAGING_SUPABASE_URL` | **Non** | Absente de l'environnement du processus runtime | `NON CONFORME` (requis pour login navigateur) |
| `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` | **Non** | Absente de l'environnement du processus runtime | `NON CONFORME` (requis pour login navigateur) |

Controles croisés exécutés :
- `resolveStrictStagingAuthConfig(env)` → `ok: true`, `status: 200`, `projectRef: "rolpapzbszmfdhrfqkfy"`, `isLocalMock: false`, `productionViolation: false`, `missing: []`, `errors: []`.
- `assertStrictStagingPgIsolation(env)` → `stagingDistinctFromProduction: true`.
- Comparaisons d'égalité avec les variables de Production (`url`, `next_public_url`, `service_role_key`, `publishable_key`) et `service_role == publishable` → **toutes `false`**.

---

## 3. Vérification de la connexion PostgreSQL STAGING (TLSv1.3)

Connexion établie via `createStagingPgClient()` (`src/lib/server/staging-pg.ts`) avec épinglage SHA-256 du certificat `Supabase Root 2021 CA` :

- **Protocole TLS** : `TLSv1.3`
- **Suite cryptographique** : `TLS_AES_256_GCM_SHA384`
- **Autorisation TLS** : `authorized: true`, `caSha256Verified: true`
- **Base** : `postgres`
- **Rôle connecté** : `postgres`
- **Version PostgreSQL** : **`17.12`**
- **Transaction** : `transaction_read_only = on` (`BEGIN READ ONLY` + `SET LOCAL statement_timeout = 15000` + `ROLLBACK`)
- **`search_path`** : `"$user", public, extensions`
- **Erreurs** : `0`

---

## 4. Sondes HTTPS PostgREST & Supabase Auth (lecture seule)

| Requête HTTPS sur `rolpapzbszmfdhrfqkfy` | Clé utilisée | Code HTTP | Interprétation |
| --- | --- | :---: | --- |
| `GET /auth/v1/settings` | `sb_publishable_*` | `200` | Auth STAGING accessible avec la clé publishable moderne |
| `GET /auth/v1/admin/users?page=1&per_page=1` | `sb_secret_*` | `200` | API Admin Auth fonctionnelle avec `sb_secret_*` |
| `GET /rest/v1/ingest_staging_matches?select=id&limit=1` | `sb_publishable_*` | `401` | Accès anon/publishable correctement refusé |
| `GET /rest/v1/ingest_staging_matches?select=id&is_current=eq.true&limit=1` (`Prefer: count=exact`) | `sb_secret_*` | `206` | `content-range: 0-0/80` (80 matchs actifs confirmés) |
| `GET /rest/v1/admin_club_identities?select=canonical_slug&limit=1` | `sb_secret_*` | `404` | Confirme que les tables `admin_*` ne sont pas encore créées |

---

## 5. Extensions PostgreSQL installées sur STAGING

| Extension | Version | Compatibilité avec les propositions SQL |
| --- | :---: | --- |
| `pgcrypto` | `1.3` | `CONFORME` (`gen_random_uuid()` et `create extension if not exists pgcrypto;`) |
| `uuid-ossp` | `1.1` | `CONFORME` |
| `plpgsql` | `1.0` | `CONFORME` |
| `pg_stat_statements` | `1.11` | `CONFORME` |
| `supabase_vault` | `0.3.2` | `CONFORME` |

---

## 6. Inventaire des tables distantes (`public`) et volumétrie réelle

**8 tables `ingest_*` présentes ; 0 table `admin_*` présente ; 0 séquence dédiée.**

| Table | Lignes totales | RLS activé | `rls_forced` | Colonnes | Contraintes / Index |
| --- | :---: | :---: | :---: | :---: | --- |
| `ingest_discrepancies` | `4` | `true` | `false` | 19 | PK + 2 FK + 7 CHECK + 4 index |
| `ingest_error_logs` | `20` | `true` | `false` | 11 | PK + 1 index |
| `ingest_raw_snapshots` | `6` | `true` | `false` | 13 | PK + 2 index |
| `ingest_runs` | `4` | `true` | `false` | 15 | PK + 2 index (dont `uq_ingest_runs_active_run_lock`) |
| `ingest_staging_clubs` | `27` | `true` | `false` | 25 | PK + 3 FK + 4 CHECK + 3 index |
| `ingest_staging_matches` | `171` | `true` | `false` | 29 | PK + 3 FK + 8 CHECK + 3 index |
| `ingest_staging_players` | `61` | `true` | `false` | 32 | PK + 3 FK + 7 CHECK + 3 index |
| `ingest_staging_standings` | `33` | `true` | `false` | 31 | PK + 3 FK + 13 CHECK + 4 index (dont `uq_ingest_staging_standings_validated_rank`) |

Total vérifié dans `pg_constraint` : **78 contraintes**. Total dans `pg_indexes` : **25 index**.

---

## 7. Comparaison schéma distant vs `StagingSupabaseGovernanceRepository.loadStore()`

Chaque colonne sélectionnée dans `src/lib/server/governance/staging-repository.ts` (lignes 353–372) a été comparée aux colonnes réelles de STAGING :

- `ingest_staging_matches` : **17/17 colonnes présentes** (`id`, `source`, `url`, `collected_at`, `season`, `validation_status`, `dedupe_key`, `matchday`, `home_club_slug`, `home_club_name`, `away_club_slug`, `away_club_name`, `kickoff_time_label`, `status`, `home_score`, `away_score`, `venue`). → `CONFORME`
- `ingest_staging_players` : **12/12 colonnes présentes** (`id`, `source`, `url`, `season`, `validation_status`, `dedupe_key`, `club_slug`, `club_name`, `club_ownership_verified`, `ownership_note`, `full_name`, `position_label`). → `CONFORME`
- `ingest_discrepancies` : **8/8 colonnes présentes** (`dedupe_key`, `entity_type`, `field_name`, `primary_source`, `primary_value`, `secondary_source`, `secondary_value`, `resolution_status`). → `CONFORME`
- `ingest_error_logs` : **6/6 colonnes présentes** (`source`, `url`, `stage`, `error_type`, `error_message`, `occurred_at`). → `CONFORME`
- Note informative : `ingest_staging_clubs` utilise la colonne `name` (et non `official_name`), mais `loadStore()` lit les identités canoniques depuis `admin_club_identities` (pas depuis `ingest_staging_clubs`). Aucune incompatibilité applicative.

---

## 8. Audit RLS, policies, grants et `pg_default_acl`

### 8.1 Tables `ingest_*` existantes
- Toutes les 8 tables ont `rls_enabled = true`.
- Policy unique sur chacune : `service_role_all` (`PERMISSIVE`, `roles = {service_role}`, `cmd = ALL`, `using = true`, `with_check = true`).
- Privilèges effectifs : **uniquement `service_role`** (`DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE`). **Zéro grant** pour `PUBLIC`, `anon` ou `authenticated`. → `CONFORME`

### 8.2 Fonctions SQL existantes (`5` au total, `0` `admin_rpc_*`)
| Fonction | Mode | `search_path` | Grantees `EXECUTE` | Statut |
| --- | --- | --- | --- | --- |
| `can_promote_staging_record` | `SECURITY INVOKER` | `public` | `service_role` | `CONFORME` |
| `compute_discrepancy_key` | `SECURITY INVOKER` | `public, extensions` | `service_role` | `CONFORME` |
| `ingest_stage_record` | `SECURITY INVOKER` | `public` | `service_role` | `CONFORME` |
| `recover_abandoned_ingest_run` | `SECURITY INVOKER` | `public` | `service_role` | `CONFORME` |
| `ingest_discrepancies_ensure_key` | `SECURITY INVOKER` | `public` | **`PUBLIC`, `anon`, `authenticated`, `service_role`** | `CONFORME SOUS CONDITION` |

Observation : `ingest_discrepancies_ensure_key` est une fonction de trigger (`RETURNS trigger`, attachée `BEFORE INSERT` et `BEFORE UPDATE` sur `ingest_discrepancies` via `trg_ingest_discrepancies_ensure_key`). Elle ne peut pas être appelée directement comme RPC PostgREST, mais devrait être révoquée de `public, anon, authenticated` lors d'un prochain durcissement `ingest_*` pour respecter le principe du moindre privilège.

### 8.3 Constat majeur : `pg_default_acl` sur STAGING PostgreSQL 17.12
Pour les rôles `postgres` et `supabase_admin` dans le schéma `public` :
- **Tables (`r`)** : défaut `arwdDxtm` accordé à `anon`, `authenticated`, `service_role`.
- **Séquences (`S`)** : défaut `rwU` accordé à `anon`, `authenticated`, `service_role`.
- **Fonctions (`f`)** : défaut `X` accordé à `anon`, `authenticated`, `service_role`.

Conséquence directe démontrée sur nos propositions SQL locales `admin_*` : sans `revoke ... from public, anon, authenticated`, toute nouvelle table `admin_*` aurait conservé des droits d'écriture côté `authenticated` (même bloqués par RLS) et `prevent_admin_audit_mutation()` aurait été marquée `EXECUTE` pour `anon` et `authenticated`. **Ce point a été corrigé localement en Phase 3.22 (voir §15).**

---

## 9. État de Supabase Auth (`auth.users`)

Vérification agrégée strictement sans PII (zéro email, zéro UUID, zéro métadonnée exportée) :

- `total_users` : **`0`**
- `admin_role_count` (`app_metadata.role = 'admin'` ou `'admin' ∈ app_metadata.roles`) : **`0`**
- `super_admin_count` : **`0`**

Conséquence : aucun compte administrateur n'existe encore sur STAGING. La création explicite d'au moins un compte admin doté de `app_metadata.role = "admin"` est un **prérequis obligatoire** avant le premier test réel de connexion sur `/administration`.

---

## 10. Audit des matchs protégés J2, J5 et volumétrie matchs

### 10.1 Matchs validés actifs (`2` sur `80`)
- **J1** : `match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas` (`10namic`, `1–0`, `finished`, `validated`, `Stade Charles Konan Banny`).
- **J2 (protégé)** : `match:2026-2027:j2:asec-mimosas-vs-stella-club` (`10namic`, **`0–0`, `finished`, `validated`, `is_current: true`**, `Stade Alassane Ouattara d'Ebimpé`). → **`CONFORME`**

### 10.2 Match J5 (protégé)
- **J5 (protégé)** : `match:2026-2027:j5:sol-fc-vs-es-agboville` (`10namic`, **`1–1`, `finished`, `pending`, `is_current: true`**, `venue: null`). → **`CONFORME`**

### 10.3 Répartition globale `ingest_staging_matches`
- `171` versions totales, **`80` actives (`is_current = true`)** toutes issues de `10namic` : **`2` `validated`**, **`78` `pending`**, `0` `divergent`, `0` `rejected`.

---

## 11. Audit des clubs canoniques, alias `SOL FC` et joueurs

### 11.1 Clubs (`ingest_staging_clubs`) : **16/21 observés**
27 lignes totales, **16 clubs distincts actifs** (tous avec `validation_status = 'pending'`) :
- Présents (16) : `afad-plateau`, `asec-mimosas`, `bouake-fc`, `co-korhogo`, `es-agboville`, `fc-mouna`, `fc-san-pedro`, `isca`, `ofc-adiake`, `soa`, `sol-fc`, `stade-abidjan`, `stella-club`, `us-tchologo`, `yamoussoukro-fc`, `zoman-fc`.
- Absents de `ingest_staging_clubs` par rapport au registre local de 21 clubs (5) : **`asi-abengourou`**, **`denguele-odienne`**, **`es-baffing`**, **`lys-sassandra`**, **`rca`**.
  - Note : le script `20261217000002_admin_governance_seed_clubs_proposed.sql` insère bien les 21 clubs canoniques de façon idempotente dans `admin_club_identities` sans modifier `ingest_staging_clubs`.

### 11.2 Vérification `SOL FC` / `stars olympic football club dabobo`
- Dans `ingest_staging_matches` : `source = '10namic'`, `club_slug = 'sol-fc'`, `club_name = 'SOL FC'` (`10` occurrences).
- Recherche insensible à la casse de `stars`, `dabobo` et `abobo` dans `ingest_staging_clubs`, `ingest_staging_matches` et `ingest_staging_standings` : **`0` occurrence** (la variante `Stars Olympic Football Club d'Abobo` provient de la fiche AFAD historique et restera en statut `proposed` dans le seed jusqu'à validation éditoriale humaine).

### 11.3 Joueurs (`ingest_staging_players`)
- 61 versions totales, **27 actives (`is_current = true`)**, toutes de source `afad` avec `club_ownership_verified = true` : **`6` `pending`**, **`21` `rejected`**.

---

## 12. Audit des classements, divergences, erreurs et runs

- **Classements (`ingest_staging_standings`)** : 33 lignes (`10namic` : 13 `pending`, 3 `validated` ; `afad` : 7 `pending`, 3 `validated`).
- **Divergences (`ingest_discrepancies`)** : 4 lignes totales, **`0` ouverte** (toutes `standing` : 1 `blocking` `accepted_primary`, 1 `blocking` `accepted_secondary`, 2 `warning` `accepted_secondary`).
- **Logs (`ingest_error_logs`)** : 20 lignes (`EditorialArbitrationApplied` : 1× `3.16b` + 3× `3.14b` ; `StandingMatchArithmeticDiagnostic` : 4× `10namic` ; `MatchAmbiguousStatus` : 11× `10namic` ; `SeasonUnverified` : 1× `afad`).
- **Runs (`ingest_runs`)** : 4 lignes (`editorial_arbitration:3.16b` `completed` le `2026-12-17T11:39:24.858Z`, `editorial_arbitration:3.14b` `completed` le `2026-12-17T11:00:25.883Z`, `10namic,afad` 2× `completed_with_warnings` le `2026-12-16T17:04:26.238Z`).
- **Snapshots (`ingest_raw_snapshots`)** : 6 lignes (`afad` : 4 `pending`, `10namic` : 2 `pending`).

---

## 13. Audit de compatibilité des propositions SQL locales vs PostgreSQL 17.12

| Script SQL local | Cible | Idempotent | `BEGIN/COMMIT` | Extensions / FK / Contraintes | Statut |
| --- | --- | :---: | :---: | --- | --- |
| `20261217000000_admin_governance_pre_audit.sql` | Lecture seule | Oui | N/A | N/A | `CONFORME` |
| `20261217000000_admin_governance_autonome_proposed.sql` | 6 tables `admin_*` + 2 fonctions | Oui | Oui | `pgcrypto 1.3` présent, aucune FK vers `ingest_*` | `CONFORME` (corrigé §15) |
| `20261217000001_admin_governance_v2_hardening_proposed.sql` | Contraintes + triggers + `get_admin_governance_counts()` | Oui | Oui | `search_path = public`, `SECURITY INVOKER` | `CONFORME` (corrigé §15) |
| `20261217000002_admin_governance_seed_clubs_proposed.sql` | 21 clubs + alias `sol-fc` (`proposed`) | Oui (`ON CONFLICT`) | Oui | Index partiel `uq_admin_club_aliases_active_normalized` aligné | `CONFORME` |
| `20261217000003_admin_governance_atomic_rpcs_proposed.sql` | 5 RPC atomiques `admin_rpc_*` | Oui (`create or replace`) | Oui | `SECURITY INVOKER`, `service_role` seul, garde-fous J2/J5 SQL | `CONFORME` |
| `20261217000000_admin_governance_rollback.sql` | Suppression propre `admin_*` uniquement | Oui (`if exists`) | Oui | Aucun `CASCADE`, aucune référence `ingest_*` | `CONFORME` |
| `20261217000003_admin_governance_atomic_rpcs_rollback.sql` | Suppression des 5 `admin_rpc_*` | Oui (`if exists`) | Oui | Aucune référence `ingest_*` | `CONFORME` |

---

## 14. Sécurité des RPC et frontière serveur/navigateur

- Aucun `SECURITY DEFINER` dans les propositions `admin_*` ni dans les 5 fonctions existantes sur STAGING.
- Les 5 RPC `admin_rpc_*` révoquent `public, anon, authenticated` et accordent `EXECUTE` uniquement à `service_role`.
- `get_approved_club_aliases()` et `get_admin_governance_counts()` sont réservées à `service_role`.
- `is_onze_admin()` lit uniquement `auth.jwt()->'app_metadata'` (jamais `user_metadata`), révoquée de `public, anon`.
- Les 16 bundles JS clients compilés (`2 129 932` octets) contiennent **`0` secret serveur** (`STAGING_PG_DSN`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `sb_secret_`, `pooler.supabase.com`, URI `postgres://`). Les seules occurrences de chaînes d'identifiants de projet sont les constantes de garde-fou d'isolation côté client.

---

## 15. Corrections locales appliquées en Phase 3.22

Sur la base du constat réel **`pg_default_acl`** sur STAGING PostgreSQL 17.12 (zéro écriture distante) :

1. **`supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql`** :
   - Ajout de `revoke all on function public.prevent_admin_audit_mutation() from public, anon, authenticated;`.
   - Remplacement de `revoke all on table public.%I from public, anon;` par `revoke all on table public.%I from public, anon, authenticated;` suivi de `grant select on table public.%I to authenticated;` (maintient `admin_jwt_select` tout en supprimant les droits d'écriture par défaut accordés à `authenticated` par `pg_default_acl`).
2. **`supabase/proposals/20261217000001_admin_governance_v2_hardening_proposed.sql`** :
   - Mêmes révocations défensives sur `prevent_admin_audit_mutation()` et sur les 6 tables `admin_*`.
3. **`scraper/tests/test_phase318_sql_and_integration_audit.py`** :
   - Ajout de 3 assertions de non-régression couvrant ces révocations explicites.

Le fichier temporaire local de travail (`/tmp/phase322_staging_audit_raw.json`) a été supprimé après inspection (`tmpRawExists: false`).

---

## 16. Résultats complets des vérifications locales

| Contrôle | Commande / Outil | Résultat |
| --- | --- | --- |
| Tests Python | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` | **80/80 OK** (`12.288s`) |
| Compilation bytecode Python | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **Exit `0`** |
| Tests Node.js (5 suites) | `node --test --experimental-strip-types ...` | **19/19 OK** (`4.958s`) |
| Typecheck TypeScript | `npm run typecheck` (`tsc --noEmit`) | **Exit `0`** |
| Lint sécurité & frontières | `lint_applet` (`tsc --noEmit && node scripts/lint-security-boundaries.mjs`) | **Exit `0` (0 violation)** |
| Build complet Vite / Nitro | `compile_applet` | **Build succeeded** |
| Scan secrets bundles JS | 16 fichiers (`.output/public/assets/*.js`, `2 129 932` octets) | **0 secret serveur** |

---

## 17. Matrice de conformité synthétique

| Domaine | Statut | Détail |
| --- | --- | --- |
| Isolation STAGING vs Production | `CONFORME` | Zéro collision d'URL, réf, clé ou DSN |
| Transport TLS PostgreSQL | `CONFORME` | `TLSv1.3` + `Supabase Root 2021 CA` vérifié par SHA-256 |
| Clés modernes `sb_secret_*` / `sb_publishable_*` | `CONFORME` | Validées sur `/auth/v1/*` et `/rest/v1/*` |
| Variables navigateur `NEXT_PUBLIC_STAGING_SUPABASE_*` | `NON CONFORME` | Absentes du runtime actuel (login `/administration` bloqué fail-closed) |
| Compte administrateur STAGING (`auth.users`) | `NON CONFORME` | `0` utilisateur et `0` admin dans `auth.users` |
| Tables `ingest_*` et RLS existantes | `CONFORME` | 8/8 tables, RLS actif, `service_role` uniquement |
| Fonction trigger `ingest_discrepancies_ensure_key` | `CONFORME SOUS CONDITION` | `EXECUTE` accordé à `PUBLIC`/`anon`/`authenticated` par `pg_default_acl` (à restreindre lors d'un durcissement `ingest_*`) |
| Invariants J2 (`0–0 validated`) et J5 (`1–1 pending`) | `CONFORME` | Vérifiés en direct sur STAGING |
| Colonnes attendues par `loadStore()` | `CONFORME` | 100 % alignées sur STAGING PG 17.12 |
| Propositions SQL `admin_*` & `admin_rpc_*` | `CONFORME` | Durcies localement contre `pg_default_acl`, non encore appliquées |
| Bundles JS & absence de fuites | `CONFORME` | 0 secret serveur dans 16 bundles |

---

## 18. Risques résiduels et blocages externes

1. **Bloquant pour le login `/administration` (configuration externe)** : `NEXT_PUBLIC_STAGING_SUPABASE_URL` et `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` ne sont pas encore injectées dans l'environnement runtime.
2. **Bloquant pour la connexion admin (donnée Auth externe)** : `auth.users` sur STAGING est vide (`0` compte admin).
3. **Mineur (durcissement futur `ingest_*`)** : restreindre `EXECUTE` sur `public.ingest_discrepancies_ensure_key()` à `service_role` (hors périmètre des migrations `admin_*`).
4. **Suivi données clubs (non bloquant)** : 5 clubs du registre local de 21 ne sont pas encore apparus dans `ingest_staging_clubs` (`asi-abengourou`, `denguele-odienne`, `es-baffing`, `lys-sassandra`, `rca`).

---

## 19. Écarts vs Phase 3.21

| Point | État Phase 3.21 | État Phase 3.22 |
| --- | --- | --- |
| Connexion distante STAGING | `NON VÉRIFIABLE` (6 vars absentes) | **Exécutée en lecture seule** (PG 17.12, TLSv1.3, 4 vars serveur présentes) |
| Variables navigateur `NEXT_PUBLIC_STAGING_SUPABASE_*` | Absentes | **Toujours absentes** |
| Comptes `auth.users` STAGING | Non vérifiés | **Vérifiés : `0` utilisateur** |
| Grants `pg_default_acl` | Théoriques | **Confirmés sur STAGING + corrigés localement** |
| Invariants J2 / J5 | Vérifiés localement | **Confirmés en direct sur STAGING** |
| Matchs actifs STAGING | 80 (référence historique) | **80 confirmés (`2` validated, `78` pending)** |

---

## 20. Plan de migration STAGING recommandé (Phase 3.23 — NON EXÉCUTÉ)

À n'exécuter **qu'après autorisation humaine explicite** sur `rolpapzbszmfdhrfqkfy` uniquement :

1. Exécuter `20261217000000_admin_governance_pre_audit.sql` (lecture seule, contrôle initial).
2. Appliquer `20261217000000_admin_governance_autonome_proposed.sql` (version durcie Phase 3.22).
3. Appliquer `20261217000001_admin_governance_v2_hardening_proposed.sql` (version durcie Phase 3.22).
4. Appliquer `20261217000002_admin_governance_seed_clubs_proposed.sql` (21 clubs canoniques + alias `sol-fc` en `proposed`).
5. Appliquer `20261217000003_admin_governance_atomic_rpcs_proposed.sql` (5 RPC `admin_rpc_*`).
6. Exécuter `20261217000000_admin_governance_post_verify.sql` (vérification post-migration en lecture seule : J2/J5 intacts, 80 matchs actifs, 6 tables `admin_*`, grants propres).
7. Activer `ONZE_ADMIN_USE_ATOMIC_RPCS=1` côté serveur STAGING **après** validation des 5 RPC.

---

## 21. Procédure de rollback (en cas d'anomalie lors de la Phase 3.23)

1. Exporter en JSON/CSV les 6 tables `admin_*` si des données y ont été saisies.
2. Exécuter `20261217000003_admin_governance_atomic_rpcs_rollback.sql`.
3. Exécuter `20261217000000_admin_governance_rollback.sql` (supprime uniquement les objets `admin_*`, zéro impact sur `ingest_*`, J2/J5 ou `sync-ligue1` V6).
4. Vérifier la remise à zéro via `20261217000000_admin_governance_pre_audit.sql`.

---

## 22. Actions requises côté opérateur avant Phase 3.23

1. Ajouter dans les variables d'environnement STAGING :
   - `NEXT_PUBLIC_STAGING_SUPABASE_URL`
   - `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY`
2. Créer au moins un compte administrateur dans Supabase STAGING Auth (`rolpapzbszmfdhrfqkfy`) avec `app_metadata.role = "admin"`.
3. Autoriser explicitement l'exécution de la séquence additive §20 sur **STAGING uniquement**.

---

## 23. Verdict final Phase 3.22

> **`PRÊT SOUS CONDITIONS`**
>
> La connectivité réelle sécurisée (`TLSv1.3` épinglé), la compatibilité PostgreSQL 17.12, les invariants J2/J5, l'isolation STAGING/Production et les 5 propositions SQL (durcies localement contre `pg_default_acl`) sont **validés**. Aucune migration n'a été appliquée. Le passage à la migration STAGING (Phase 3.23) et à l'activation du login `/administration` est conditionné par : (1) l'autorisation explicite de migration additive, (2) l'ajout des 2 variables navigateur `NEXT_PUBLIC_STAGING_SUPABASE_*`, et (3) la création d'un premier compte admin (`app_metadata.role = "admin"`) dans `auth.users` STAGING.
