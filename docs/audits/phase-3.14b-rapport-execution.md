# ONZE CI — Phase 3.14B : Rapport d'exécution, arbitrages éditoriaux, normalisation canonique et extension des collecteurs

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Compétition & Saison** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027`
- **Date d'exécution** : `2026-12-16` / `2026-12-17`
- **Base de référence** : `docs/audits/phase-3.13-arbitrage-editorial.md` & `docs/audits/phase-3.14a-plan-corrections.md`
- **Run d'application STAGING** : `627d43cd-5514-4caf-8f9a-f61668d942e9` (`source = 'editorial_arbitration:3.14b'`, `status = 'completed'`)
- **Environnement cible autorisé** : Supabase **STAGING uniquement** (`rolpapzbszmfdhrfqkfy`)
- **Production (`nbstkcvovldxjqddvrvn`)** : **strictement intacte, zéro lecture, zéro écriture, `sync-ligue1` V6 inchangé**
- **Statut global** : **EXÉCUTÉ ET CERTIFIÉ SUR STAGING + TESTS LOCAUX 100 % VERTS**

---

## 1. Périmètre d'autorisation strictement respecté

| Périmètre | Statut | Détail vérifié |
| --- | --- | --- |
| Supabase **STAGING** (`rolpapzbszmfdhrfqkfy`) | **Modifié de façon contrôlée** | Plans A, B et C appliqués atomiquement en transaction PostgreSQL (`run_id = 627d43cd-5514-4caf-8f9a-f61668d942e9`) |
| Supabase **Production** (`nbstkcvovldxjqddvrvn`) | **Intact (zéro accès)** | Non configuré dans les ponts serveur, exclu par garde-fou cryptographique et contrôle d'identité |
| Edge Function `sync-ligue1` V6 | **Intact** | Aucune modification, aucun redéploiement |
| Schéma SQL / Migrations | **Intact** | Aucune migration SQL ajoutée ni exécutée |
| Interface UI / Design System (`src/`) | **Intact** | Routes temporaires internes supprimées ; `src/routes/` identique à l'état initial (13 fichiers) |
| J2 `ASEC–Stella` & J5 `SOL–Agboville` (Plan D) | **Intacts sur STAGING** | Aucune écriture distante ; détectés localement comme divergences ouvertes |
| Git commit / push / deploy | **Non exécuté** | Aucune opération Git effectuée (dépôt sans `.git` dans le conteneur sandbox) |

---

## 2. Prévol obligatoire et isolation STAGING certifiée

Avant toute écriture distante, le prévol via le pont serveur Node → Python a certifié :
- **Identité STAGING** : projet REST `rolpapzbszmfdhrfqkfy` (`https://rolpapzbszmfdhrfqkfy.supabase.co`), distinct de la Production `nbstkcvovldxjqddvrvn` (`staging_distinct_from_production = true`).
- **4 variables STAGING transmises** (`STAGING_PG_DSN`, `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_PUBLISHABLE_KEY`) : `received_all_4 = true`, `rest_ok = true`, `pg_ok = true`, `isolation_errors = []`.
- **PostgreSQL TLS strict** : hôte `aws-0-eu-west-1.pooler.supabase.com:5432`, base `postgres`, `sslmode = require` + vérification stricte `verify-full` et certificat racine épinglé (`Supabase Root 2021 CA`).
- **Inventaire initial STAGING avant 3.14B** (`preflight_314b.json`) :
  - `ingest_runs` : `2` (`d577133b-...` et `de1e98d1-...`)
  - `ingest_raw_snapshots` : `6`
  - `ingest_staging_clubs` : `26` (`26` actives)
  - `ingest_staging_players` : `61` (`27` actives)
  - `ingest_staging_matches` : `160` (`80` actives)
  - `ingest_staging_standings` : `26` (`26` actives)
  - `ingest_discrepancies` : `4` (`4` ouvertes)
  - `ingest_error_logs` : `16`

---

## 3. Plan A — Résolution atomique des 4 divergences de classement

Les 4 divergences auditées en Phase 3.13 ont été arbitrées sans altérer les snapshots bruts ni supprimer les versions antérieures (`is_current = false, superseded_at = now(), previous_version_id = <old_id>`).

### 3.1 Nouvelles versions `ingest_staging_standings` créées (`6` lignes versionnées)

| Club & Source | Ancien UUID (`is_current=false`) | Nouvel UUID (`is_current=true`) | Avant | Après (validé) |
| --- | --- | --- | --- | --- |
| `isca` (`10namic`) | `f0fe3792-72e0-4bfe-a374-ab3ab823e42e` | `5aef291d-776a-4a0d-8f67-913c71458a6d` | `rank=2, GF=12, GA=9, GD=+3, divergent` | **`rank=3, GF=10, GA=9, GD=+1, validated`** |
| `isca` (`afad`) | `b0b331fc-d5c2-4baf-a677-dddb28044d30` | `06d1fbec-d421-4fb5-878d-dec69e7969d2` | `rank=3, GF=10, GA=9, GD=+1, divergent` | **`rank=3, GF=10, GA=9, GD=+1, validated`** |
| `stade-abidjan` (`10namic`) | `1acac7c0-552b-4f40-b118-bced20cefffb` | `1349a447-63ef-4372-9209-cc69d00ff5b1` | `rank=3, GF=13, GA=11, GD=+2, divergent` | **`rank=2, GF=13, GA=11, GD=+2, validated`** |
| `stade-abidjan` (`afad`) | `9a96ade5-1362-4b82-9acf-d2de7fd888a4` | `f7fda93c-d639-4094-9f52-2799327005b2` | `rank=2, GF=13, GA=11, GD=+2, divergent` | **`rank=2, GF=13, GA=11, GD=+2, validated`** |
| `es-agboville` (`10namic`) | `787fcd0d-42f3-4733-884a-3ae42b0bb813` | `3d7bc446-84c0-42fb-b8a1-a8f251689619` | `rank=10, GF=8, GA=7, GD=+1, divergent` | **`rank=10, GF=8, GA=7, GD=+1, validated`** |
| `es-agboville` (`afad`) | `f75286e1-185b-46f0-bcfd-8a6b9ec10626` | `8d05a0d5-4fba-414c-ba44-6764736e75c3` | `rank=10, GF=8, GA=8, GD=0, divergent` | **`rank=10, GF=8, GA=7, GD=+1, validated`** |

### 3.2 Clôture des 4 lignes `ingest_discrepancies` et verrou anti-réouverture

Toutes clôturées avec `resolved_by = 'system:editorial-arbitration-phase-3.14b'`, `resolved_at = '2026-12-16T17:45:00Z'`, et `resolution_notes` JSON structuré contenant `"editorial_arbitration": true`, `"prevent_auto_reopen": true`, valeurs initiales, valeur retenue, dossier et URLs de preuve :

| UUID | `dedupe_key` | Champ | Statut appliqué | Valeur retenue |
| --- | --- | --- | --- | --- |
| `44c833f7-5905-4887-835a-20e18853a945` | `standing:2026-2027:isca` | `goals_for` | `accepted_secondary` | `10` |
| `17362feb-eaab-40f0-8510-d8b3b85b0bed` | `standing:2026-2027:isca` | `rank` | `accepted_secondary` | `3` |
| `e86376a4-e404-4a9c-b4e3-fc60ae5eb380` | `standing:2026-2027:stade-abidjan` | `rank` | `accepted_secondary` | `2` |
| `4deceebc-cec4-4b2e-96d3-67c66fabec57` | `standing:2026-2027:es-agboville` | `goals_against` | `accepted_primary` | `7` |

**Protection anti-réouverture déterministe** : dans `scraper/onze_scraper/editorial_decisions.py` (`is_editorial_discrepancy_protected`) et `supabase_staging.py` (`_persist_discrepancy`), toute réoccurrence de la même `discrepancy_key` portée par une ligne résolue avec verrou éditorial (`editorial_arbitration=true` / `prevent_auto_reopen=true` ou acteur `system:editorial-arbitration*` enregistré dans `APPROVED_DISCREPANCY_LOCKS`) est **ignorée sans créer de nouvelle divergence ouverte**, tandis que les résolutions manuelles classiques conservent leur comportement de réouverture.

---

## 4. Plan B — Requalification du match J1 `Yamoussoukro FC – ASEC Mimosas`

- **Ancienne version conservée (`is_current=false`)** : `cf86c291-866a-48d1-95da-f1de1ed3f124` (`match:2026-2027:j1:yakro-fc-vs-asec-mimosas`, `status='unknown'`, `validation_status='rejected'`).
- **Nouvelle version active (`is_current=true`)** : `23220094-d3c2-48cc-837d-3ce69e9101f2` (`previous_version_id = cf86c291-866a-48d1-95da-f1de1ed3f124`) :
  - `dedupe_key` : **`match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas`**
  - `home_club_slug` : `yamoussoukro-fc`, `away_club_slug` : `asec-mimosas`
  - `status` : **`finished`**
  - `home_score` / `away_score` : **`1` - `0`**
  - `kickoff_at` : **`2026-09-26T15:30:00Z`**
  - `venue` : **`Stade Charles Konan Banny`**
  - `validation_status` : **`validated`**, `season_verified = true`, `quarantine_reason = NULL`.

---

## 5. Plan C — Normalisation canonique `yakro-fc` → `yamoussoukro-fc`

### 5.1 Modification canonique locale (`scraper/onze_scraper/canonical.py`)
- Suppression de l'entrée séparée `yakro-fc` dans `CANONICAL_CLUBS`.
- Mapping explicite dans `CLUB_ALIASES` : `"yakro": "yamoussoukro-fc"` et `"yakro fc": "yamoussoukro-fc"`.
- `normalize_club_name("Yakro FC")` et `normalize_club_name("Yakro")` retournent désormais `("yamoussoukro-fc", "Yamoussoukro FC")`.

### 5.2 Consolidation non-destructive sur STAGING (`12` lignes actives versionnées)

| Entité (`10namic`) | Ancien UUID (`is_current=false`) | Nouvel UUID (`is_current=true`) | Clé canonique active | Statut |
| --- | --- | --- | --- | --- |
| Club | `937da310-4d25-4ca2-919d-a3f85e474ce2` | `ea844126-5426-4492-9ff3-f8d4dcd37db7` | `club:2026-2027:yamoussoukro-fc` | `pending` |
| Classement | `ccf2b7eb-8afb-4daa-9731-aaa6f0571286` | `07ab9093-65cb-417f-85a1-a2e9ec40b548` | `standing:2026-2027:yamoussoukro-fc` | `pending` |
| Match J1 | `cf86c291-866a-48d1-95da-f1de1ed3f124` | `23220094-d3c2-48cc-837d-3ce69e9101f2` | `match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas` | `finished / validated` (Plan B) |
| Match J2 | `eea5ec63-7021-4699-b13c-38ed66ba336e` | `231f5a8e-dd49-422a-9378-55e15865551e` | `match:2026-2027:j2:fc-mouna-vs-yamoussoukro-fc` | `finished / pending` |
| Match J3 | `45dac0d6-cc97-4e59-accc-bae4cd0fce8a` | `c8229dbc-fff9-4b3b-8077-bdc7742585a4` | `match:2026-2027:j3:stella-club-vs-yamoussoukro-fc` | `finished / pending` |
| Match J4 | `507f4431-20d0-43ad-99ec-4190d7a0ae49` | `856e37eb-f79b-40d8-9bbd-98b3070ed8e8` | `match:2026-2027:j4:yamoussoukro-fc-vs-sol-fc` | `finished / pending` |
| Match J5 | `5e37ae25-00c6-4900-9986-34248c5b73a8` | `33886b7e-eaa6-4dcb-83e6-f71accdae0a2` | `match:2026-2027:j5:afad-plateau-vs-yamoussoukro-fc` | `finished / pending` |
| Match J6 | `8cd854b1-6484-4fe9-b2a0-e27ed3b4567b` | `8b698f79-b15b-4404-808a-cce97bf4d7e4` | `match:2026-2027:j6:yamoussoukro-fc-vs-es-agboville` | `finished / pending` |
| Match J7 | `e0615ba2-e0fc-4529-bf54-f386d0839f5e` | `3a698f21-8ef1-473e-b65e-37a5d3810c0a` | `match:2026-2027:j7:yamoussoukro-fc-vs-isca` | `finished / pending` |
| Match J8 | `5d540b50-e30e-4640-a8b1-81a01326ca77` | `ce949064-97c1-4220-abde-f5722c37300a` | `match:2026-2027:j8:zoman-fc-vs-yamoussoukro-fc` | `finished / pending` |
| Match J9 | `77f53f4d-d82a-47f8-b8ab-34df55bf2ee8` | `5c2e4ea7-e52a-4120-bffd-35d2322348cc` | `match:2026-2027:j9:fc-san-pedro-vs-yamoussoukro-fc` | `finished / pending` |
| Match J10 | `b61964ce-a989-44c4-9227-0871841f5654` | `7ce281e3-f72c-4887-8f44-5bb380655544` | `match:2026-2027:j10:yamoussoukro-fc-vs-us-tchologo` | `scheduled / pending` |

Le contrôle post-application confirme **`0` club actif, `0` classement actif et `0` match actif** sous le slug `yakro-fc` (`residualYakro = 0/0/0`).

---

## 6. Plan D — Divergences J2 et J5 volontairement maintenues en attente

Conformément à l'autorisation explicite :
- **J2 `ASEC Mimosas – Stella Club`** (`23e35bd9-4de3-4b55-bfce-31fb1fa6956b`) reste intact sur STAGING à **`1-1` (`pending`)** ;
- **J5 `SOL FC – ES Agboville`** (`94e77a6b-1a55-4f99-a186-88fb1d8038cb`) reste intact sur STAGING à **`1-1` (`pending`)** ;
- Aucune règle dans `APPROVED_EDITORIAL_DECISIONS` ne modifie J2 ou J5 ; les tests locaux confirment leur détection automatique comme divergences bloquantes dès qu'une source secondaire (`afad` / `asec`) est confrontée à `10namic`.

---

## 7. Plan E — Extension locale de `AfadCollector` (`scraper/onze_scraper/collectors/afad.py`)

- **Nouveau paramètre `standings_url`** : permet de collecter le classement complet (16 clubs) depuis `https://afad.ci/classement/classement-ligue1/` avec fallback sur `https://afad.ci/`.
- **Nouvelle méthode `parse_club_matches_html` + `club_match_urls`** : collecte uniquement les rencontres `sp-event-blocks` strictement étiquetées **`Ligue 1`** et **`2026-2027`** depuis `/club/<slug>/` (extraction de la journée `J\d+`, équipes, score `sp-result`, date `<time content=...>`, stade `.sp-event-venue` ; rejet `MatchdayMissing` si journée absente ; exclusion stricte des coupes et saisons antérieures).
- **Invariants conservés intactement** :
  - `is_allowed_afad_squad_url()` continue de bloquer tout import d'effectif depuis `/club/<autre-club>/` (`NonAfadClubUrlRejected`) ;
  - filtrage des rôles staff (`_is_staff_role`) et filtrage saison par carte (`sp_season-*`) maintenus sans changement.

---

## 8. Plan F — Création du collecteur `AsecCollector` (`scraper/onze_scraper/collectors/asec.py`)

- **Classement** (`https://www.asec.ci/season/ranking`) : parse le tableau des 16 clubs Ligue 1 et vérifie la saison active `2026-2027` sur les titres (`Ligue 1 : SAISON 2026-2027`) sans se faire tromper par les liens d'archives du menu déroulant (`2022-2023`, `2023-2024`, etc.).
- **Résultats** (`https://www.asec.ci/season/results`) :
  - inclut exclusivement les cartes dont l'en-tête commence par `Ligue 1` (exclut `CAF Champions League`, coupes, etc.) ;
  - déduplique les bannières répétées par `dedupe_key` (ex. double carte J9) ;
  - extrait score `finished` (`feature-box-icon`), statut `scheduled` si heure sans score, date française/anglaise et stade (`feature-box-info`).
- **Effectif** (`https://www.asec.ci/season/team`) :
  - strictement limité à `club_slug = "asec-mimosas"` avec `club_ownership_verified = True` ;
  - exclut automatiquement les membres du staff (`_is_staff_role`) ;
  - **ne fabrique jamais** `season_verified = True` lorsque la page d'effectif n'affiche aucune balise de saison (`SeasonUnverified` journalisé, `season_verified = False`, promotion bloquée par `can_publish_to_production`).

---

## 9. Gouvernance éditoriale et traçabilité dans le code

- **`scraper/onze_scraper/contracts.py`** : ajout du champ `editorial_decision_id: str | None = None` sur `MatchRecord` et `StandingRecord`, transmis dans les métadonnées STAGING (`metadata.governance`) et reconnu par `resolve_governance_state()` (`editorial_arbitrated`).
- **`scraper/onze_scraper/editorial_decisions.py`** : registre audité `APPROVED_EDITORIAL_DECISIONS` (7 règles) et `APPROVED_DISCREPANCY_LOCKS` (4 verrous), fonction `apply_editorial_decisions()` avec pré-conditions strictes (`expected_played`, `expected_points`, `expected_raw_values`) empêchant tout écrasement aveugle si une journée ultérieure modifie les statistiques, et émission de traces `EditorialArbitrationApplied`.
- **`scraper/onze_scraper/reconciliation.py`** : application de `editorial_decisions` avant le rapprochement croisé ; prise en compte des enregistrements arbitrés et vérifiés dans `_reconcile_entity_group()`.
- **`scraper/onze_scraper/storage/supabase_staging.py`** : intégration de `is_editorial_discrepancy_protected()` dans `_persist_discrepancy()` pour empêcher la réouverture automatique des divergences arbitrées.
- **`scraper/onze_scraper/pipeline.py`** : câblage de `editorial_decisions=APPROVED_EDITORIAL_DECISIONS` par défaut et des options `include_asec`, `include_extended_afad`, `afad_club_match_urls` dans `build_default_providers()`.

---

## 10. Inventaire exact des fichiers modifiés et créés

- **Code Python (`scraper/onze_scraper/`)** :
  - Modifiés : `canonical.py`, `contracts.py`, `reconciliation.py`, `pipeline.py`, `collectors/afad.py`, `storage/supabase_staging.py`.
  - Créés : `editorial_decisions.py`, `collectors/asec.py`.
- **Tests Python (`scraper/tests/`)** :
  - Modifiés : `test_phase39_hardening.py` (mise à jour des assertions `yakro-fc` → `yamoussoukro-fc` sans altérer le vecteur SHA-256 historique), `test_phase314a_editorial_non_regression.py`.
  - Créé : `test_phase314b_arbitration_and_collectors.py`.
- **Audit (`docs/audits/`)** :
  - Créé : `docs/audits/phase-3.14b-rapport-execution.md`.
- **Routes applicatives (`src/routes/`)** : aucune route temporaire laissée sur disque (vérification `list_dir` : 13 fichiers d'origine uniquement).

---

## 11. Vérification distante STAGING post-application (`postverify_314b.json`)

| Indicateur STAGING (`rolpapzbszmfdhrfqkfy`) | Avant 3.14B | Après 3.14B | Contrôle |
| --- | --- | --- | --- |
| `ingest_runs` | `2` | **`3`** | Run `627d43cd-...` (`completed`) enregistré |
| `ingest_raw_snapshots` | `6` | **`6`** | Aucun snapshot altéré |
| `ingest_staging_clubs` (total / actives / historique) | `26 / 26 / 0` | **`27 / 26 / 1`** | `yakro-fc` historisé, `yamoussoukro-fc` actif |
| `ingest_staging_players` (total / actives) | `61 / 27` | **`61 / 27`** | Intact (`6` pending vérifiés, `21` rejetés `season_verified=false`) |
| `ingest_staging_matches` (total / actives / historique) | `160 / 80 / 80` | **`170 / 80 / 90`** | 10 matchs `10namic` versionnés (dont J1 requalifié) |
| `ingest_staging_standings` (total / actives / historique) | `26 / 26 / 0` | **`33 / 26 / 7`** | 6 lignes Plan A + 1 ligne `yamoussoukro-fc` versionnées |
| `ingest_discrepancies` (total / ouvertes) | `4 / 4` | **`4 / 0`** | **0 divergence ouverte** |
| `ingest_error_logs` | `16` | **`19`** | +3 traces d'arbitrage éditorial `3.14B` |
| Résidus `yakro-fc` actifs | `12` (`1+1+10`) | **`0`** | `yakro_clubs=0, yakro_standings=0, yakro_matches=0` |
| Doublons actifs de rang / slug | `0` | **`0`** | `duplicateRankCheck=[]`, `duplicateClubSlugCheck=[]`, `duplicateStandingSlugCheck=[]` |
| `can_promote_staging_record` (J1, ISCA, Stade, Agboville) | `false` | **`true`** | `j1_can_promote=true, isca_can_promote=true, stade_can_promote=true, agbo_can_promote=true` |
| J2 `ASEC–Stella` & J5 `SOL–Agboville` | `pending (1-1)` | **`pending (1-1)`** | Strictement inchangés |

---

## 12. Contrôle live en lecture seule des nouveaux collecteurs (zéro écriture STAGING)

Un contrôle live en lecture seule (`PoliteHttpClient` sans persistance) a été exécuté sur `10namic.ci`, `afad.ci` (`/classement/classement-ligue1/`, 4 pages `/club/<slug>/`, `/equipe/`) et `asec.ci` (`/season/ranking`, `/season/results`, `/season/team`) :
- **10NAMIC** : `16` clubs, `16` classements, `80` matchs, `0` slug `yakro-fc` résiduel, `yamoussoukro-fc` présent.
- **AFAD étendu** : `16` classements via `/classement/classement-ligue1/`, `33` matchs Ligue 1 `2026-2027` sur les 4 fiches clubs testées, `27` joueurs AFAD (`6` `season_verified=true`), **`0` joueur importé pour d'autres clubs**.
- **ASEC (`asec.ci`)** : `16` classements (`Ligue 1 : SAISON 2026-2027` vérifiée), `9` matchs Ligue 1 (dont J1 `Yamoussoukro FC 1-0 ASEC Mimosas` au `Stade Charles Konan Banny`, `can_publish_to_production = True`), `34` joueurs strictement scopés `asec-mimosas` avec `0` staff, `season_verified = False` et `SeasonUnverified` correctement journalisé.
- **Constat factuel important sur l'évolution live des sources au 17/12** : les classements publics sur `10namic.ci`, `afad.ci` et `asec.ci` ont commencé à intégrer des matchs ultérieurs au jeu de données J9/J10 (plusieurs clubs affichent des évolutions sur `SOA`, `AFAD Plateau`, `SOL FC`, `Zoman FC`, `OFC Adiaké`, `US Tchologo`, générant de nouvelles divergences multi-sources dans le dry-run live, tandis que **J2 `ASEC–Stella` `1-1` vs `0-0`** continue de remonter proprement en divergence ouverte entre `10namic` et `afad`/`asec`).

---

## 13. Tests et vérifications exécutés (après toutes les éditions finales)

| Contrôle | Commande | Résultat |
| --- | --- | --- |
| Suite complète Python (`unittest`) | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -v` | **PASS — `55/55` tests OK** (`6.86s`) |
| Compilation bytecode Python | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **PASS — code de sortie `0`** |
| Tests du pont Node ↔ Python | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs` | **PASS — `5/5` tests OK** |
| Vérification TypeScript | `npm run typecheck` (`tsc --noEmit`) | **PASS — `0` erreur** |
| Build complet Vite + Nitro + PWA | `npm run build` (`vite build`) / `compile_applet` | **PASS — client + SSR + Nitro compilés** |
| Linter applet (`lint_applet`) | `npm run lint` | Non applicable (`package.json` ne définit pas de script `lint` ; TypeScript strict vérifié via `tsc --noEmit`) |

---

## 14. Sécurité, isolation et confidentialité

- Aucune clé secrète, aucun mot de passe PostgreSQL, aucun jeton JWT/Service Role et aucun DSN complet n'est écrit dans le code source, les tests ou ce rapport.
- Toutes les opérations STAGING ont respecté l'isolation stricte de projet (`rolpapzbszmfdhrfqkfy != nbstkcvovldxjqddvrvn`) et TLS strict (`verify-full`).

---

## 15. Invariants garantis et limites constatées

1. **Aucune réouverture silencieuse des 4 divergences 3.14B** tant que les valeurs sources de l'état J9 perdurent.
2. **Protection contre l'écrasement sur futures journées** : si `played`, `points` ou les valeurs brutes d'un club évoluent (ex. J10/J11 jouées), les décisions 3.14B ne réécrivent pas aveuglément les nouvelles statistiques (`test_editorial_decisions_do_not_blindly_overwrite_future_matchday_changes`).
3. **Note technique sur `payload_hash`** : la consolidation STAGING 3.14B a conservé le schéma de hash historique des lignes `10namic` de Phase 3.12 (`kickoff_time_label` inclus sur certains matchs et colonnes de classement 3.12). Lors de la prochaine ré-ingestion Python unifiée avec `recompute_standing_payload_hash` / `recompute_match_payload_hash`, une version unique de convergence harmonisera le `payload_hash` de ces enregistrements sans altérer leurs valeurs métier ni leur statut `validated`.
4. **Effectif `asec.ci/season/team`** : tant que la page d'effectif d'ASEC n'indique pas explicitement la saison `2026-2027` dans le HTML, ces joueurs restent volontairement en `season_verified = false` et ne peuvent pas être promus en Production.

---

## 16. État du dépôt local pour le prochain checkpoint Git

Le conteneur de travail actuel ne contient pas de répertoire `.git` ; aucun `git commit` ni `git push` n'a donc été exécuté. Liste des fichiers applicatifs prêts à être intégrés au prochain checkpoint Git :
- `scraper/onze_scraper/canonical.py`
- `scraper/onze_scraper/contracts.py`
- `scraper/onze_scraper/editorial_decisions.py`
- `scraper/onze_scraper/reconciliation.py`
- `scraper/onze_scraper/pipeline.py`
- `scraper/onze_scraper/collectors/afad.py`
- `scraper/onze_scraper/collectors/asec.py`
- `scraper/onze_scraper/storage/supabase_staging.py`
- `scraper/tests/test_phase39_hardening.py`
- `scraper/tests/test_phase314a_editorial_non_regression.py`
- `scraper/tests/test_phase314b_arbitration_and_collectors.py`
- `docs/audits/phase-3.14b-rapport-execution.md`

---

## 17. Recommandations et prochaines étapes

1. **Arbitrage humain de J2 (`ASEC–Stella`) et J5 (`SOL–Agboville`)** : valider éditorialement les scores exacts avant d'autoriser une éventuelle Phase 3.14C ou de nouvelles entrées dans `APPROVED_EDITORIAL_DECISIONS`.
2. **Troisième ingestion contrôlée sur STAGING (Phase 3.15 proposée)** : activer `include_asec=True` et `include_extended_afad=True` + `/club/<slug>/` en STAGING uniquement afin d'actualiser les journées post-J10 déjà publiées sur `10namic.ci`, `afad.ci` et `asec.ci`, et vérifier la nouvelle convergence multi-sources.
3. **Maintenir la Production (`nbstkcvovldxjqddvrvn`) verrouillée** jusqu'à clôture des divergences résiduelles et validation explicite d'une phase de promotion dédiée.
