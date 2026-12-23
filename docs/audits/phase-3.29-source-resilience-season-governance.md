# PHASE 3.29 — FIABILISATION DES SOURCES PUBLIQUES, COUVERTURE DES DONNÉES ET GOUVERNANCE DES SAISONS

**Date d'exécution :** 22 décembre 2026  
**Projet :** ONZE CI (`futuristic77/ONZE-CI-V1`)  
**Environnement autorisé :** Supabase STAGING (`rolpapzbszmfdhrfqkfy`) — lecture seule sur l'état distant  
**Environnement interdit :** Supabase Production (`nbstkcvovldxjqddvrvn`) — **0 contact**  
**Exclusion stricte :** API-Football totalement hors périmètre (aucune modification, configuration, exécution ou consommation de quota)

---

## 1. Contexte et périmètre d'exécution

La Phase 3.29 poursuit la consolidation engagée en Phase 3.28 sur la chaîne de collecte, de normalisation, de réconciliation et de gouvernance des saisons d'ONZE CI exclusivement à partir des sources publiques autorisées (10NAMIC, AFAD, ASEC) et du garde-fou fédéral FIF fail-closed.

Aucun fichier lié à `API-Football` n'a été modifié, configuré ou testé. Aucun contact n'a été établi avec le projet Production `nbstkcvovldxjqddvrvn`.

---

## 2. État Git et base de référence STAGING

- **Dépôt Git local :** aucun répertoire `.git` présent dans l'espace de travail (`fatal: not a git repository`) ; aucune initialisation Git effectuée.
- **Vérification STAGING en lecture seule (`rolpapzbszmfdhrfqkfy`) :**
  - `21` clubs canoniques dans `admin_club_identities`.
  - `1` alias dynamique `Stars Olympic Football Club d'Abobo` maintenu au statut `proposed` (`sol-fc`).
  - `80` matchs actifs dans `ingest_staging_matches` (`2026-2027`, `is_current=true`), tous avec `season_verified=true`.
  - `27` joueurs actifs dans `ingest_staging_players` (`6` en attente `2026-2027`, `21` rejetés des saisons archivées `2024-2025` / `2025-2026`).
  - `26` lignes de classement actives dans `ingest_staging_standings` (`10namic`: 16, `afad`: 10).
  - Match **J2** (`ASEC Mimosas – Stella Club`) préservé à `0–0`, `finished`, `validated`.
  - Match **J5** (`SOL FC – ES Agboville`) préservé à `1–1`, `finished`, `pending`.

---

## 3. Audit HTML en direct des sources publiques

L'inspection en direct (via `PoliteHttpClient` et `parse_html`) a confirmé les faits suivants sans aucune donnée inventée :

- **`https://10namic.ci/competitions/ligue-1`** : `80` matchs (`J1`–`J10`), `16` équipes au classement, saison `2026-2027` explicite. Présence d'un payload Next.js RSC embarqué contenant les timestamps ISO `kickoff_at` vérifiables (ex. `2026-12-18T15:30:00Z` sur `J10`) que le DOM `<li>` seul ne fournissait pas.
- **`https://afad.ci/` & `https://afad.ci/equipe/`** : page d'accueil et classement vérifiés `2026-2027`, tableaux SportsPress `sp-event-blocks` contenant des rencontres datées en français (ex. `décembre 28, 2026 15:30`). Sur `/equipe/`, `34` cartes `sc_blogger_item` : `6` joueurs `sp_season-2026-2027` (`verified`), `21` fiches antérieures `2025-2026`/`2024-2025` (`conflicting` et maintenues rejetées), `7` fiches staff exclues.
- **`https://www.asec.ci/`** :
  - `/season/ranking` : titre explicite `Ligue 1 : SAISON 2026-2027` (`verified`, `16` lignes Ligue 1).
  - `/season/results` : `10` matchs Ligue 1 (`J1`–`J10`) datés (`26 Sep 2026` à `18 Dec 2026`) mais sans libellé `YYYY-YYYY` explicite -> classés `inferred` via la fenêtre de dates (`season_verified=False`).
  - `/season/team` : `34` fiches joueurs sans aucune métadonnée de saison ni date exploitable -> strictement maintenus à `unknown` (`season_verified=False`).
- **`https://www.fifciv.com/`** : `/robots.txt` retourne `HTTP 500` -> quarantaine stricte fail-closed (`robots_allowed=False`, aucun contournement).

---

## 4. Gouvernance explicite des saisons à 4 états

Implémentée dans `scraper/onze_scraper/contracts.py` et `scraper/onze_scraper/validation.py` tout en préservant les colonnes SQL existantes (`season_verified`, `detected_season`, `quarantine_reason`) et la compatibilité descendante de `season_verification_status` (`verified | unverified | contradictory`) :

- **`SEASON_VERIFICATION_STATES` :** `("verified", "inferred", "unknown", "conflicting")`.
- **`SeasonProvenance` :** trace `normalized_season`, `source`, `evidence`, `confidence`, `collected_at`, `verification_status` sur `ClubRecord`, `PlayerRecord`, `MatchRecord` et `StandingRecord`.
- **`resolve_season_status(record)` :** résout de façon déterministe l'état exact de gouvernance sans jamais transformer `inferred` ou `unknown` en `verified`.
- **`season_window_for_date` & `infer_season_from_kickoff_dates` :** infèrent une fenêtre sportive (juillet `AAAA` – juin `AAAA+1`) uniquement à partir de dates ISO réelles ; `apply_page_season_verification` émet `SeasonInferredUnconfirmed` (`season_verified=False`) et bloque toute auto-promotion.
- **Correction d'agrégation (`validation.py`) :** résolution d'un défaut où le statut par défaut `"unknown"` d'un `CollectionBundle` vierge masquait le statut `"inferred"` de la première page évaluée.

---

## 5. Résilience et couverture des collecteurs publics

- **`scraper/onze_scraper/collectors/tennamic.py` :**
  - Ajout de `_extract_rsc_match_metadata(html)` pour enrichir les matchs DOM `<li>` avec les timestamps ISO `kickoff_at` réellement présents dans les payloads Next.js RSC `Ligue 1` (sans jamais inventer d'horaires absents).
  - Propagation de `season_status` et `season_provenance` sur `MatchRecord`, `StandingRecord` et `ClubRecord`.
- **`scraper/onze_scraper/collectors/afad.py` :**
  - Ajout de `AfadCollector._parse_fr_event_date(...)` gérant les formats français (`décembre 28, 2026 15:30` et `28 décembre 2026`) vers ISO UTC pour `sp-event-blocks`.
  - Classification explicite des cartes `/equipe/` via `_extract_card_seasons`: `verified` pour `sp_season-2026-2027`, `conflicting` + `ValidationStatus.REJECTED` pour les saisons archivées, `unknown` sinon.
- **`scraper/onze_scraper/collectors/asec.py` :**
  - Utilisation de `infer_season_from_kickoff_dates` sur `/season/results` (`inferred`, `season_verified=False`) tout en conservant `/season/ranking` en `verified` et `/season/team` en `unknown` (`SeasonUnverified`).

---

## 6. Normalisation et réconciliation multi-sources

- **`scraper/onze_scraper/reconciliation.py` :**
  - Détection explicite des conflits de saison multi-sources (`field_name="detected_season"`, `severity="blocking"`, `blocks_publication=True`, statut `DIVERGENT`).
  - Détection des collisions d'identité joueur multi-clubs dans une même saison (`PlayerIdentityConflict`) **sans jamais fusionner automatiquement** ni modifier `club_slug`, en conservant les enregistrements non arbitrés en attente humaine.
  - Renforcement de `can_publish_to_production(...)` exigeant `resolve_season_status(record) == "verified"`.
- **`scraper/onze_scraper/anomalies.py` :**
  - Prise en charge de `SeasonInferredUnconfirmed` (`stale_season_data`), `MatchAmbiguousIdentity` (`unreliable_match_status`) et `PlayerIdentityConflict` / scan inter-clubs (`potential_duplicate`, `never_auto_merge=True`).

---

## 7. Supervision et télémétrie du back-office `/administration`

- **Correction d'un défaut préexistant (`src/lib/server/governance/staging-repository.ts`) :** les requêtes REST sur `ingest_staging_matches`, `ingest_staging_players` et `ingest_staging_standings` ne sélectionnaient pas `season_verified, detected_season, quarantine_reason`, et `seasonVerified` des joueurs était déduit de `club_ownership_verified` au lieu de lire la colonne SQL réelle. La sélection SQL et le mapping lisent désormais les champs réels de STAGING (avec repli compatible si absents dans des mocks anciens).
- **Exposition télémétrique (`src/lib/admin-types.ts`, `repository.ts`, `governance-service.ts`, `admin-workspace.tsx`, `anomalies-players-sources-audit.tsx`) :**
  - Enregistrements collectés et normalisés (`collectedRecordsCount`, `normalizedRecordsCount`).
  - Enregistrements sans saison confirmée (`unverifiedSeasonCount` global et par source).
  - Divergences multi-sources ouvertes (`openDiscrepanciesCount`).
  - Anomalies détectées par exécution (`run.anomaliesCount`) et éléments en attente d'arbitrage humain (`pendingArbitrationCount`).
  - Interface sobre sans `border-l-4` ni boîtes de dialogue navigateur (`window.alert/confirm/prompt/open`).

---

## 8. Traçabilité pipeline

- **`scraper/onze_scraper/pipeline.py` & `scraper/onze_scraper/storage/supabase_staging.py` :**
  - `SourceCollectionOutcome` inclut désormais `collected_count`, `normalized_count`, `verified_season_count`, `inferred_season_count`, `unknown_season_count`, `conflicting_season_count` et `season_governance_status`.
  - Exclusion de `SeasonInferredUnconfirmed` de `has_parse_error` pour préserver la distinction entre anomalie de saison et dérive DOM.
  - Persistance de `season_summary` et `anomalies_count` dans `ingest_runs.metadata` et dans le résumé `--dry-run`.

---

## 9. Tests automatisés

- **Nouveaux tests Python (`scraper/tests/test_phase329_season_resilience.py`) :** 6 tests couvrant la gouvernance 4 états, l'enrichissement RSC 10NAMIC sans fabrication, les dates FR AFAD + taxonomie `/equipe/`, la différenciation ASEC (`verified` / `inferred` / `unknown`), les conflits de saison et d'identité joueur multi-clubs sans auto-fusion, la dérive DOM et le blocage robots FIF.
- **Nouveaux tests Node (`scraper/tests/test_phase329_supervision_telemetry.mjs`) :** 2 tests validant les requêtes SQL `season_verified`, le calcul exact de `seasonVerified=false`, les compteurs de supervision et l'UI sans régressions.
- **Résultats complets :**
  - `python3 -m compileall -q scraper/onze_scraper` : OK
  - `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p 'test_*.py'` : **95 / 95 réussis**
  - `node --test scraper/tests/*.mjs` : **40 / 40 réussis**

---

## 10. Compilation, typage, lint, build et sécurité des bundles

- `npx tsc --noEmit` : **0 erreur**
- `npm run build` : **succès** (client + SSR + Nitro)
- `compile_applet` + `lint_applet` : **succès** (`Security boundary lint OK (0 violations).`)
- Analyse des bundles publics `.output/public/assets/` (`eyJhbGciOi|STAGING_SUPABASE_SERVICE_ROLE_KEY|STAGING_PG_DSN|ONZE_INTERNAL_COLLECTOR_TOKEN`) : **0 fuite de secret**.

---

## 11. Vérifications en direct

- **Pipeline `--dry-run` (`2026-2027`) :** `run_status_confirmed=true`, `10namic` (`112` collectés / `112` normalisés / `112` `verified`), `afad` (`47` collectés / `26` normalisés `verified` / `21` rejetés `conflicting`), `season_summary`: `{"collected_count": 159, "normalized_count": 138, "rejected_count": 21, "verified": 138, "inferred": 0, "unknown": 0, "conflicting": 21}`, `discrepancies_detected=4`, `anomalies_detected=3`.
- **`AsecCollector.collect('2026-2027')` en direct :** `16` classements (`verified`), `10` matchs (`inferred`, `SeasonInferredUnconfirmed`), `34` joueurs (`unknown`, `SeasonUnverified`, `season_verified=False`).
- **Serveur HTTP port 3000 :** `/` (`200`), `/administration` (`200`), `/api/players` (`200`), `/api/admin/governance` sans jeton (`401`).

---

## 12. Préservation des invariants STAGING

Contrôle final sur `rolpapzbszmfdhrfqkfy` :
- `21` clubs canoniques inchangés.
- Alias SOL FC maintenu `proposed`.
- `80` matchs actifs inchangés (`J2` = `0–0 finished validated`, `J5` = `1–1 finished pending`).
- `0` écriture ou contact avec la Production (`nbstkcvovldxjqddvrvn`).
- `0` opération API-Football effectuée.

---

## 13. Verdict final

**PHASE 3.29 VALIDÉE — SOURCES PUBLIQUES FIABILISÉES ET GOUVERNANCE DES SAISONS OPÉRATIONNELLE**
