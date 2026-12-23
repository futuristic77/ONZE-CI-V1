# ONZE CI — Phase 3.23 : Déploiement contrôlé du back-office et initialisation administrateur sur Supabase STAGING

- **Date** : 2026-12-20
- **Projet STAGING autorisé** : `rolpapzbszmfdhrfqkfy` (`https://rolpapzbszmfdhrfqkfy.supabase.co`)
- **Production strictement interdite** : `nbstkcvovldxjqddvrvn` (aucune connexion, aucune requête, aucune migration, aucun fallback)
- **Autorisation** : écritures additives et réversibles explicitement autorisées sur STAGING uniquement
- **Verdict final** : **`DÉPLOIEMENT PARTIEL — ACTIONS RESTANTES`**
  - Base de données STAGING, 6 tables `admin_*`, 5 RPC atomiques `admin_rpc_*`, correctif d'immuabilité historique des alias, durcissement du trigger `ingest_discrepancies_ensure_key()`, client navigateur STAGING dans Vite dev et tests d'intégration réels : **déployés et vérifiés**.
  - Création du premier compte admin (`auth.users`) : **reportée** car `STAGING_ADMIN_EMAIL` et `STAGING_ADMIN_PASSWORD` ne sont pas présents dans l'environnement (aucun identifiant inventé).
  - Activation de `ONZE_ADMIN_USE_ATOMIC_RPCS=1` dans les secrets runtime externes : **non activée** (variable absente de l'environnement externe ; prête à être activée).

---

## 1. Résumé exécutif

La Phase 3.23 a déployé avec succès les fondations complètes du back-office `/administration` sur Supabase STAGING (`rolpapzbszmfdhrfqkfy`, PostgreSQL `17.12`), protégées par une sauvegarde cohérente préalable (`BEGIN READ ONLY`, `2 036 792` octets, mode `0600`), un contrôle TLSv1.3 épinglé (`Supabase Root 2021 CA` SHA-256 vérifié) et des vérifications PostgreSQL après chaque migration.

Deux améliorations réelles supplémentaires ont été démontrées et appliquées de manière additive et réversible :
1. **Correctif FK immuable `admin_club_alias_history`** (`20261220000000`) : les smoke tests transactionnels PostgreSQL `17.12` ont révélé qu'une FK `ON DELETE SET NULL` entrait en conflit avec le trigger d'immuabilité `trg_admin_club_alias_history_immutable` lors de `admin_rpc_delete_draft_alias()` (`P0001`). La FK a été retirée pour préserver à jamais l'UUID `alias_id` dans l'historique immuable, et `prevent_admin_audit_mutation()` affiche désormais `tg_table_schema.tg_table_name`.
2. **Durcissement ciblé de `ingest_discrepancies_ensure_key()`** (`20261220000001`) : après preuve de non-régression sous `SET LOCAL ROLE service_role` (insertion et génération SHA-256 64 hex valides), l'exécution a été révoquée à `PUBLIC`, `anon` et `authenticated` et conservée uniquement pour `postgres` et `service_role`.

Le client navigateur `/administration` reçoit désormais en dev uniquement l'URL STAGING vérifiée et la clé `sb_publishable_*` (zéro clé secrète exposée, client public Production inchangé), et **14/14 smoke tests transactionnels RPC** ainsi que **toutes les suites locales et vérifications HTTP live** sont passés.

---

## 2. Confirmation de l'identité STAGING

| Contrôle | Résultat |
| --- | --- |
| `resolveStrictStagingAuthConfig(env)` | `ok: true`, `projectRef: "rolpapzbszmfdhrfqkfy"`, `productionViolation: false` |
| Hôte PostgreSQL (session pooler) | `aws-0-eu-west-1.pooler.supabase.com:5432` (base `postgres`, rôle `postgres`) |
| Protocole TLS & suite | `TLSv1.3` / `TLS_AES_256_GCM_SHA384` |
| Vérification certificat | `tlsAuthorized: true`, `caSha256Verified: true` (`Supabase Root 2021 CA`) |
| Version PostgreSQL | `17.12` |
| `search_path` session | `"$user", public, extensions` |
| Isolation vs Production (`nbstkcvovldxjqddvrvn`) | `100 %` isolée (aucune collision d'URL, réf, DSN ni clé) |

---

## 3. État des variables d'environnement

Aucune valeur secrète n'est affichée ni journalisée.

| Variable | Présente | Rôle / État |
| --- | :---: | --- |
| `STAGING_PG_DSN` | Oui | Serveur uniquement, session pooler TLS stricte |
| `STAGING_SUPABASE_URL` | Oui | Serveur uniquement (`https://rolpapzbszmfdhrfqkfy.supabase.co`) |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | Oui | Serveur uniquement (`sb_secret_*`) |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | Oui | Serveur uniquement (`sb_publishable_*`) |
| `NEXT_PUBLIC_STAGING_SUPABASE_URL` | Non (env externe) | Propagée dynamiquement en mémoire par `vite.config.ts` depuis `STAGING_SUPABASE_URL` vérifiée |
| `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` | Non (env externe) | Propagée dynamiquement en mémoire par `vite.config.ts` si préfixe `sb_publishable_` |
| `STAGING_ADMIN_EMAIL` | **Non** | Absente — création du premier compte admin reportée |
| `STAGING_ADMIN_PASSWORD` | **Non** | Absente — création du premier compte admin reportée |
| `ONZE_ADMIN_USE_ATOMIC_RPCS` | **Non** | Non définie dans l'env runtime externe (les 5 RPC sont déployées et prêtes) |

---

## 4. État de la sauvegarde préalable

- **Méthode** : snapshot logique cohérent exécuté dans une transaction `BEGIN READ ONLY` (zéro écriture Production, zéro donnée Auth).
- **Emplacement local** : `/tmp/onze-ci-staging-phase323-backup-20261220.json`
- **Taille / permissions** : `2 036 792` octets, mode `0600`
- **Lisibilité vérifiée** : `verifiedReadable: true` (relecture JSON complète validée)
- **Tables incluses (8)** :
  - `ingest_runs` (`4`)
  - `ingest_raw_snapshots` (`6`)
  - `ingest_staging_clubs` (`27`)
  - `ingest_staging_players` (`61`)
  - `ingest_staging_matches` (`171` versions / `80` actives)
  - `ingest_staging_standings` (`33`)
  - `ingest_discrepancies` (`4`)
  - `ingest_error_logs` (`20`)
- **Métadonnées de schéma incluses** : `tables_rls`, `policies`, `functions` du schéma `public`.
- **Schémas exclus** : `auth.*` (0 utilisateur vérifié), `storage.*`, `vault.*`.

---

## 5. Migrations inspectées

- **Déjà présente dans `supabase/migrations/`** : `20261214000000_ligue1_scraping_staging.sql` (base `ingest_*`, déjà appliquée sur STAGING — non rejouée).
- **Propositions `supabase/proposals/` conservées intactes** :
  - `20261217000000_admin_governance_pre_audit.sql` (diagnostic lecture seule)
  - `20261217000000_admin_governance_autonome_proposed.sql` (promue)
  - `20261217000001_admin_governance_v2_hardening_proposed.sql` (promue)
  - `20261217000002_admin_governance_seed_clubs_proposed.sql` (promue)
  - `20261217000003_admin_governance_atomic_rpcs_proposed.sql` (promue)
  - `20261217000000_admin_governance_post_verify.sql` (vérification lecture seule)
  - `20261217000000_admin_governance_rollback.sql` & `20261217000003_admin_governance_atomic_rpcs_rollback.sql` (rollbacks vérifiés)
  - `20261219000000_phase321_staging_complete_preflight_readonly.sql` (**non appliquée**, diagnostic uniquement)
  - Propositions historiques `20261215*` (hors périmètre Phase 3.23 — non rejouées)
- **Table `supabase_migrations.schema_migrations`** : absente / vide avant déploiement (`[]`).

---

## 6. Migrations réellement appliquées & 7. Ordre d'application & 8. Résultats

Toutes les propositions originales ont été conservées intactes dans `supabase/proposals/` et promues en migrations versionnées dans `supabase/migrations/`.

| Ordre | Migration versionnée (`supabase/migrations/`) | Durée | Résultat vérifié en PG 17.12 |
| :---: | --- | :---: | --- |
| 1 | `20261217000000_admin_governance_autonome.sql` | `507 ms` | **APPLIQUÉE & VÉRIFIÉE** — 6 tables `admin_*`, RLS actif, 0 grant excessif, 3 fonctions |
| 2 | `20261217000001_admin_governance_v2_hardening.sql` | `25 ms` | **APPLIQUÉE & VÉRIFIÉE** — contraintes métier, triggers immuabilité, `get_admin_governance_counts()` |
| 3 | `20261217000002_admin_governance_seed_clubs.sql` | `25 ms` | **APPLIQUÉE & VÉRIFIÉE** — 21 clubs canoniques + 1 alias `sol-fc` en `proposed` (`0.96`) |
| 4 | `20261217000003_admin_governance_atomic_rpcs.sql` | `28 ms` | **APPLIQUÉE & VÉRIFIÉE** — 5 RPC `admin_rpc_*` (`SECURITY INVOKER`, `service_role` seul) |
| 5 | `20261220000000_admin_alias_history_immutable_fk_fix.sql` | OK | **APPLIQUÉE & VÉRIFIÉE** — FK `ON DELETE SET NULL` retirée, UUID `alias_id` préservé, message d'erreur dynamique |
| 6 | `20261220000001_ingest_discrepancies_trigger_grant_fix.sql` | `17 ms` | **APPLIQUÉE & VÉRIFIÉE** — `EXECUTE` retiré à `PUBLIC`/`anon`/`authenticated` |

**Migrations NON appliquées** :
- `20261219000000_phase321_staging_complete_preflight_readonly.sql` (diagnostic uniquement).
- `20261215*` (propositions historiques `ingest_*` hors périmètre).

---

## 9. État des tables `admin_*`

| Table | RLS | Policies | Grants `authenticated` | Grants `anon` / `PUBLIC` | Lignes |
| --- | :---: | --- | :---: | :---: | :---: |
| `admin_club_identities` | `true` | `service_role_all`, `admin_jwt_select` | `SELECT` uniquement | Aucun | `21` |
| `admin_club_aliases` | `true` | `service_role_all`, `admin_jwt_select` | `SELECT` uniquement | Aucun | `1` (`proposed`) |
| `admin_club_alias_history` | `true` | `service_role_all`, `admin_jwt_select` | `SELECT` uniquement | Aucun | `0` |
| `admin_anomaly_proposals` | `true` | `service_role_all`, `admin_jwt_select` | `SELECT` uniquement | Aucun | `0` |
| `admin_editorial_decisions` | `true` | `service_role_all`, `admin_jwt_select` | `SELECT` uniquement | Aucun | `0` |
| `admin_audit_logs` | `true` | `service_role_all`, `admin_jwt_select` | `SELECT` uniquement | Aucun | `0` |

Triggers d'immuabilité actifs (`BEFORE UPDATE` et `BEFORE DELETE`) :
- `trg_admin_audit_logs_immutable` sur `public.admin_audit_logs`
- `trg_admin_club_alias_history_immutable` sur `public.admin_club_alias_history`

---

## 10. État des cinq RPC atomiques et des fonctions utilitaires

| Fonction | Mode | `search_path` | Grantees `EXECUTE` | Statut |
| --- | --- | --- | --- | :---: |
| `admin_rpc_upsert_club_alias(jsonb)` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée & testée** |
| `admin_rpc_delete_draft_alias(jsonb)` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée, corrigée & testée** |
| `admin_rpc_review_anomaly(jsonb)` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée & testée** |
| `admin_rpc_record_match_arbitration(jsonb)` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée & testée** |
| `admin_rpc_upsert_anomalies(jsonb)` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée & testée** |
| `get_admin_governance_counts()` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée & testée** |
| `get_approved_club_aliases()` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée & testée** |
| `prevent_admin_audit_mutation()` | `SECURITY INVOKER` | `public` | `postgres`, `service_role` | **Déployée & testée** |
| `is_onze_admin()` | `SECURITY INVOKER` | `public` | `authenticated`, `postgres`, `service_role` | **Déployée & vérifiée** |

Exposition PostgREST HTTPS vérifiée :
- `GET /rest/v1/admin_club_identities` : `sb_secret_*` → **`200` (21 lignes)** ; `sb_publishable_*` → **`401`**.
- `POST /rest/v1/rpc/get_admin_governance_counts` : `sb_secret_*` → **`200`** ; `sb_publishable_*` → **`401`**.
- `POST /rest/v1/rpc/admin_rpc_delete_draft_alias` : `sb_publishable_*` → **`401`**.

**Activation applicative (`ONZE_ADMIN_USE_ATOMIC_RPCS`)** : les 5 critères techniques sont remplis et vérifiés sur STAGING ; le réglage externe `ONZE_ADMIN_USE_ATOMIC_RPCS=1` n'est pas encore défini dans l'environnement runtime externe (à ajouter dans les secrets serveur STAGING).

---

## 11. État des permissions et RLS

- Zéro table `admin_*` accessible à `PUBLIC` ou `anon` (`anonTableGrantsCount = 0`).
- Zéro privilège d'écriture (`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`) pour `authenticated` sur `admin_*`.
- Aucun `SECURITY DEFINER` créé.
- `is_onze_admin()` inspecte uniquement `auth.jwt()->'app_metadata'`, jamais `user_metadata`.
- Les 8 tables `ingest_*` conservent leurs policies `service_role_all` intactes.

---

## 12. État de l'authentification & 13. Création du premier administrateur & 14. `app_metadata.role`

- `auth.users` sur STAGING : **`0` utilisateur**, **`0` administrateur**.
- Les variables `STAGING_ADMIN_EMAIL` et `STAGING_ADMIN_PASSWORD` sont **absentes** de l'environnement.
- Conformément aux règles de sécurité, **aucun compte fictif ni mot de passe inventé** n'a été créé, et **aucune requête SQL directe** sur `auth.users` n'a été exécutée.
- Un script serveur répétable et sécurisé a été préparé : **`scripts/bootstrap-staging-admin.mjs`** (syntaxe vérifiée via `node --check`). Il :
  - vérifie strictement la cible `rolpapzbszmfdhrfqkfy` (refuse Production et tout autre projet) ;
  - utilise exclusivement l'API Admin officielle Supabase Auth (`/auth/v1/admin/users`) ;
  - écrit `app_metadata: { role: 'admin', roles: ['admin'] }` et vérifie ensuite via `GET /auth/v1/admin/users/{id}` ;
  - ne journalise jamais ni mot de passe ni clé secrète.
- **Login interactif réel** : **non testé** (en attente de création du premier compte admin STAGING).

---

## 15. Configuration du client navigateur & 16. Frontières serveur/navigateur

- `vite.config.ts` propage désormais **uniquement** :
  - `STAGING_SUPABASE_URL` si elle vaut exactement `https://rolpapzbszmfdhrfqkfy.supabase.co` et diffère de l'URL publique Production ;
  - `STAGING_SUPABASE_PUBLISHABLE_KEY` si elle commence strictement par `sb_publishable_`.
- Vérification live après `restart_dev_server` sur `/src/lib/supabase/staging-admin-client.ts` :
  - `status: 200`
  - `hasStagingUrlInjected: true`
  - `hasPublishableKeyInjected: true`
  - `hasSecretKeyLeak: false`
- Scan des **16 bundles JS compilés** (`.output/public/assets/*.js`, `2 130 010` octets) : **`0` fuite de secret serveur** (`STAGING_PG_DSN`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `sb_secret_`, `pooler.supabase.com`, URI `postgres://`, `STAGING_ADMIN_PASSWORD`).
- Client Supabase public Production : **jamais modifié**.

---

## 17. État du mode Sandbox

- Le mode Sandbox local reste **intact et isolé** (aucune suppression, aucun fallback automatique de STAGING vers Sandbox ou Production).
- Tous les tests Sandbox (Node & Python) continuent de passer.

---

## 18. État des 21 clubs & 19. État de l'alias `SOL FC`

- `admin_club_identities` : **`21` clubs canoniques** chargés de façon idempotente.
- `ingest_staging_clubs` : **`27` lignes / `16` clubs observés** strictement **inchangées** (les 5 autres clubs non observés n'ont pas été fabriqués dans `ingest_staging_clubs`).
- `admin_club_aliases` : **`1` alias** : `stars olympic football club dabobo → sol-fc` en statut **`proposed`** (`confidence: 0.96`, non auto-approuvé).
- `get_approved_club_aliases()` : **`0` alias approuvé** à ce stade (conforme à la séparation proposition vs validation humaine).

---

## 20. État J2 et J5 & 21. État `sync-ligue1` V6

Vérifié après **chaque** migration et via `StagingSupabaseGovernanceRepository.loadStore()` en direct :
- **J2** (`match:2026-2027:j2:asec-mimosas-vs-stella-club`) : **`0–0`**, `finished`, **`validated`**, `is_current: true`, `phase317Protected: true` ; écriture bloquée au niveau SQL (`42501 PROTECT_PHASE317_MATCH`).
- **J5** (`match:2026-2027:j5:sol-fc-vs-es-agboville`) : **`1–1`**, `finished`, **`pending`**, `is_current: true`, `phase317Protected: true` ; écriture bloquée au niveau SQL (`42501 PROTECT_PHASE317_MATCH`).
- **`ingest_staging_matches`** : **`80` matchs actifs / `171` versions** (strictement identiques au snapshot préalable).
- **`sync-ligue1` V6** : **non modifié**.

---

## 22. État de `ingest_discrepancies_ensure_key()`

- Dépendance vérifiée : utilisée uniquement par le trigger `trg_ingest_discrepancies_ensure_key` sur `public.ingest_discrepancies` (où seul `service_role` dispose de `INSERT`/`UPDATE`).
- Test de non-régression préalable sous `BEGIN ... ROLLBACK` + `SET LOCAL ROLE service_role` : `anon_exec = false`, `auth_exec = false`, `svc_exec = true`, `triggerFiredUnderServiceRole = true`, `discrepancy_key` SHA-256 (`64` hex) généré.
- Migration `20261220000001_ingest_discrepancies_trigger_grant_fix.sql` appliquée : seuls **`postgres`** et **`service_role`** conservent `EXECUTE`.
- Compteurs `ingest_*` post-durcissement strictement identiques à la sauvegarde (`4, 6, 27, 61, 171, 33, 4, 20`).

---

## 23. Tests exécutés et résultats

| Contrôle | Résultat |
| --- | --- |
| Smoke tests transactionnels PG 17.12 (5 RPC + collisions + J2/J5 + standings + immuabilité) | **14/14 OK** (`ROLLBACK` propre, 0 ligne résiduelle) |
| Test live `StagingSupabaseGovernanceRepository.loadStore()` + `loadApprovedAliases()` | **OK** (`21` clubs, `1` alias `proposed`, `80` matchs, `27` joueurs, J2/J5 protégés) |
| Tests live HTTP `http://127.0.0.1:3000` | `/administration` → **`200`** ; `GET/POST /api/admin/governance` sans token → **`401 MISSING_BEARER_TOKEN`** ; JWT Production factice → **`403 PRODUCTION_JWT_REFUSED`** |
| Tests Python (`unittest discover`) | **80/80 OK** (`12.632s`) |
| `python3 -m compileall -q` | **Exit `0`** |
| Tests Node.js (5 suites) | **19/19 OK** (`5.701s`) |
| `npm run typecheck` (`tsc --noEmit`) | **Exit `0`** |
| `npm run lint` (`lint_applet`) | **Exit `0` (0 violation)** |
| Build Vite / Nitro (`compile_applet`) | **Build succeeded** |
| Syntaxe `scripts/bootstrap-staging-admin.mjs` | **`node --check` OK** |
| Scan secrets bundles JS (16 bundles, `2 130 010` octets) | **0 secret serveur** |

---

## 24. Incidents rencontrés et résolus

1. **Conflit FK `ON DELETE SET NULL` vs trigger d'immuabilité sur `admin_club_alias_history`** : détecté lors du premier smoke test transactionnel (`P0001`). Corrigé proprement par la migration additive `20261220000000_admin_alias_history_immutable_fk_fix.sql` puis re-testé (`14/14 OK`).

---

## 25. Procédures de rollback disponibles (non utilisées)

Aucun rollback global n'a été nécessaire. Scripts disponibles dans `supabase/proposals/` :
- `20261220000001_ingest_discrepancies_trigger_grant_fix_rollback.sql`
- `20261220000000_admin_alias_history_immutable_fk_fix_rollback.sql`
- `20261217000003_admin_governance_atomic_rpcs_rollback.sql`
- `20261217000000_admin_governance_rollback.sql`
- Sauvegarde logique complète des 8 tables `ingest_*` : `/tmp/onze-ci-staging-phase323-backup-20261220.json` (`2 036 792` octets, mode `0600`).

---

## 26. État final de `/administration`

- Interface servie en HTTP `200`, isolée sur Supabase STAGING (`rolpapzbszmfdhrfqkfy`), avec URL et clé publishable injectées en dev (zéro clé secrète).
- Routes API `/api/admin/governance` protégées en *fail-closed* (`401`/`403` confirmés en live).
- Schéma PostgreSQL `admin_*` + 5 RPC atomiques + 21 clubs + alias `sol-fc` (`proposed`) + durcissement `ingest_discrepancies_ensure_key()` déployés et vérifiés.

---

## 27. Blocages restants (manuels / externes)

1. **Création du premier compte administrateur STAGING** : définir `STAGING_ADMIN_EMAIL` et `STAGING_ADMIN_PASSWORD` (12+ caractères) dans l'environnement sécurisé puis exécuter `node scripts/bootstrap-staging-admin.mjs`.
2. **Activation des RPC atomiques en runtime** : ajouter `ONZE_ADMIN_USE_ATOMIC_RPCS=1` dans les variables serveur STAGING pour basculer `StagingSupabaseGovernanceRepository` en mode transactionnel atomique par défaut.
3. **Configuration explicite pour déploiement hors dev** : ajouter `NEXT_PUBLIC_STAGING_SUPABASE_URL` et `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` dans les secrets de build de l'environnement cible si les variables serveur STAGING ne sont pas transmises à l'étape de build.
4. **Dépôt Git local** : `/app/applet` reste `NO_GIT` (aucun `git init` lancé).

---

## 28. Recommandations pour la Phase 3.24

1. Exécuter `scripts/bootstrap-staging-admin.mjs` avec les vrais identifiants STAGING et vérifier la connexion interactive complète sur `/administration` (login, `GET/POST /api/admin/governance`, déconnexion et purge de session `onze-ci-admin-staging-auth`).
2. Activer `ONZE_ADMIN_USE_ATOMIC_RPCS=1` côté serveur STAGING et effectuer un cycle complet de gouvernance de bout en bout (proposition d'alias de test → validation → désactivation → vérification journal d'audit immuable).
3. Arbitrer humainement la proposition `stars olympic football club dabobo → sol-fc` si elle doit passer de `proposed` à `approved`, sans toucher aux invariants J2 (`0–0 validated`) et J5 (`1–1 pending`).
4. Conserver `nbstkcvovldxjqddvrvn` (Production) hors périmètre tant que la validation STAGING de bout en bout n'est pas clôturée.
