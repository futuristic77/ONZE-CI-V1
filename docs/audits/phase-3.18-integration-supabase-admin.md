# ONZE CI — Phase 3.18 : Audit d'intégration du back-office et préparation de l'activation STAGING

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **STAGING attendu** : `rolpapzbszmfdhrfqkfy`
- **Production protégée (hors périmètre)** : `nbstkcvovldxjqddvrvn`
- **Date d'exécution** : `2026-12-19`
- **Nature de la phase** : Audit technique, sécurité, SQL et compatibilité en **lecture seule** (**zéro écriture STAGING, zéro écriture Production, aucune migration appliquée, J2 et J5 intacts, `sync-ligue1` V6 intact, aucun commit/push/déploiement**).

---

## 1. Fonctionnalités réellement opérationnelles (de l'UI au serveur)

| Fonctionnalité | Chaîne vérifiée | État réel |
| --- | --- | --- |
| **Authentification admin fail-closed (RBAC)** | `admin-workspace.tsx` → `GET/POST /api/admin/governance` → `authenticateSupabaseAdminRequest()` (`src/lib/server/admin-auth.ts`) | **Opérationnelle en code** : vérifie le Bearer JWT contre `${SUPABASE_URL}/auth/v1/user`, inspecte strictement `app_metadata` (`role = 'admin'` ou `'admin'` dans `roles`), ignore `user_metadata`, renvoie `401` / `403` explicites. *(Voir §5 sur le ciblage `SUPABASE_URL` vs `STAGING_SUPABASE_URL`.)* |
| **Interface interne collecteur** | `GET /api/internal/approved-aliases` → `verifyCollectorOrAdminRequest()` | **Opérationnelle en code** : comparaison constant-time (`crypto.timingSafeEqual`) sur `x-onze-collector-token` ou JWT admin Supabase. |
| **Contrôle anti-collision & anti-fusion** | `clubs-aliases-panel.tsx` → `admin-governance.ts` (`assertAliasNoCollision`, `merge_clubs`) + `canonical.py` (`DynamicAliasRegistry`) | **Opérationnelle** : bloque les doublons et collisions cross-clubs (`409 Conflict` / `AliasCollisionError`), refuse toute fusion automatique de clubs (`400`). |
| **Conservation d'historique des alias** | `delete_alias` / `deactivate_alias` | **Opérationnelle en sandbox** : un alias `approved` ou `canonical_baseline` est désactivé (`deactivated`) avec motif et trace d'audit au lieu d'être supprimé. |
| **Protection J2 / J5 & anti-validation classement** | `admin-governance.ts` + `editorial_decisions.py` (`PROTECTED_PHASE317_MATCH_KEYS`, `validate_editorial_decision_safety`) | **Opérationnelle** : bloque toute mutation de J2 et J5 (`403`) et toute validation automatique fondée uniquement sur les calculs de classement (`400` / `ValueError`). |
| **Détecteur automatique des 9 catégories d'anomalies** | `scraper/onze_scraper/anomalies.py` (`ANOMALY_TYPES`) + `runPythonAnomalyProbe()` (entrée transmise via `stdin` JSON, sans shell) | **Opérationnelle** : les 9 catégories sont couvertes (`unknown_club`, `unknown_player`, `probable_alias`, `potential_duplicate`, `divergent_score`, `inconsistent_standing`, `unreliable_match_status`, `stale_season_data`, `source_inaccessible`), avec `editorial_validated = false` et `requires_human_validation = true`. |
| **Pont d'isolation STAGING Node ↔ Python** | `src/lib/server/python-scraper-bridge.ts` + `src/lib/server/staging-pg.ts` + `verify_staging_rest_e2e.py` | **Opérationnelle** : refus de collision avec la Production, TLS strict épinglé `prod-ca-2021.crt` (SHA-256), rédaction automatique des secrets (`redactSecrets`). |
| **Contrat RPC alias côté Python** | `canonical.py` (`_parse_alias_payload_rows`, `load_approved_aliases_from_postgrest`, `load_approved_aliases_from_server`) | **Compatible** : vérifié contre le schéma exact retourné par `public.get_approved_club_aliases()`. |

---

## 2. Fonctionnalités encore simulées, locales ou incomplètes

**Constat principal : le back-office Phase 3.17 n'est pas encore branché sur Supabase STAGING.** Toutes ses données transitent actuellement par un fichier JSON temporaire local (`os.tmpdir()/onze-ci-phase317-admin-governance.json` ou `ONZE_ADMIN_GOVERNANCE_PATH`) initialisé depuis des données de démonstration codées en dur :

| Composant | Écart constaté | Impact avant activation STAGING |
| --- | --- | --- |
| **Stockage global (`src/lib/server/admin-governance.ts`)** | Persistance en fichier JSON local sandbox (`local_sandbox_non_destructive`), **aucun appel** à `ingest_*` ni à `admin_*` sur STAGING. | Aucune décision ni alias saisi dans `/administration` n'est partagé entre instances serveur ni persisté en base STAGING. |
| **Matchs & Arbitrages** | Le jeu local ne contient que **`5` matchs pré-remplis** (`m-j2-asec-stella`, `m-j5-sol-agboville`, `m-j1-yamoussoukro-asec`, `m-j8-korhogo-rca`, `m-j9-isca-mouna`) au lieu des **`80` matchs actifs** de STAGING (`ingest_staging_matches`). | Le centre d'arbitrage doit être raccordé en lecture sur `ingest_staging_matches` / `ingest_discrepancies` / `ingest_raw_snapshots` et en écriture contrôlée via `admin_editorial_decisions` + RPC `ingest_stage_record`. |
| **Supervision des joueurs (`PlayersGovernancePanel`)** | Lecture seule sur `3` entrées pré-remplies ; aucune action de validation/rejet ni lecture de `ingest_staging_players`. | Nécessite un raccordement lecture seule vers `ingest_staging_players` (et éventuellement une revue humaine traçable). |
| **Anomalies pré-remplies** | L'état initial sandbox contient **`5` anomalies** couvrant `5` catégories (`probable_alias`, `divergent_score`, `unknown_player`, `unreliable_match_status`, `source_inaccessible`), même si le filtre UI et `anomalies.py` gèrent bien les **`9` catégories**. | Les `4` autres catégories (`unknown_club`, `potential_duplicate`, `inconsistent_standing`, `stale_season_data`) n'apparaissent que lors d'un scan détectant ces cas. |
| **Retour du bouton « Tester STAGING (lecture seule) »** | Dans `src/components/admin/anomalies-players-sources-audit.tsx` (lignes `304-309`), `handleStagingCheck()` ignore `extra.stagingStatus` car `handleGovernanceAction` ne renvoie qu'un booléen, et affiche un objet statique `{ checkedAt, status: 'Contrôle lecture seule exécuté' }`. | L'administrateur ne voit pas le vrai rapport détaillé des tables dans l'UI. |
| **Propagation des alias dynamiques dans `pipeline.py`** | `pipeline.py` (lignes `280-305`) charge `alias_registry` et le passe uniquement à `detect_anomalies()`, **pas** à `build_default_providers()` / aux collecteurs. De plus, `run_dry_collection` (`admin-governance.ts` lignes `1515-1525`) exporte `onze-ci-approved-aliases.json` mais ne transmet pas `--alias-file` à `runStagingPipelineFromServer`. | Les alias approuvés dynamiquement ne sont pas encore injectés dans la normalisation des collecteurs lors d'un run réel. |
| **Gestion d'erreur réseau sur `ONZE_APPROVED_ALIASES_URL`** | `pipeline.py` lignes `288-289` intercepte silencieusement `except Exception: dynamic_rules = ()`. | Une panne du serveur d'alias passerait inaperçue sans avertissement dans le résumé JSON. |
| **Justification obligatoire incomplète sur certains boutons** | Sur `clubs-aliases-panel.tsx`, `validate_alias` et `reject_alias` envoient une justification pré-remplie automatiquement (sans champ texte obligatoire côté opérateur). De même, `delete_alias` sur un brouillon n'exige pas une longueur minimale. | Acceptable en sandbox, à durcir avant activation STAGING. |
| **Écriture disque inutile sur `check_staging_readonly`** | `admin-governance.ts` appelle `writeStore(store)` en fin de `executeAdminGovernanceAction` même pour l'action en lecture seule `check_staging_readonly`. | À court-circuiter pour les actions purement consultatives. |
| **Incohérence de nommage des variables navigateur** | `src/lib/supabase/client.ts` (ligne `14`) et `docs/audits/phase-3.17-admin-autonome.md` mentionnent `VITE_SUPABASE_*`, alors que le code lit `import.meta.env.NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`vite.config.ts` accepte les deux via `envPrefix: ['VITE_', 'NEXT_PUBLIC_']`). | À harmoniser avant déploiement STAGING. |

---

## 3. Audit des scripts SQL (Phase 3.17 + compléments Phase 3.18)

### 3.1 Scripts Phase 3.17 examinés (non appliqués)
1. **`supabase/proposals/20261217000000_admin_governance_pre_audit.sql`** *(lecture seule)* :
   - Vérifie la présence des `8` tables `ingest_*`, les éventuelles tables `admin_*`, l'état de J2/J5 et le comptage de `ingest_discrepancies`.
   - Aucune mutation. Compatible.
2. **`supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql`** *(transactionnel, additif, idempotent)* :
   - Crée `6` tables disjointes des tables `ingest_*` (`admin_club_identities`, `admin_club_aliases`, `admin_club_alias_history`, `admin_anomaly_proposals`, `admin_editorial_decisions`, `admin_audit_logs`), `3` fonctions (`is_onze_admin`, `prevent_admin_audit_mutation`, `get_approved_club_aliases`) et `1` trigger (`trg_admin_audit_logs_immutable`).
   - **Points solides** : `security invoker` + `set search_path = public` partout (aucun `security definer`), RLS activée sur les `6` tables, `public`/`anon` révoqués, lecture JWT strictement via `app_metadata`, `get_approved_club_aliases()` réservé à `service_role`, index unique partiel `uq_admin_club_aliases_active_normalized` empêchant les collisions actives (`proposed`/`approved`), `on delete restrict` sur `admin_club_identities`, `chk_anomaly_editorial_separation` séparant proposition auto et validation humaine.
   - **Faiblesses détectées** :
     - Absence de script de **rollback** et de script de **post-vérification**.
     - `admin_club_alias_history` n'avait **pas** de trigger d'immuabilité (`UPDATE`/`DELETE` possibles par `service_role`).
     - `admin_club_aliases` n'imposait pas `deactivated_at` + `deactivation_reason` lorsque `validation_status = 'deactivated'`, ni le format canonique de `normalized_alias`.
     - `admin_editorial_decisions` n'interdisait pas en base `set_validated = true` avec `provenance_notes->>'derived_from_standings_only' = 'true'`, ni `set_validated = true` avec `action_type in ('keep_pending', 'reject_proposal')`.
     - `revoke all on function public.is_onze_admin()` ne nommait pas explicitement `anon`.

### 3.2 Scripts compagnons préparés en Phase 3.18 (PROPOSITIONS LOCALES — NON APPLIQUÉS)
- **`supabase/proposals/20261217000001_admin_governance_v2_hardening_proposed.sql`** : corrige l'ensemble des faiblesses ci-dessus de manière additive, idempotente et transactionnelle (trigger `trg_admin_club_alias_history_immutable`, contraintes `chk_alias_deactivation_traceable`, `chk_alias_normalized_canonical`, `chk_editorial_no_standings_auto_validate`, `chk_editorial_action_validation_consistency`, index complémentaires, révocation explicite de `anon` sur `is_onze_admin()`, RPC lecture seule `get_admin_governance_counts()` réservée à `service_role`).
- **`supabase/proposals/20261217000000_admin_governance_rollback.sql`** : retour arrière transactionnel ciblant exclusivement les `6` tables, `2` triggers et `4` fonctions `admin_*`, sans `CASCADE` et sans toucher à `ingest_*`, J2, J5 ni `sync-ligue1` V6.
- **`supabase/proposals/20261217000000_admin_governance_post_verify.sql`** : script strictement en lecture seule vérifiant RLS, politiques, absence de droits `PUBLIC`/`anon`, droits RPC, triggers d'immuabilité et non-régression de J2 (`0-0 validated`), J5 (`1-1 pending`) et du total des `80` matchs actifs.

---

## 4. Résultats du contrôle STAGING en lecture seule

Contrôle exécuté directement via le runtime serveur Node → Python (`inspectStagingEnvBridge()` et `runReadOnlyStagingCheck()`) :

- `STAGING_PG_DSN` : **non configurée** (`false`)
- `STAGING_SUPABASE_URL` : **non configurée** (`false`)
- `STAGING_SUPABASE_SERVICE_ROLE_KEY` : **non configurée** (`false`)
- `STAGING_SUPABASE_PUBLISHABLE_KEY` : **non configurée** (`false`)
- `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` : **non configurées** (`false`)
- `staging_distinct_from_production` : `false` (variables absentes)
- `connection_ok` : `false`
- **Conformément aux règles §4** : aucune tentative de contournement ni de repli vers la Production n'a été effectuée, et aucun secret n'a été affiché.

**Conséquence** : la certification en direct du projet `rolpapzbszmfdhrfqkfy` et l'inspection live des tables/politiques distantes devront être relancées dans un environnement serveur disposant des 4 variables `STAGING_*`. Sur la base du schéma local de référence (`supabase/migrations/20261214000000_ligue1_scraping_staging.sql` + rapports 3.16B/3.17), les `8` tables `ingest_*` existent déjà sur STAGING et les **`6` tables `admin_*` + `2` RPC (`get_approved_club_aliases`, `get_admin_governance_counts`)** sont les objets manquants à activer.

---

## 5. Failles et risques identifiés

| Priorité | Risque / Faille | Localisation | Mesure recommandée avant activation STAGING |
| --- | --- | --- | --- |
| **Critique** | **Confusion potentielle Auth Prod vs STAGING** : `admin-auth.ts` lit `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` (traitées comme **Production** par `python-scraper-bridge.ts` et `staging-pg.ts`) au lieu d'une paire explicitement isolée `STAGING_SUPABASE_*` en mode STAGING. | `src/lib/server/admin-auth.ts` | Introduire une sélection d'environnement stricte (refus si collision avec `nbstkcvovldxjqddvrvn`) pour cibler exclusivement `rolpapzbszmfdhrfqkfy` en mode STAGING. |
| **Élevée** | **Persistance non connectée à Supabase** : toutes les opérations écrivent dans un fichier JSON local (`/tmp`). | `src/lib/server/admin-governance.ts` | Implémenter un adaptateur PostgreSQL/PostgREST STAGING utilisant les tables `admin_*` et `ingest_*` (avec fallback sandbox explicitement désactivable). |
| **Élevée** | **Perte silencieuse du sandbox en cas de JSON corrompu** : `readStore()` réinitialise silencieusement le fichier (et son journal d'audit) en cas d'erreur de parsing. | `src/lib/server/admin-governance.ts` (`780-784`) | Échouer explicitement (HTTP `500`) ou sauvegarder le fichier corrompu avant réinitialisation en environnement persistant. |
| **Moyenne** | **Alias dynamiques non transmis aux collecteurs** (`pipeline.py` / `run_dry_collection`). | `scraper/onze_scraper/pipeline.py`, `src/lib/server/admin-governance.ts` | Passer `alias_registry` aux collecteurs et ajouter `--alias-file` à `PipelineRunOptions`. |
| **Moyenne** | **Validation d'URL de preuve source** : `<a href={src.url}>` sans contrôle explicite de schéma `http:` / `https:` avant affichage de liens provenant de la base. | `src/components/admin/arbitration-matches-panel.tsx` (`296`) | Filtrer les schémas (`https:`/`http:` uniquement) dès le branchement sur des données distantes. |
| **Faible** | **Code HTTP `401` au lieu de `403`** pour un utilisateur connecté non admin sur `/api/internal/staging-status`. | `src/routes/api.internal.staging-status.ts` | Utiliser `authenticateSupabaseAdminRequest()` pour distinguer `401` et `403`. |
| **Information** | Chaîne littérale `<code>SUPABASE_SERVICE_ROLE_KEY</code>` présente dans le message d'information de l'écran de connexion (aucune valeur ni `process.env.` exposé dans le bundle client). | `src/components/admin/admin-workspace.tsx` (`220`) | Aucune fuite de secret ; vérifier en continu que les bundles `.output/public/assets/` ne contiennent aucune variable d'environnement serveur. |
| **Information** | `TRUNCATE` contourne les triggers de ligne PostgreSQL (`trg_admin_audit_logs_immutable`). | `admin_audit_logs`, `admin_club_alias_history` | Restreindre `service_role` et interdire `TRUNCATE` en exploitation (sauvegarde régulière). |

---

## 6. Compatibilité avec l'architecture existante & non-régression

- **Disjonction complète** : les `6` tables `admin_*` ne dupliquent ni ne modifient aucune table `ingest_*` (`ingest_runs`, `ingest_raw_snapshots`, `ingest_staging_*`, `ingest_discrepancies`, `ingest_error_logs`).
- **Articulation métier recommandée** :
  - `ingest_staging_matches` / `ingest_discrepancies` / `ingest_raw_snapshots` restent la source de vérité des observations et divergences brutes.
  - `admin_editorial_decisions` porte les décisions humaines dynamiques qui remplacent progressivement les ajouts manuels dans `editorial_decisions.py`.
  - `admin_club_aliases` + `get_approved_club_aliases()` alimentent `DynamicAliasRegistry` côté collecteur Python.
- **Scénarios fonctionnels vérifiés sans écriture distante (§5 & §7)** :
  - **Alias** : `Stars Olympic Football Club d'Abobo` (`stars olympic football club dabobo`) détecté et proposé vers `sol-fc` (`status = 'proposed'`, confiance `0.96`), collision cross-club bloquée (`409` / `AliasCollisionError`).
  - **Arbitrage** : J2 (`match:2026-2027:j2:asec-mimosas-vs-stella-club`) intact à `0–0, finished, validated, protected = true` ; J5 (`match:2026-2027:j5:sol-fc-vs-es-agboville`) intact à `1–1, finished, pending, protected = true` (aucune décision éditoriale ajoutée pour J5).
  - **80 matchs actifs** : non touchés (base STAGING non écrite, hors portée locale).
  - **Anomalies** : `9` catégories supportées dans `anomalies.py` et dans le filtre UI ; séparation stricte proposition vs validation humaine (`editorial_validated = false`).
  - **Journal d'audit** : `2` entrées de référence consultables avec leurs acteurs (`system:editorial-arbitration-phase-3.16b`, `system:phase-3.17-guard`).
  - **`sync-ligue1` V6 & Production (`nbstkcvovldxjqddvrvn`)** : strictement intacts.

---

## 7. Résultats exacts des tests exécutés

| Contrôle | Commande exécutée | Résultat vérifié |
| --- | --- | --- |
| **Tests Python (`unittest`)** | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` | **PASS — `71/71` tests OK** (`9.518s` : `67/67` tests Phase 3.17 préexistants + `4/4` nouveaux tests `test_phase318_sql_and_integration_audit.py`) |
| **Compilation bytecode Python** | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **PASS — code de sortie `0`** |
| **Tests Node (pont & permissions)** | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs scraper/tests/test_admin_permissions_and_governance.mjs` | **PASS — `7/7` tests OK** (`1484.70ms`) |
| **Vérification TypeScript** | `npm run typecheck` (`tsc --noEmit`) | **PASS — `0` erreur** |
| **Build complet (`vite build` / Nitro / PWA)** | `compile_applet` | **PASS — compilation réussie** |
| **Lint npm (`lint_applet`)** | `npm run lint` | **Non configuré** (`Script not found "lint"` dans `package.json`, sans impact sur `tsc` ni `vite build`) |
| **Contrôle bundle client** | `grep` sur `.output/public/assets/` | **1 occurrence documentaire** (`<code>SUPABASE_SERVICE_ROLE_KEY</code>` dans `administration-*.js`), **aucune valeur secrète ni `process.env.`** |
| **Contrôle STAGING lecture seule** | `inspectStagingEnvBridge()` + `runReadOnlyStagingCheck()` | **Variables `STAGING_*` absentes dans ce conteneur** (`false x4`, aucune tentative vers la Production) |

---

## 8. Plan exact d'activation STAGING (non exécuté)

1. **Prévol en lecture seule** (dans un runtime disposant des 4 variables `STAGING_*` pointant vers `rolpapzbszmfdhrfqkfy`) :
   - Exécuter `inspectStagingEnvBridge()` et `runReadOnlyStagingCheck()` ; vérifier `staging_distinct_from_production = true`.
   - Exécuter `supabase/proposals/20261217000000_admin_governance_pre_audit.sql` ; vérifier les `8` tables `ingest_*`, J2 `0-0 validated`, J5 `1-1 pending` et les `80` matchs actifs.
2. **Application transactionnelle de la gouvernance sur STAGING** *(uniquement après accord explicite)* :
   - Appliquer `supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql`.
   - Appliquer `supabase/proposals/20261217000001_admin_governance_v2_hardening_proposed.sql`.
3. **Vérification post-activation et sécurité RLS** :
   - Exécuter `supabase/proposals/20261217000000_admin_governance_post_verify.sql`.
   - Tester l'accès `anon` (doit être refusé) et un compte `authenticated` sans `app_metadata.role = 'admin'` (doit recevoir `0` ligne / HTTP `403`).
4. **Provisionnement des identités et configuration serveur** :
   - Attribuer `app_metadata: { "role": "admin" }` côté serveur aux comptes administrateurs STAGING.
   - Corriger `admin-auth.ts` pour cibler strictement `STAGING_SUPABASE_*` en mode STAGING (garde anti-Production).
   - Configurer `ONZE_APPROVED_ALIASES_URL` et `ONZE_INTERNAL_COLLECTOR_TOKEN` côté serveur pour le collecteur.
5. **Initialisation contrôlée des données de gouvernance** *(écritures limitées aux tables `admin_*`)* :
   - Seed idempotent des `21` clubs canoniques dans `admin_club_identities`.
   - Seed des alias approuvés de référence + proposition `stars olympic football club dabobo → sol-fc` (`proposed`) dans `admin_club_aliases` (sans valider automatiquement).
   - Branchement de `admin-governance.ts` sur STAGING (`admin_*` en lecture/écriture + `ingest_staging_*` / `ingest_discrepancies` en lecture).
6. **Retour arrière disponible immédiatement** :
   - En cas d'anomalie, exécuter `supabase/proposals/20261217000000_admin_governance_rollback.sql` sur STAGING uniquement (aucun impact sur `ingest_*`, J2, J5 ni Production).

---

## 9. Opérations nécessitant une autorisation explicite ultérieure

1. **Application des migrations SQL proposées sur STAGING** (`20261217000000_admin_governance_autonome_proposed.sql` et `20261217000001_admin_governance_v2_hardening_proposed.sql`).
2. **Seed initial des tables `admin_club_identities` et `admin_club_aliases`** sur STAGING (`rolpapzbszmfdhrfqkfy`).
3. **Modification du code d'authentification/persistance** pour raccorder `/administration` en direct sur STAGING (avec isolation stricte anti-Production) et injecter les alias dynamiques dans les collecteurs Python.
4. **Création / attribution des comptes administrateurs Supabase Auth** (`app_metadata.role = 'admin'`).
5. **Arbitrage humain éventuel de J5 (`SOL FC – ES Agboville`)** : maintenu à `1–1, pending` jusqu'à preuve officielle primaire validée.
6. **Toute écriture sur Production, modification de `sync-ligue1` V6, `git commit`, `push` ou déploiement**.
