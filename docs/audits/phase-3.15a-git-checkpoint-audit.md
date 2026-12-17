# ONZE CI — Phase 3.15A : Audit Git complet et préparation du checkpoint

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Compétition & Saison** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027`
- **Date d'audit** : `2026-12-17`
- **Références** : Phases 3.12, 3.13, 3.14A et 3.14B (`docs/audits/phase-3.14b-rapport-execution.md`)
- **Environnement STAGING (`rolpapzbszmfdhrfqkfy`)** : **inchangé durant la 3.15A (zéro écriture)** — dernier run validé `627d43cd-5514-4caf-8f9a-f61668d942e9`
- **Production (`nbstkcvovldxjqddvrvn`)** : **strictement intacte, zéro accès, `sync-ligue1` V6 inchangé**
- **Statut de la phase** : **AUDIT ET PRÉPARATION UNIQUEMENT** — aucun `git add`, `git commit`, `git push`, `reset`, suppression de fichier, migration SQL ou déploiement exécuté.

---

## 1. Branche et HEAD inspectés

Les commandes d'inspection Git ont été exécutées en lecture seule depuis `/app/applet` (`git --version`, `git rev-parse --is-inside-work-tree`, `git status`, `git branch -vv`, `git remote -v`, `git log -n 5 --oneline`, `git diff --stat`, `git diff --cached --stat`) :

- **Constat factuel** : toutes les commandes retournent `fatal: not a git repository (or any of the parent directories): .git`.
- **Origine** : le conteneur sandbox AI Studio contient une copie complète de l'arborescence applicative sans le répertoire `.git/`.
- **Conséquence** : le nom de la branche locale courante, la branche distante suivie, le hash exact de `HEAD`, les derniers commits Git et le `git diff` / `git diff --cached` ne peuvent pas être lus directement depuis le conteneur. Ils devront être relevés dans le clone local `futuristic77/ONZE-CI-V1` (ou via le connecteur GitHub autorisé) au moment d'appliquer le checkpoint.

---

## 2. État Git initial (inventaire réel du répertoire de travail)

- **Arborescence présente sur disque** : `117` fichiers texte inspectés (hors `node_modules/`, `.output/`, `.tanstack/`, `dev-dist/`, `*/__pycache__/`, `.aistudio/`).
- **Protection `.gitignore`** :
  - Ignore `/node_modules`, `/.next/`, `/out/`, `/build/`, `/.output/`, `/dev-dist/`, `*.tsbuildinfo`, `__pycache__/`, `*.py[cod]`, `scraper/.staging-dry-run/`, `.env*`.
  - Conserve explicitement les modèles `!.env.example`, `!.env.scraper.example`, `!.env.staging.example`.
- **Absence de fichiers d'exécution locaux résiduels** : aucun `.env`, `.env.local`, `.env.server`, `.env.staging`, ni dossier `scraper/.staging-dry-run/` présent dans le workspace.

---

## 3. Liste des fichiers modifiés (développements Phases 3.12 à 3.14B)

### 3.1 Code scraping et gouvernance (`scraper/onze_scraper/`)
- `scraper/onze_scraper/canonical.py` — consolidation canonique validée de `yakro` / `yakro fc` vers `yamoussoukro-fc` (`Yamoussoukro FC`).
- `scraper/onze_scraper/contracts.py` — ajout de `editorial_decision_id`, `GovernanceOrigin = 'editorial_arbitrated'`, propagation dans la sérialisation STAGING.
- `scraper/onze_scraper/reconciliation.py` — exécution déterministe de `apply_editorial_decisions()` avant le rapprochement croisé et validation des enregistrements arbitrés et vérifiés.
- `scraper/onze_scraper/pipeline.py` — activation par défaut de `editorial_decisions=APPROVED_EDITORIAL_DECISIONS` et options `include_asec`, `include_extended_afad`, `afad_club_match_urls` sur `build_default_providers()`.
- `scraper/onze_scraper/collectors/afad.py` — extension vers `/classement/classement-ligue1/` et extraction des matchs Ligue 1 `2026-2027` sur `/club/<slug>/` (`parse_club_matches_html`), tout en préservant strictement `is_allowed_afad_squad_url()`, le filtre staff et le filtre saison par carte.
- `scraper/onze_scraper/storage/supabase_staging.py` — intégration de `is_editorial_discrepancy_protected()` dans `_persist_discrepancy()` pour empêcher la réouverture automatique des divergences arbitrées.

### 3.2 Modules historiques vérifiés conformes (aucun problème détecté)
- `scraper/onze_scraper/collectors/tennamic.py` — isolation DOM des indicateurs, statuts explicites, `unknown` conservé en quarantaine, aucun auto-merge injustifié.
- `scraper/onze_scraper/collectors/club_sites.py` — provenance stricte par `club_slug`, vérification saison par page.
- `scraper/onze_scraper/validation.py` — vérifications mathématiques, détection saison, quarantaine stricte.

### 3.3 Tests (`scraper/tests/`)
- `scraper/tests/test_phase39_hardening.py` — mise à jour des assertions `yakro-fc` → `yamoussoukro-fc` tout en conservant intact le vecteur SHA-256 historique Python/SQL.
- `scraper/tests/test_phase314a_editorial_non_regression.py` — mise à jour des assertions de consolidation canonique `yakro-fc` → `yamoussoukro-fc` post-3.14B.

### 3.4 Fichier généré impacté par des routes temporaires (à ne pas committer en l'état)
- `src/routeTree.gen.ts` — inclut actuellement les routes temporaires `api.internal.apply-314b` et `api.internal.preflight-314b` suite à la restauration/génération de build (voir Section 5 et Section 12).

---

## 4. Liste des fichiers nouveaux

### 4.1 Code scraping et gouvernance
- `scraper/onze_scraper/editorial_decisions.py` — registre audité `APPROVED_EDITORIAL_DECISIONS` (7 règles) et `APPROVED_DISCREPANCY_LOCKS` (4 verrous), garde-fous anti-écrasement sur futures journées et protection anti-réouverture.
- `scraper/onze_scraper/collectors/asec.py` — collecteur dédié ASEC (`https://www.asec.ci/season/ranking`, `/season/results`, `/season/team`), filtrage Ligue 1 uniquement (exclusion CAF/coupes), déduplication des cartes répétées, scope `asec-mimosas`, filtrage staff et non-fabrication de `season_verified`.

### 4.2 Tests
- `scraper/tests/test_phase314b_arbitration_and_collectors.py` — non-régression Plans A/B/C/D/E/F, garde-fous futures journées, non-réouverture des divergences arbitrées face au mock PostgREST, tests `AfadCollector` étendu et `AsecCollector`.

### 4.3 Audits et documentation (`docs/audits/`)
- `docs/audits/phase-3.13-arbitrage-editorial.md` (Phase 3.13 — présent)
- `docs/audits/phase-3.14a-plan-corrections.md` (Phase 3.14A — présent)
- `docs/audits/phase-3.14b-rapport-execution.md` (Phase 3.14B — présent)
- `docs/audits/phase-3.15a-git-checkpoint-audit.md` (ce rapport — Phase 3.15A)

> **Constat documentaire sur Phase 3.12** : aucun fichier dédié `docs/audits/phase-3.12-*.md` n'est présent sur disque (les faits et comptages de la Phase 3.12 sont résumés en contexte dans `phase-3.13-arbitrage-editorial.md` et documentés opérationnellement dans `supabase/STAGING_VALIDATION_GUIDE.md`).

---

## 5. Fichiers exclus et justification

| Fichier / Chemin | Catégorie d'exclusion | Justification exacte |
| --- | --- | --- |
| `src/routes/api.internal.preflight-314b.ts` | **Route temporaire interne à exclure** | Route éphémère utilisée uniquement pendant la Phase 3.14B (`TOKEN_PATH = '/tmp/onze_token_314b'`). Ne doit **pas** entrer dans le dépôt ni en production ; non supprimée ici car la Phase 3.15A interdit toute suppression de fichier. |
| `src/routes/api.internal.apply-314b.ts` | **Route temporaire interne à exclure** | Route éphémère ayant exécuté la transaction STAGING de la Phase 3.14B. À supprimer puis exclure avant tout commit. |
| `src/routeTree.gen.ts` (version actuelle) | **Généré avec routes temporaires** | Référence `api.internal.preflight-314b` et `api.internal.apply-314b` ; devra être régénéré automatiquement après suppression des deux routes temporaires avant commit. |
| `node_modules/`, `.output/`, `.tanstack/`, `dev-dist/`, `tsconfig.tsbuildinfo` | **Artéfacts de build / dépendances** | Ignorés par `.gitignore` ; régénérables via `npm install` et `npm run build`. |
| `**/__pycache__/`, `*.py[cod]`, `scraper/.staging-dry-run/` | **Caches / dry-run locaux Python** | Ignorés par `.gitignore`. |
| `.env`, `.env.local`, `.env.server`, `.env.staging` | **Environnements sensibles** | Ignorés par `.gitignore` (d'ailleurs absents du workspace ; seuls les 3 templates `.example` sont conservés). |
| `.aistudio/` | **Métadonnées d'environnement AI Studio** | Exclu du dépôt applicatif. |

---

## 6. Résultat de l'audit de sécurité avant Git

Analyse effectuée en lecture seule sur **`117` fichiers texte** du workspace (sans affichage d'aucune valeur secrète) :

| Contrôle de sécurité | Occurrences trouvées | Verdict |
| --- | --- | --- |
| Jetons GitHub (`ghp_`, `github_pat_`, etc.) | `0` | **Sain** |
| Clés API Google / AI (`AIza...`) | `0` | **Sain** |
| Clés privées PEM (`BEGIN PRIVATE KEY`) | `0` | **Sain** |
| Fichiers `.env*` contenant des secrets | `0` (seuls `.env.example`, `.env.scraper.example`, `.env.staging.example` vides de secrets) | **Sain** |
| Dumps temporaires ou logs avec credentials | `0` | **Sain** |
| Motifs JWT (`eyJ...`) | `1` (`scraper/tests/test_node_python_bridge.mjs:53`) | **Faux positif de test unitaire** (chaîne factice pour tester `redactSecrets`) |
| Motifs DSN PostgreSQL avec mot de passe | `20` (`test_node_python_bridge.mjs`, `test_phase39_hardening.py`, `test_supabase_staging_contract.py`, `supabase/STAGING_VALIDATION_GUIDE.md`) | **Faux positifs** : hôtes/références fictifs (`stagingref99999`, `prodprojref12345`, `otherref11111`) et placeholder `<STAGING_DB_PASSWORD>` |
| Motifs `Bearer <token>` | `2` (`scraper/tests/test_supabase_staging_contract.py:82,84`) | **Faux positifs** : chaînes factices de mock (`valid-staging-admin-jwt`, `valid-staging-member-jwt`) |
| Clés `SUPABASE_SERVICE_ROLE_KEY` / `STAGING_SUPABASE_SERVICE_ROLE_KEY` | Lues uniquement via `process.env` / `os.environ` côté serveur | **Sain** (`test_vite_does_not_expose_service_role_key_to_client` vert) |
| Certificat `supabase/certs/prod-ca-2021.crt` | Certificat racine public Supabase CA 2021 (`verify-full`) | **Sain** (aucune clé privée) |
| Références projet (`rolpapzbszmfdhrfqkfy`, `nbstkcvovldxjqddvrvn`) | `docs/audits/*` (références documentaires non secrètes) + routes temporaires `api.internal.*-314b.ts` (exclues) | **Sain** (les 2 routes temporaires restent exclues du commit) |

**Conclusion sécurité** : **aucun secret réel, clé Service Role, JWT réel, mot de passe PostgreSQL ou token GitHub/API n'est présent** dans les fichiers destinés au checkpoint Git.

---

## 7. Résultat des tests et contrôles techniques (exécutés durant Phase 3.15A)

Toutes les vérifications demandées ont été exécutées sur l'état exact actuel du workspace :

| Vérification | Commande exécutée | Résultat | Concordance Phase 3.14B |
| --- | --- | --- | --- |
| Tests Python complets | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -v` | **PASS — `55/55` tests OK** (`7.032s`) | Conforme (`55/55`) |
| Compilation bytecode Python | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **PASS — code `0`** | Conforme |
| Tests pont Node → Python | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs` | **PASS — `5/5` tests OK** (`1073.11ms`) | Conforme (`5/5`) |
| Vérification TypeScript | `npm run typecheck` (`tsc --noEmit`) | **PASS — `0` erreur** | Conforme |
| Build Vite complet | `npm run build` (`vite build`) | **PASS — client + SSR + Nitro + PWA** | Conforme |
| Script `lint` | *(Non exécuté — absent de `package.json`)* | Scripts disponibles : `dev`, `build`, `start`, `typecheck` | Conforme (aucun script inventé) |

---

## 8. État des migrations SQL et fichiers Supabase

- **Migration officielle** : `supabase/migrations/20261214000000_ligue1_scraping_staging.sql` (`657` lignes) — crée exclusivement les tables `ingest_*` et RPC STAGING additives, sans toucher aux tables Production ni à `sync-ligue1`.
- **Propositions et stratégies SQL** (`supabase/proposals/`, non modifiées) :
  - `20261215000000_ligue1_staging_hardening_proposed.sql`
  - `20261215000001_ligue1_staging_hardening_pre_audit.sql`
  - `20261215000001_ligue1_staging_hardening_v2_proposed.sql`
  - `20261215000001_ligue1_staging_hardening_post_verify.sql`
  - `20261215000001_ligue1_staging_hardening_rollback.sql`
  - `20261215000002_ligue1_staging_hardening_pre_audit_v2.sql`
  - `MIGRATION_V2_RECOVERY_STRATEGY.md`
- **Tests SQL & guides** : `supabase/tests/verify_ligue1_staging_postgres.sql`, `supabase/STAGING_VALIDATION_GUIDE.md`, `supabase/certs/prod-ca-2021.crt`.
- **Confirmation** : aucune nouvelle migration n'a été créée ni appliquée ; aucune divergence ou altération Production n'a été introduite.

---

## 9. Audit de non-régression & confirmation d'intégrité de Production

- **Production (`nbstkcvovldxjqddvrvn`)** : zéro lecture, zéro écriture, zéro configuration dans les ponts serveur.
- **`sync-ligue1` V6** : strictement intact (aucune Edge Function modifiée ; uniquement cité dans la documentation et les commentaires d'isolation).
- **Interface & direction artistique (`src/components/`, `src/styles.css`, vues et routes publiques)** : strictement intacts.
- **Périmètre Ligue 1 ivoirienne** : respecté à 100 % (coupes/CAF explicitement filtrées par `AfadCollector` et `AsecCollector`).
- **Pont Node → Python (`src/lib/server/python-scraper-bridge.ts`, `staging-pg.ts`)** : tous les contrôles d'isolation, masquage de secrets et TLS strict `verify-full` intacts (`5/5` tests OK).
- **Décisions éditoriales & historique** : protection anti-réouverture active sur les 4 verrous 3.14B ; J2 (`ASEC–Stella`) et J5 (`SOL–Agboville`) maintenus non arbitrés ; `yakro-fc` → `yamoussoukro-fc` consolidé de façon non destructive avec préservation complète de l'historique.

---

## 10. Message de commit proposé

```text
feat(scraping): complete editorial reconciliation and multi-source Ligue 1 ingestion
```

---

## 11. Liste exacte et structurée des fichiers à sauvegarder au prochain checkpoint

### A. Code scraping
- `scraper/onze_scraper/canonical.py`
- `scraper/onze_scraper/contracts.py`
- `scraper/onze_scraper/pipeline.py`
- `scraper/onze_scraper/collectors/afad.py`
- `scraper/onze_scraper/collectors/asec.py`
- `scraper/onze_scraper/collectors/tennamic.py`
- `scraper/onze_scraper/collectors/club_sites.py`
- `scraper/onze_scraper/storage/supabase_staging.py`

### B. Gouvernance et validation
- `scraper/onze_scraper/editorial_decisions.py`
- `scraper/onze_scraper/reconciliation.py`
- `scraper/onze_scraper/validation.py`
- `src/lib/server/python-scraper-bridge.ts`
- `src/lib/server/staging-pg.ts`

### C. Tests
- `scraper/tests/test_phase39_hardening.py`
- `scraper/tests/test_phase314a_editorial_non_regression.py`
- `scraper/tests/test_phase314b_arbitration_and_collectors.py`
- `scraper/tests/test_node_python_bridge.mjs`
- `scraper/tests/test_collectors_and_guards.py`
- `scraper/tests/test_reconciliation_and_pipeline.py`
- `scraper/tests/test_supabase_staging_contract.py`
- `scraper/tests/test_http_client.py`

### D. Documentation, audits et guides
- `docs/audits/phase-3.13-arbitrage-editorial.md`
- `docs/audits/phase-3.14a-plan-corrections.md`
- `docs/audits/phase-3.14b-rapport-execution.md`
- `docs/audits/phase-3.15a-git-checkpoint-audit.md`
- `scraper/README.md`
- `supabase/STAGING_VALIDATION_GUIDE.md`

### E. Configuration & schémas SQL de référence (à inclure si non déjà figés sur `HEAD`)
- `.gitignore`
- `.env.example`
- `.env.staging.example`
- `.env.scraper.example`
- `package.json`
- `scraper/pyproject.toml`
- `scraper/requirements.txt`
- `supabase/migrations/20261214000000_ligue1_scraping_staging.sql`
- `supabase/certs/prod-ca-2021.crt`
- `supabase/tests/verify_ligue1_staging_postgres.sql`
- `supabase/proposals/` (`20261215000000*`, `20261215000001*`, `20261215000002*`, `MIGRATION_V2_RECOVERY_STRATEGY.md`)

### F. Fichiers à exclure impérativement
- `src/routes/api.internal.preflight-314b.ts`
- `src/routes/api.internal.apply-314b.ts`
- `src/routeTree.gen.ts` (dans sa version actuelle référençant ces 2 routes temporaires)
- Tout dossier/fichier ignoré (`.output/`, `node_modules/`, `.tanstack/`, `dev-dist/`, `__pycache__/`, `*.tsbuildinfo`, `.env*` non-example, `scraper/.staging-dry-run/`, `.aistudio/`)

---

## 12. Blocages et prérequis identifiés avant exécution d'un commit/push

1. **Absence du répertoire `.git` dans le conteneur `/app/applet`** : aucune opération Git (`status`, `diff`, `commit`, `push`) ne peut être exécutée directement dans cette sandbox tant que l'espace de travail n'est pas rattaché à un clone/remote Git de `futuristic77/ONZE-CI-V1` (ou synchronisé via l'outil GitHub d'AI Studio).
2. **Nettoyage obligatoire de 2 routes temporaires avant commit** : `src/routes/api.internal.preflight-314b.ts` et `src/routes/api.internal.apply-314b.ts` sont présentes sur disque (réapparues avec `src/routeTree.gen.ts` lors du cycle conteneur) et n'ont pas été supprimées ici pour respecter l'interdiction `Aucune suppression de fichier` en Phase 3.15A. Elles devront être retirées (et `src/routeTree.gen.ts` régénéré vers les 13 routes d'origine) lors de la phase de checkpoint autorisée.
3. **Note documentaire (non bloquante pour le code)** : aucun rapport autonome `docs/audits/phase-3.12-*.md` n'existe dans `docs/audits/` (ses éléments sont consolidés dans `phase-3.13-arbitrage-editorial.md`).
