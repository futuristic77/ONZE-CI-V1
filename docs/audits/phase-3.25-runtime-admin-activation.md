# ONZE CI — Phase 3.25 : Configuration du runtime, initialisation admin et activation contrôlée STAGING

- **Date** : 2026-12-20
- **Dépôt** : `futuristic77/ONZE-CI-V1` (état local sans répertoire `.git` — `NO_GIT`)
- **Projet STAGING autorisé** : `rolpapzbszmfdhrfqkfy` (`https://rolpapzbszmfdhrfqkfy.supabase.co`)
- **Production strictement interdite** : `nbstkcvovldxjqddvrvn` (zéro contact, zéro requête, zéro écriture, zéro fallback)
- **Verdict final** : **`DÉPLOIEMENT PARTIEL — IDENTIFIANTS ADMINISTRATEUR MANQUANTS`**

---

## 1. Inventaire des variables d'environnement (valeurs jamais affichées)

Inspection réalisée sur les variables disponibles dans le processus Vite/serveur et les fichiers du projet (`.env.example`, `.env.staging.example`). Aucun mécanisme applicatif ne permet d'écrire directement dans le coffre de secrets externe de Google AI Studio.

| Variable | Présente (env brut) | Propagée / État |
| --- | :---: | --- |
| `STAGING_SUPABASE_URL` | **Oui** | Présente côté serveur (`https://rolpapzbszmfdhrfqkfy.supabase.co`) |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | **Oui** | Présente côté serveur (`sb_publishable_*`) |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | **Oui** | Présente côté serveur uniquement (`sb_secret_*`) |
| `STAGING_PG_DSN` | **Oui** | Présente côté serveur uniquement (TLSv1.3 épinglé CA vérifié) |
| `NEXT_PUBLIC_STAGING_SUPABASE_URL` | Non | **Propagée dynamiquement en mémoire** par `vite.config.ts` depuis `STAGING_SUPABASE_URL` vérifiée |
| `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` | Non | **Propagée dynamiquement en mémoire** par `vite.config.ts` depuis `STAGING_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_*`) |
| `STAGING_ADMIN_EMAIL` | **Non** | **Absente** — aucun identifiant inventé |
| `STAGING_ADMIN_PASSWORD` | **Non** | **Absente** — aucun mot de passe inventé |
| `ONZE_ADMIN_STORAGE_MODE` | **Non** | **Absente** — conservée au mode sûr `'sandbox'` tant que l'admin n'est pas initialisé |
| `ONZE_ADMIN_USE_ATOMIC_RPCS` | **Non** | **Absente** — RPC prêtes côté STAGING, activation différée à la bascule STAGING |
| `ONZE_INTERNAL_COLLECTOR_TOKEN` | **Non** | **Absente** — génération CSPRNG côté secrets requise avant activation collecteur machine |

---

## 2. État du premier administrateur et mécanisme de bootstrap sécurisé

- **Vérification STAGING (`BEGIN READ ONLY`)** : `auth.users = 0`, `admin_count = 0`.
- **Absence d'adresse prédéfinie** : aucune adresse `STAGING_ADMIN_EMAIL` ni mot de passe `STAGING_ADMIN_PASSWORD` n'est définie dans les secrets runtime ou la documentation (l'e-mail développeur AI Studio n'a pas été utilisé ni supposé comme compte admin STAGING).
- **Durcissement du bootstrap (`scripts/bootstrap-staging-admin.mjs`)** :
  - Limité strictement au **premier administrateur** via pagination complète de `/auth/v1/admin/users` (`page=1..20`).
  - **Fermeture automatique après initialisation** : dès qu'au moins un administrateur existe (`admin_count >= 1`), toute tentative de création ou d'élévation d'un autre compte est refusée en **HTTP `409 BOOTSTRAP_CLOSED_ADMIN_EXISTS`** (une ré-exécution idempotente avec le même premier e-mail retourne `already_initialized_bootstrap_closed` sans écriture).
  - **Aucune création publique d'admin** : aucune route HTTP publique d'inscription n'existe ni côté API ni dans `src/components/admin/admin-workspace.tsx`.
  - Affecte exclusivement `app_metadata: { role: 'admin', roles: ['admin'] }` via l'API Admin Supabase Auth (jamais `user_metadata`, jamais de SQL direct sur `auth.users`), avec mot de passe >= 12 caractères distinct de l'identifiant e-mail et vérification finale par `GET /auth/v1/admin/users/{id}`.

---

## 3. Configuration runtime STAGING & jeton collecteur

- **Template mis à jour** : `.env.staging.example` documente proprement l'ensemble des 11 clés attendues sans aucune valeur secrète.
- **Durcissement de `src/lib/server/admin-auth.ts`** :
  - `constantTimeEqual()` compare désormais des empreintes SHA-256 via `crypto.timingSafeEqual()` (+ contrôle de longueur) afin d'éliminer toute fuite de longueur par chronométrage.
  - `verifyCollectorOrAdminRequest()` refuse explicitement en `401 INVALID_COLLECTOR_TOKEN` tout en-tête `x-onze-collector-token` invalide ou toute configuration faible (`< 16` caractères ou mot réservé de test/démonstration).
- **Activation STAGING (`ONZE_ADMIN_STORAGE_MODE=staging`, `ONZE_ADMIN_USE_ATOMIC_RPCS=1`)** : **non activée** conformément à la règle de sécurité (les identifiants `STAGING_ADMIN_EMAIL` / `STAGING_ADMIN_PASSWORD` et `ONZE_INTERNAL_COLLECTOR_TOKEN` manquent dans le gestionnaire de secrets).

---

## 4. Tests avant activation & vérifications complètes

| Contrôle | Résultat |
| --- | --- |
| `node --check scripts/bootstrap-staging-admin.mjs` + exécution sans identifiants | **OK** (`MISSING_VARIABLES`, `0` utilisateur créé) |
| Connexion PostgreSQL STAGING TLSv1.3 épinglée (`Supabase Root 2021 CA`) | **OK** (`tlsAuthorized: true`, ref `rolpapzbszmfdhrfqkfy`, 0 contact Prod) |
| Test transactionnel `BEGIN ... ROLLBACK` des 5 RPC `admin_rpc_*` sur STAGING | **OK** (`allFiveOk: true`) |
| `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` + `compileall` | **80/80 tests OK** |
| Suite Node (`7` fichiers dont `test_phase325_bootstrap_and_activation.mjs`) | **23/23 tests OK** |
| `tsc --noEmit` + `scripts/lint-security-boundaries.mjs` | **0 erreur, 0 violation** |
| Build Vite (`vite build`) & scan des `16` bundles JS (`.output/public/assets/*.js`) | **Build OK, `0` secret détecté** |
| Contrôle HTTP live (`http://127.0.0.1:3000` après redémarrage) | `/administration` `200`, `/api/admin/governance` `401`, `/api/internal/approved-aliases` `401 INVALID_COLLECTOR_TOKEN` |

---

## 5. Intégrité finale des données STAGING & zéro contact Production

- `auth.users`: `0` (`admin_count`: `0`)
- `admin_club_identities`: `21` · `admin_club_aliases`: `1` (`stars olympic football club dabobo → sol-fc`, `proposed`)
- `admin_audit_logs`: `0` · `admin_editorial_decisions`: `0`
- `ingest_staging_matches`: `80` matchs actifs (`171` versions) · J2 (`0–0`, `finished`, `validated`) et J5 (`1–1`, `finished`, `pending`) intacts · `sync-ligue1` V6 inchangé.
- **Production `nbstkcvovldxjqddvrvn`** : aucun appel, aucune requête, aucun fallback.

---

## 6. Actions externes requises dans Google AI Studio (Settings -> Secrets)

Pour finaliser l'activation complète en environnement STAGING :

1. Renseigner les **2 identifiants personnels du premier administrateur STAGING** :
   - `STAGING_ADMIN_EMAIL` : adresse e-mail choisie pour le premier administrateur
   - `STAGING_ADMIN_PASSWORD` : mot de passe fort (>= 12 caractères)
2. Générer localement un jeton aléatoire cryptographique (sans l'enregistrer dans Git) :
   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```
   et l'ajouter dans les secrets sous `ONZE_INTERNAL_COLLECTOR_TOKEN`.
3. Exécuter une seule fois côté serveur pour créer et verrouiller le premier administrateur :
   ```bash
   node scripts/bootstrap-staging-admin.mjs
   ```
4. Activer dans les secrets runtime (puis redémarrer le runtime) :
   - `ONZE_ADMIN_STORAGE_MODE=staging`
   - `ONZE_ADMIN_USE_ATOMIC_RPCS=1`
5. Tester la connexion réelle sur `/administration` et une opération réversible hors J2/J5.
