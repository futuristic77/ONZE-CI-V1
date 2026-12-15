# ONZE CI — Guide complet de validation du staging isolé (Phase 3.3)

Ce document décrit la procédure exacte pour finaliser la validation réelle de la Phase 3 sur un projet Supabase **staging totalement indépendant**, sans jamais exposer la production ni modifier `"sync-ligue1"` V6.

---

## 1. Variables staging requises

Configurer ces 4 variables distinctes dans **AI Studio / Vercel / v0 → Settings → Secrets** (ou dans un fichier local non suivi `.env.staging`, basé sur `.env.staging.example`) :

| Variable | Usage | Environnement |
|---|---|---|
| `STAGING_PG_DSN` | Chaîne PostgreSQL du projet staging (`postgresql://...`) | Externe (`psql` / `psycopg`) |
| `STAGING_SUPABASE_URL` | URL REST du projet staging (`https://<staging-ref>.supabase.co`) | Conteneur Vercel/v0 & Externe |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | Clé `service_role` du projet staging | Conteneur Vercel/v0 |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | Clé `anon` / `publishable` du projet staging (tests RLS) | Conteneur Vercel/v0 |

Optionnel pour tester l'authentification admin `200 OK` vs `401` sur le projet staging :
- `STAGING_ADMIN_TEST_JWT` (utilisateur staging dont `app_metadata.role = 'admin'`)
- `STAGING_NONADMIN_TEST_JWT` (utilisateur staging sans rôle admin dans `app_metadata`)

> **Règle stricte :** ne jamais réutiliser l'URL, le `project_ref` ou les clés de production dans les variables `STAGING_*`.

---

## 2. Procédure de vérification d’isolation

Avant toute requête distante, vérifier que les identifiants staging sont distincts de ceux de production :

- `verify_staging_isolation` et `verify_staging_rest_isolation` (`scraper/onze_scraper/run_staging_postgres_validation.py`) contrôlent automatiquement :
  1. que `STAGING_PG_DSN` et `STAGING_SUPABASE_URL` ne contiennent pas le `project_ref` de `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` (hôte direct `db.<ref>.supabase.co` ou utilisateur pooler `postgres.<ref>`) ;
  2. que `STAGING_SUPABASE_SERVICE_ROLE_KEY` ≠ `SUPABASE_SERVICE_ROLE_KEY` ;
  3. que `STAGING_SUPABASE_PUBLISHABLE_KEY` ≠ `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- En cas de correspondance ou de variable manquante, l’exécution s’arrête immédiatement avec un code non nul sans afficher de secret.

---

## 3. Guide d’exécution SQL externe (Supabase SQL Editor — Staging uniquement)

### Étape 3.1 — Vérifier la référence du projet
1. Dans le tableau de bord Supabase, ouvrir le projet **staging** (jamais le projet de production).
2. Vérifier l’URL dans la barre d’adresse : `https://supabase.com/dashboard/project/<staging-ref>/sql/new`.
3. Confirmer dans **Project Settings → General** que `Reference ID` correspond bien à `<staging-ref>` et diffère de celui de production.
4. Vérifier que les tables de production / `"sync-ligue1"` V6 ne sont pas la cible de cette validation :
   ```sql
   select current_database(), current_user, inet_server_addr();
   select table_name
   from information_schema.tables
   where table_schema = 'public'
     and table_name like 'ingest_%'
   order by table_name;
   ```
   Avant migration, la seconde requête doit retourner **0 ligne**.

### Étape 3.2 — Appliquer la migration staging
1. Ouvrir `supabase/migrations/20261214000000_ligue1_scraping_staging.sql`.
2. Copier **intégralement** son contenu dans le **SQL Editor** du projet staging.
3. Cliquer sur **Run** et vérifier l’exécution sans erreur (`Success. No rows returned`).
4. Confirmer la présence des 8 tables et 2 RPC :
   ```sql
   select table_name from information_schema.tables
   where table_schema = 'public' and table_name like 'ingest_%'
   order by table_name;

   select routine_name, security_type
   from information_schema.routines
   where routine_schema = 'public'
     and routine_name in ('ingest_stage_record', 'can_promote_staging_record');
   ```
   Attendu : 8 tables `ingest_*` et 2 fonctions avec `security_type = 'INVOKER'`.

### Étape 3.3 — Exécuter `verify_ligue1_staging_postgres.sql`
1. Ouvrir `supabase/tests/verify_ligue1_staging_postgres.sql`.
2. Copier **intégralement** le script (de `begin;` jusqu’à `rollback;`) dans le **SQL Editor** du projet staging et cliquer sur **Run**.
3. Le script exécute dans une transaction unique :
   - Audit des 8 tables, RLS activé, révocation complète des droits `PUBLIC`/`anon`/`authenticated` ;
   - Test d’injection SQL sur `p_table_name` ;
   - Insertion des 4 entités via `ingest_stage_record`, déduplication (`unchanged_skipped`), rotation de versions (`versioned`, 1 seul `is_current = true`) ;
   - Tests négatifs FK et `CHECK` (domaine AFAD externe, club non-AFAD, `ownership_note` vide, discordance saison/`dedupe_key`, divergence `blocking` marquée `ignored`, falsification directe post-validation) ;
   - Tests de promotion `can_promote_staging_record` (`pending`, divergence ouverte, source sœur `divergent`, fausse clé, saison croisée) ;
   - Tests réels `SET LOCAL ROLE anon` et `SET LOCAL ROLE authenticated` sur les 8 tables et les 2 RPC (`insufficient_privilege` exigé partout).

### Étape 3.4 — Interpréter les résultats
- Dans **Messages / Notices**, vérifier la présence des deux notifications :
  - `PHASE3_SQL_FUNCTIONAL_AND_GATE_CHECKS_OK`
  - `PHASE3_SQL_RLS_AND_PRIVILEGES_OK`
- Toute exception (`raise exception`) fait échouer le script et interrompt immédiatement la transaction.

### Étape 3.5 — Vérifier que le rollback a bien été effectué
Exécuter ensuite dans le SQL Editor :
```sql
select
  (select count(*) from public.ingest_runs) as runs_count,
  (select count(*) from public.ingest_raw_snapshots) as snapshots_count,
  (select count(*) from public.ingest_staging_clubs) as clubs_count,
  (select count(*) from public.ingest_staging_players) as players_count,
  (select count(*) from public.ingest_staging_matches) as matches_count,
  (select count(*) from public.ingest_staging_standings) as standings_count,
  (select count(*) from public.ingest_discrepancies) as discrepancies_count,
  (select count(*) from public.ingest_error_logs) as errors_count;
```
Toutes les colonnes doivent valoir **`0`** (zéro donnée de test résiduelle).

---

## 4. Guide externe de validation de concurrence réelle (`psycopg`)

Exécuter depuis une machine ou CI disposant de **Python 3.11+**, **`pip`** et accès réseau PostgreSQL au projet staging :

```bash
# 1. Créer un environnement virtuel isolé et installer les dépendances
python3 -m venv .venv-staging
source .venv-staging/bin/activate
pip install -r scraper/requirements.txt

# 2. Configurer STAGING_PG_DSN (sans jamais utiliser l'identifiant de production)
export STAGING_PG_DSN="postgresql://postgres.<staging-ref>:<STAGING_DB_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"

# 3. (Optionnel si non fait via SQL Editor) Appliquer et vérifier tout le socle
PYTHONPATH=scraper python3 -m onze_scraper.run_staging_postgres_validation --confirm-isolated-staging --apply-migration

# 4. Ou exécuter uniquement la suite de concurrence multi-connexions réelles
PYTHONPATH=scraper python3 -m tests.verify_postgres_concurrency_real --confirm-isolated-staging
```

> **Verrou obligatoire :** sans `--confirm-isolated-staging`, les scripts refusent l’exécution (code retour `2`).
> Résultat attendu en sortie : `REAL_POSTGRES_CONCURRENCY_AND_ROLLBACK_OK` (scénarios : course à froid `inserted`+`versioned`, déduplication concurrente `unchanged_skipped`×2, double mise à jour concurrente `versioned`×2 avec exactement 1 ligne `is_current = true`, et rollback `CHECK rank >= 1`).

---

## 5. Matrice des tests selon l’environnement d’exécution

### A. Tests exécutables directement dans Vercel / v0 / conteneur AI Studio (Python stdlib uniquement)
Dès que `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY` et `STAGING_SUPABASE_PUBLISHABLE_KEY` sont configurées :
```bash
# Contrôle lecture seule (isolation, tables, RLS anon 8 tables + 2 RPC, auth staging)
PYTHONPATH=scraper python3 -m onze_scraper.verify_staging_rest_e2e

# Contrôle complet avec écriture PostgREST, déduplication et rotation de versions (saison isolée staging-smoke-*)
PYTHONPATH=scraper python3 -m onze_scraper.verify_staging_rest_e2e --write
```
Couvre :
- Vérification des variables staging et de l’identité distincte du projet staging ;
- Tests PostgREST réels sur les 8 tables `ingest_*` ;
- Tests de déduplication (`unchanged_skipped`) et rotation des versions (`previous_version_id`, unicité `is_current`) ;
- Vérification réelle des refus RLS `anon`/`publishable` sur les 8 tables et les 2 RPC ;
- Vérification de `can_promote_staging_record` (`pending`, `divergent`, `rejected`, fausse clé) ;
- Vérification de l’authentification administrateur (`/auth/v1/user` staging : `401` sans JWT/JWT invalide, et `app_metadata` vs non-admin si les JWT de test staging sont fournis).

### B. Tests nécessitant impérativement un environnement externe (SQL Editor, `psql` ou Python + `psycopg`)
- Application initiale de `supabase/migrations/20261214000000_ligue1_scraping_staging.sql` (SQL Editor ou `run_staging_postgres_validation.py`) ;
- Exécution transactionnelle complète de `supabase/tests/verify_ligue1_staging_postgres.sql` (`CHECK`, FK, injection SQL, `SET LOCAL ROLE anon/authenticated`, falsification directe post-validation, `ROLLBACK`) ;
- Exécution multi-connexions de concurrence réelle (`scraper/tests/verify_postgres_concurrency_real.py --confirm-isolated-staging`).
