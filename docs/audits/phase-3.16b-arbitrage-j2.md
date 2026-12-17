# ONZE CI — Phase 3.16B : Arbitrage éditorial contrôlé du match J2 (`ASEC Mimosas – Stella Club`)

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Compétition & Saison** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027` uniquement
- **Date d'exécution** : `2026-12-17`
- **Base de référence** : `docs/audits/phase-3.16a-verification-j2-j5.md`
- **Run d'application STAGING** : `835d2749-e2eb-4592-833e-41ff9d1d04c6` (`source = 'editorial_arbitration:3.16b'`, `status = 'completed'`)
- **Environnement cible autorisé** : Supabase **STAGING uniquement** (`rolpapzbszmfdhrfqkfy`)
- **Production (`nbstkcvovldxjqddvrvn`)** : **strictement intacte — zéro lecture, zéro écriture, aucune promotion, `sync-ligue1` V6 inchangé**
- **Statut global** : **EXÉCUTÉ ET CERTIFIÉ SUR STAGING + TESTS LOCAUX 100 % VERTS**

---

## 1. Périmètre d'autorisation respecté

| Périmètre | Statut | Détail vérifié |
| --- | --- | --- |
| Supabase **STAGING** (`rolpapzbszmfdhrfqkfy`) | **Modifié de façon contrôlée** | Arbitrage unique du match J2 `ASEC Mimosas – Stella Club` via la RPC transactionnelle `public.ingest_stage_record('ingest_staging_matches', ...)` (`run_id = 835d2749-e2eb-4592-833e-41ff9d1d04c6`) |
| Supabase **Production** (`nbstkcvovldxjqddvrvn`) | **Intact (zéro accès)** | Exclu par contrôle d'identité et pont serveur isolé |
| J5 `SOL FC – ES Agboville` (`94e77a6b-...`) | **Strictement inchangé** | Score `1-1`, statut `finished`, validation `pending`, aucune modification |
| Alias `stars olympic football club dabobo` → `sol-fc` | **Non modifié** | Exclu du périmètre 3.16B, `canonical.py` inchangé |
| Edge Function `sync-ligue1` V6 / Schéma SQL / UI (`src/`) | **Intacts** | Aucune migration SQL, aucune modification UI ; routes temporaires internes supprimées (`13` fichiers d'origine dans `src/routes/`, `src/routeTree.gen.ts` propre) |
| Git commit / push / deploy | **Non exécuté** | Aucune opération Git ni déploiement |

---

## 2. Prévol obligatoire et preuve d'isolation

Avant toute écriture sur STAGING, le prévol exécuté via le runtime serveur Node → Python et PostgreSQL TLS strict a certifié :

1. **Identité STAGING** : référence projet `rolpapzbszmfdhrfqkfy`, base `postgres`, moteur `PostgreSQL 17.12 on x86_64-pc-linux-gnu` sur `aws-0-eu-west-1.pooler.supabase.com:5432`.
2. **Exclusion de la Production** : `prod_ref = nbstkcvovldxjqddvrvn`, `staging_distinct_from_production = true`, `isolation_errors = []`.
3. **4 variables STAGING disponibles dans le runtime serveur** (`STAGING_PG_DSN`, `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_PUBLISHABLE_KEY`) : `node = true x4`, `python.received_all_4 = true`, `pg_ok = true`, `rest_ok = true` (aucune valeur secrète exposée).
4. **PostgreSQL TLS strict** : `sslmode = verify-full` avec certificat racine épinglé `supabase/certs/prod-ca-2021.crt` (SHA-256 `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`).
5. **Unicité et état initial de J2** : 1 seule ligne active trouvée (`23e35bd9-...`), `1-1`, `finished`, `pending`, ni ambiguë ni arbitrée différemment.
6. **Protection de J5** : 1 ligne active (`94e77a6b-...`), `1-1`, `finished`, `pending`.
7. **Gouvernance Phase 3.14B active** : `0` divergence ouverte sur les 4 `ingest_discrepancies` arbitrées (toutes verrouillées `"editorial_arbitration": true`, `"prevent_auto_reopen": true`), J1 (`23220094-...`) `finished / validated`, classements ISCA / Stade d'Abidjan / ES Agboville `validated`, `0` résidu `yakro-fc`.

---

## 3. État initial sur STAGING (avant arbitrage 3.16B)

| Entité / Indicateur | Identifiant / Valeur avant 3.16B |
| --- | --- |
| **J2** `match:2026-2027:j2:asec-mimosas-vs-stella-club` | `id = 23e35bd9-4de3-4b55-bfce-31fb1fa6956b` (`run_id = d577133b-d0f6-4523-b55e-a7b90cd2800f`, `raw_snapshot_id = 4d6a1710-b191-43fc-820c-9edc7f5129f6`), `source = '10namic'`, `status = 'finished'`, `home_score = 1`, `away_score = 1`, `validation_status = 'pending'`, `kickoff_at = NULL`, `venue = NULL`, `is_current = true`, `previous_version_id = NULL` |
| **Snapshot brut lié (`10namic`)** | `4d6a1710-b191-43fc-820c-9edc7f5129f6` (`content_hash = 489d94d62d5ef1aed8d9998351b2f13d4bad8023b95e4ede73f1b9aa6b3558ff`, `collected_at = 2026-12-16T16:43:31.563Z`) |
| **J5** `match:2026-2027:j5:sol-fc-vs-es-agboville` | `id = 94e77a6b-1a55-4f99-a186-88fb1d8038cb`, `status = 'finished'`, `home_score = 1`, `away_score = 1`, `validation_status = 'pending'`, `is_current = true` |
| **Compteurs STAGING globaux** | `runs = 3`, `snapshots = 6`, `active_clubs = 26`, `active_players = 27`, `active_matches = 80`, `total_matches = 170`, `active_standings = 26`, `open_discrepancies = 0` |
| **`can_promote_staging_record` (J2 / J5)** | `j2_can_promote = false`, `j5_can_promote = false` |

---

## 4. Décision éditoriale appliquée et traçabilité

### 4.1 Écriture transactionnelle sur STAGING
L'application a été exécutée atomiquement en une transaction PostgreSQL via les mécanismes existants (`ingest_runs` + `public.ingest_stage_record('ingest_staging_matches', ...)` + `ingest_error_logs`) :

- **Décision enregistrée** : `DEC-316B-J2-ASEC-STELLA-10NAMIC`
- **Match** : `match:2026-2027:j2:asec-mimosas-vs-stella-club` (Saison `2026-2027`, J2, `asec-mimosas` vs `stella-club`)
- **Score retenu** : **`0 - 0`** (écartant `1 - 1` de `10namic`)
- **Statut sportif & gouvernance** : **`finished`** / **`validated`**, `season_verified = true`, `detected_season = '2026-2027'`, `quarantine_reason = NULL`
- **Date de match conservée** : `2026-10-04T00:00:00Z`
- **Stade & réserve documentaire** :
  - Valeur enregistrée : **`Stade Alassane Ouattara d'Ebimpé`**
  - Provenance explicite (`ingest_runs.metadata` + `ingest_error_logs.context` + `editorial_decisions.py`) : **`Calendrier officiel de l'ASEC Mimosas (https://www.asec.ci/season/results)`**
  - Réserve documentaire explicite : **`Des sources secondaires indiquent d'autres stades (ex. Stade Robert-Champroux sur afad.ci).`**
  - Indicateur terrain : **`venue_verified_independently_on_ground = false`** (non présenté comme vérifié indépendamment sur le terrain)
- **Motif & sources de preuve** : résultat `0-0` publié par le site officiel de l'ASEC Mimosas, corroboré par AFAD (`https://afad.ci/match/j2-asec-vs-stella/`) et cohérent avec les classements indépendants (`10namic`, `afad`, `asec`).

### 4.2 Gouvernance locale et protection anti-réouverture (`scraper/onze_scraper/editorial_decisions.py`)
- Ajout de `provenance_notes` sur `EditorialDecision` (propagé automatiquement dans le contexte d'audit `EditorialArbitrationApplied`).
- Ajout de **`DEC-316B-J2-ASEC-STELLA-10NAMIC`** (avec pré-condition stricte `status='finished', home_score=1, away_score=1` empêchant tout écrasement si la source change ultérieurement) et **`DEC-316B-J2-ASEC-STELLA-CORROBORATED`** (pour `afad` / `asec`).
- Ajout de 4 verrous **`DiscrepancyLock`** dans `APPROVED_DISCREPANCY_LOCKS` pour J2 (`home_score` et `away_score`, `afad` vs `10namic` et `10namic` vs `asec`), garantissant la non-réouverture automatique via `is_editorial_discrepancy_protected()`.

---

## 5. Identifiants des versions et historique

| Objet STAGING | Identifiant (UUID / Hash) | État vérifié après écriture |
| --- | --- | --- |
| **Run d'application 3.16B** (`ingest_runs`) | `835d2749-e2eb-4592-833e-41ff9d1d04c6` | `status = 'completed'`, `source = 'editorial_arbitration:3.16b'`, `staged_records_count = 1`, `errors_count = 1` |
| **Ancienne version J2** (`ingest_staging_matches`) | `23e35bd9-4de3-4b55-bfce-31fb1fa6956b` | **Conservée** (`is_current = false`, `superseded_at = 2026-12-17T11:39:24.858Z`, `1-1`, `pending`) |
| **Nouvelle version active J2** (`ingest_staging_matches`) | `d5ab0c2a-040c-4b57-83e9-75981684c991` | **Active** (`is_current = true`, `previous_version_id = 23e35bd9-4de3-4b55-bfce-31fb1fa6956b`, `0-0`, `finished`, `validated`) |
| **`payload_hash` actif J2** (gouvernance SHA-256) | `f7c62acce5175fef0760c884646537c2a7942b057881a2351d3fdc68683ea156` | Aligné bit-à-bit avec `SupabasePostgRESTStorage._governance_state_hash(recompute_match_payload_hash(...))` |
| **Snapshot brut préservé** (`ingest_raw_snapshots`) | `4d6a1710-b191-43fc-820c-9edc7f5129f6` | Strictement inchangé |
| **Trace d'arbitrage** (`ingest_error_logs`) | `6aa2f951-fb96-4f77-8fc1-f59baf0fcb96` | `error_type = 'EditorialArbitrationApplied'`, contexte complet avec provenance et réserve documentaire |
| **Preuve d'idempotence RPC** | `ingest_stage_record(...)` ré-invoqué avec le même payload | Retour : `{"action": "unchanged_skipped", "id": "d5ab0c2a-040c-4b57-83e9-75981684c991"}` |

---

## 6. Comparaison avant / après et état final de J2 et J5

| Entité / Compteur | Avant 3.16B | Après 3.16B (relecture directe STAGING) | Contrôle |
| --- | --- | --- | --- |
| **J2** (`match:2026-2027:j2:asec-mimosas-vs-stella-club`) | `1-1`, `finished`, `pending`, `venue=NULL` | **`0-0`**, **`finished`**, **`validated`**, `venue="Stade Alassane Ouattara d'Ebimpé"`, **`is_current=true`** (1 seule version courante) | **Conforme** |
| **J2** `can_promote_staging_record` | `false` | **`true`** | **Conforme** |
| **J5** (`match:2026-2027:j5:sol-fc-vs-es-agboville`) | `94e77a6b-...`, `1-1`, `finished`, `pending`, `is_current=true` | **`94e77a6b-...`, `1-1`, `finished`, `pending`, `is_current=true`**, `previous_version_id=NULL` | **Strictement inchangé** |
| **J5** `can_promote_staging_record` | `false` | **`false`** | **Protégé** |
| `ingest_staging_matches` (actives / total) | `80 / 170` | **`80 / 171`** (`+1` version J2 uniquement) | **Aucun autre match modifié** |
| `ingest_discrepancies` ouvertes | `0` | **`0`** | **Aucune réouverture** |
| Résidus `yakro-fc` actifs | `0` (`0/0/0`) | **`0`** (`0/0/0`) | **Intact** |
| Production (`nbstkcvovldxjqddvrvn`) | Intacte | **Intacte (zéro accès)** | **Intact** |

---

## 7. Contrôle de non-régression et résultats des tests

Tests ajoutés/mis à jour dans `scraper/tests/test_phase314b_arbitration_and_collectors.py` :
- `test_j2_asec_stella_arbitrated_in_316b_while_j5_sol_agboville_remains_un_arbitrated` : vérifie l'application de `DEC-316B-J2-ASEC-STELLA-10NAMIC`, le passage de J2 à `0-0` / `finished` / `validated` / `Stade Alassane Ouattara d'Ebimpé`, la présence de la provenance et de la réserve documentaire dans `EditorialArbitrationApplied`, et le maintien de J5 en `DIVERGENT` non publiable.
- `test_j5_single_source_remains_pending_without_editorial_decision` : confirme que J5 seul-source reste `PENDING` et non publiable.
- `test_j2_editorial_decision_does_not_overwrite_if_precondition_differs` : garantit que la règle J2 ne s'applique pas aveuglément si la pré-condition diffère.
- `test_with_live_flag_disabled_in_unit_tests` : vérifie les `9` décisions éditoriales, `8` verrous de divergence et le verrou anti-réouverture de J2.

| Contrôle exécuté | Commande | Résultat |
| --- | --- | --- |
| Tests Python complets | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` | **PASS — `57/57` tests OK** (`7.161s`) |
| Compilation bytecode Python | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **PASS — code `0`** |
| Tests pont serveur Node ↔ Python | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs` | **PASS — `5/5` tests OK** (`957.3ms`) |
| Vérification TypeScript | `npm run typecheck` (`tsc --noEmit`) | **PASS — `0` erreur** |
| Build complet Vite + Nitro + PWA | `npm run build` (`vite build`) / `compile_applet` | **PASS — client + SSR + Nitro OK** |

---

## 8. Prochaine phase recommandée

1. **Traitement de J5 (`SOL FC – ES Agboville`)** : effectuer une vérification humaine d'une source primaire officielle (communiqué ou feuille de match FIF) avant toute autorisation d'arbitrage sur J5 ; à défaut, le maintenir `pending` en STAGING.
2. **Checkpoint Git / Revue de promotion** : une fois les arbitrages souhaités finalisés, consolider les modifications locales sur GitHub (`futuristic77/ONZE-CI-V1`), puis planifier une phase dédiée d'audit pré-promotion avant toute mise à jour contrôlée de la Production.
