# ONZE CI — Phase 3.14A : Plan technique et éditorial de préparation des corrections

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Compétition & Saison** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027`
- **Date** : `2026-12-16`
- **Base de référence** : `docs/audits/phase-3.13-arbitrage-editorial.md` (Phase 3.13)
- **Environnement STAGING (`rolpapzbszmfdhrfqkfy`)** : **strictement inchangé, lecture seule uniquement**
- **Production (`nbstkcvovldxjqddvrvn`)** : **strictement intacte, aucun accès, `sync-ligue1` V6 inchangé**
- **Statut de la phase** : **préparation exclusivement** — aucune écriture distante, aucune migration SQL, aucune fusion exécutée.

---

## 1. Architecture réelle constatée

### 1.1 Modèle canonique (`scraper/onze_scraper/canonical.py`)

- **Référentiel des clubs (`CANONICAL_CLUBS` & `CLUB_ALIASES`)** :
  - `normalize_club_name(raw_name)` normalise accents/ponctuations (`strip_accents_and_punct`) et consulte `CLUB_ALIASES` pour retourner `(canonical_slug, canonical_name)`.
  - Actuellement (lignes 25, 31, 74–77), **`yamoussoukro-fc` (`Yamoussoukro FC`)** et **`yakro-fc` (`Yakro FC`)** sont volontairement conservés distincts (*« Yakro FC MUST remain distinct from Yamoussoukro FC unless human validation proves equivalence »*).
- **Clés de déduplication déterministes (`dedupe_key`)** :
  - Club : `club:{season}:{canonical_slug}`
  - Joueur : `player:{season}:{club_slug}:{slugify(full_name)}`
  - Match : `match:{season}:j{matchday}:{home_slug}-vs-{away_slug}` (ou `j-unknown` si `matchday` absent)
  - Classement : `standing:{season}:{club_slug}`
  - Divergence : `discrepancy_key = SHA-256("v1|" + encoded(season, entity_type, dedupe_key, field_name, primary_source, primary_value, secondary_source, secondary_value))`, identique bit-à-bit entre Python (`make_discrepancy_dedupe_key`) et PostgreSQL (`public.compute_discrepancy_key`).

### 1.2 Relations, contraintes SQL et versionnement (`20261214000000` & `v2` STAGING)

- **Absence de clés étrangères inter-entités dans `ingest_staging_*`** :
  - Les tables `ingest_staging_clubs`, `ingest_staging_players`, `ingest_staging_matches` et `ingest_staging_standings` ne portent pas de FK SQL vers `ingest_staging_clubs(id)` ; leurs relations reposent sur des **identifiants logiques** (`canonical_slug`, `club_slug`, `home_club_slug`, `away_club_slug`, et `dedupe_key`).
  - Chaque ligne est rattachée à `run_id -> ingest_runs(id)` et `raw_snapshot_id -> ingest_raw_snapshots(id)`, ainsi qu'à sa version antérieure via `previous_version_id`.
- **Contraintes d'unicité et d'intégrité actives en STAGING** :
  - `uq_ingest_staging_{clubs,players,matches,standings}_current` : au plus **1** ligne `is_current = true` par `(source, season, dedupe_key)`.
  - `uq_ingest_staging_standings_validated_rank` : au plus **1** ligne `is_current = true` par `(source, season, rank)` lorsque `validation_status IN ('validated', 'promoted')`.
  - `chk_standing_validated_math` : interdit `validation_status IN ('validated', 'promoted')` si `season_verified = false`, `quarantine_reason IS NOT NULL`, `played != won + drawn + lost`, `points != 3*won + drawn + points_adjustment`, ou `goal_diff != goals_for - goals_against`.
  - `chk_match_validated_consistency` : interdit `validation_status IN ('validated', 'promoted')` si `status IN ('unknown', 'live', 'suspended')`, si `finished` sans score, ou si `season_verified = false`.
  - `uq_ingest_discrepancies_open_key` : unicité d'une divergence `resolution_status = 'open'` par `discrepancy_key`.
  - `chk_discrepancy_resolution_traceable` : toute ligne non `'open'` exige `resolved_at IS NOT NULL` et `resolved_by` non vide.
  - `chk_discrepancy_blocking_not_ignored` : interdit `resolution_status = 'ignored'` si `severity = 'blocking'`.
- **Versionnement & gouvernance (`supabase_staging.py` + `ingest_stage_record`)** :
  - `_resolve_effective_payload_hash()` combine `payload_hash` métier et l'état de gouvernance (`validation_status`, `season_verified`, `detected_season`, `quarantine_reason`).
  - Si `payload_hash` effectif diffère de la ligne `is_current = true` existante pour `(source, season, dedupe_key)`, `ingest_stage_record()` passe l'ancienne ligne à `is_current = false, superseded_at = now()` et insère la nouvelle avec `previous_version_id = old_id`.
  - À la fin d'un balayage complet propre (`bundle_clean_for_retirement`), `_supersede_staging_row()` passe à `is_current = false` toute clé active qui n'est plus émise par la source (sans jamais la supprimer).

### 1.3 Conséquences précises d'une normalisation `yakro-fc` → `yamoussoukro-fc`

| Table STAGING | Lignes `is_current=true` impactées | Impact sur clés & contraintes | Risques détectés |
| --- | --- | --- | --- |
| `ingest_staging_clubs` | `1` ligne (`10namic` : `club:2026-2027:yakro-fc`, `id=937da310-...`) | Sa clé devient `club:2026-2027:yamoussoukro-fc` (`source='10namic'`). Aucune collision avec `afad` (`source='afad'`, `8bb4f237-...`) grâce à la dimension `source` dans l'index unique. | L'ancienne ligne `club:2026-2027:yakro-fc` devient orpheline (`is_current=false` requis) ; la nouvelle ligne aura `previous_version_id = NULL` car `dedupe_key` change. |
| `ingest_staging_standings` | `1` ligne (`10namic` : `standing:2026-2027:yakro-fc`, `id=ccf2b7eb-...`) | Devient `standing:2026-2027:yamoussoukro-fc` (`10namic`) et se réconcilie automatiquement avec `afad` (`d052c046-...`, rang 8 identique). | **Risque de double rang 8** si `standing:2026-2027:yakro-fc` n'est pas passée à `is_current=false` avant ou dans la même opération que l'insertion de `standing:2026-2027:yamoussoukro-fc`. |
| `ingest_staging_matches` | `10` lignes (`10namic` : J1 à J10 où `yakro-fc` est domicile ou extérieur) | Toutes les 10 clés `match:2026-2027:j*:*-yakro-fc*` deviennent `match:2026-2027:j*:*-yamoussoukro-fc*` ; `home_club_slug`/`away_club_slug` changent également. | **Couplage direct avec Plan B (J1 Yakro–ASEC)** : si J1 est arbitré sous `yakro-fc` avant le renommage, l'arbitrage pointerait sur l'ancienne clé orpheline. L'ancien historique (`cf86c291-...`) doit rester conservé (`is_current=false`). |
| `ingest_staging_players` | `0` ligne | Aucun joueur `yakro-fc` ou `yamoussoukro-fc` en STAGING. | Néant. |
| `ingest_discrepancies` | `0` ligne | Aucune divergence ouverte ne porte sur `yakro-fc` ou `yamoussoukro-fc`. | Néant. |
| Tables Production / `src/` | `0` référence | Aucune occurrence de `yakro-fc` ou `yamoussoukro-fc` dans `src/`. | Néant. |

---

## 2. Audit du mécanisme d'arbitrage et méthode traçable proposée (sans nouveau schéma SQL)

### 2.1 Limites constatées du mécanisme actuel face aux ré-ingestions

L'inspection de `reconciliation.py`, `supabase_staging.py` et `can_promote_staging_record()` révèle **trois verrouillages importants** si l'on se contente de patcher manuellement les lignes en base :

1. **Réouverture automatique par `_persist_discrepancy()`** : tant que `10namic.ci` publie `ISCA BP=12, rank=2` et qu'`afad.ci` publie `ES Agboville BC=8`, toute nouvelle exécution du pipeline recalcule la même `discrepancy_key`. Voyant l'ancienne ligne `ingest_discrepancies` passée à `resolved`/`accepted_secondary`, `_persist_discrepancy()` (lignes 473–486) crée automatiquement une **nouvelle divergence `'open'`** (`reopened_from_id`) !
2. **Blocage multi-sources de `can_promote_staging_record()`** : la fonction SQL `can_promote_staging_record('standing', dedupe_key, season, 'validated')` exige à la fois une ligne `is_current=true` à `'validated'` **ET** `not exists (... where validation_status in ('divergent', 'rejected'))` sur l'ensemble des sources pour ce `dedupe_key`. Ainsi, si l'on passe `afad` à `'validated'` tout en laissant `10namic` à `'divergent'` en `is_current=true`, **la promotion reste bloquée**.
3. **Écrasement silencieux au run suivant via `_resolve_effective_payload_hash()`** : si l'on modifie manuellement J1 `Yakro–ASEC` en STAGING (`status='finished', validation_status='validated'`) sans que le pipeline connaisse la décision éditoriale, la prochaine collecte de `10namic.ci` verra `"$undefined"` → `existing_gov != new_gov` → versionnement destructif de la décision manuelle vers un nouveau rejet `unknown / rejected`.

### 2.2 Méthode d'arbitrage traçable sans modification du schéma SQL

Sans ajouter de table SQL en 3.14A/3.14B, la traçabilité complète (valeur initiale, valeur retenue, preuves, auteur, date, motif) s'appuie sur **deux piliers complémentaires** utilisant les structures existantes :

1. **Journal des décisions éditoriales versionné dans le dépôt + appliqué par le pipeline (`scraper/onze_scraper/editorial_decisions.py` ou fichier JSON audité, à implémenter uniquement en 3.14B après validation humaine)** :
   - Avant `reconcile_bundles()`, le pipeline applique uniquement les décisions **explicitement approuvées** pour `(season, dedupe_key, target_source)` :
     - conservation explicite des valeurs brutes dans le `RawSnapshot` immuable (`ingest_raw_snapshots` n'est **jamais** altéré) et dans les versions historiques `is_current = false` de `ingest_staging_*` ;
     - production d'une nouvelle version `is_current = true` portant la valeur arbitrée, `validation_status = 'validated'` (ou `'pending'` si un seul contrôle), et un `ErrorLogRecord` / `metadata` d'audit (`stage='reconcile'`, `error_type='EditorialArbitrationApplied'`) contenant `previous_value`, `retained_value`, `evidence_urls`, `snapshot_hashes`, `approved_by`, `approved_at`, `reason` ;
     - réconciliation croisée après arbitrage : les deux sources concordant désormais sur la valeur retenue, **aucune nouvelle divergence n'est réouverte** et `can_promote_staging_record()` n'est plus bloqué par une ligne `divergent`.
2. **Clôture traçable dans `ingest_discrepancies` (colonnes existantes)** :
   - `resolution_status` : `'accepted_secondary'` (pour `ISCA BP=10`, `ISCA rank=3`, `Stade d'Abidjan rank=2`) ou `'accepted_primary'` (pour `ES Agboville BC=7`) ou `'resolved'`.
   - `resolved_at` : horodatage UTC ISO de la décision.
   - `resolved_by` : identifiant de l'arbitre humain validateur (ex. nom/email opérateur).
   - `resolution_notes` : note structurée JSON contenant `{ "initial_primary": ..., "initial_secondary": ..., "retained_value": ..., "evidence": [...], "dossier": "docs/audits/phase-3.13-arbitrage-editorial.md", "reason": ... }`.

> **Conservation garantie** : les valeurs initiales brutes restent préservées à trois niveaux : (a) dans les 6 `ingest_raw_snapshots` existants, (b) dans les anciennes lignes `ingest_staging_*` passées à `is_current = false` (`previous_version_id` conservé), et (c) dans `ingest_discrepancies` (`primary_value`, `secondary_value`, `resolution_notes`).

---

## 3. Plans de corrections détaillés (A, B, C, D)

### Plan A — Quatre divergences de classement (**PREUVES SUFFISANTES — soumis à validation humaine finale**)

| Anomalie | UUID `ingest_discrepancies` | `dedupe_key` | Valeur initiale fautive | Valeur retenue proposée | Résolution proposée |
| --- | --- | --- | --- | --- | --- |
| A1 — ISCA `goals_for` | `44c833f7-5905-4887-835a-20e18853a945` | `standing:2026-2027:isca` | `10namic`: `12` (`DB=+3`) | **`10`** (`DB=+1`) | `accepted_secondary` (`afad`) |
| A2 — ISCA `rank` | `17362feb-eaab-40f0-8510-d8b3b85b0bed` | `standing:2026-2027:isca` | `10namic`: `2` | **`3`** | `accepted_secondary` (`afad`) |
| A3 — Stade d'Abidjan `rank` | `e86376a4-e404-4a9c-b4e3-fc60ae5eb380` | `standing:2026-2027:stade-abidjan` | `10namic`: `3` | **`2`** | `accepted_secondary` (`afad`) |
| A4 — ES Agboville `goals_against` | `4deceebc-cec4-4b2e-96d3-67c66fabec57` | `standing:2026-2027:es-agboville` | `afad`: `8` (`DB=0`) | **`7`** (`DB=+1`) | `accepted_primary` (`10namic`) |

- **Tables concernées** : `ingest_discrepancies`, `ingest_staging_standings` (et `ingest_runs` / `ingest_error_logs` pour traçabilité du run d'application).
- **Colonnes concernées** :
  - `ingest_discrepancies` : `resolution_status`, `resolved_at`, `resolved_by`, `resolution_notes`.
  - `ingest_staging_standings` : nouvelles versions `is_current=true` pour `isca` (`10namic`, `goals_for=10, goal_diff=1, rank=3`), `stade-abidjan` (`10namic`, `rank=2`), `es-agboville` (`afad`, `goals_against=7, goal_diff=1`), et passage à `validation_status='validated'` (ou `'pending'` si vérification humaine supplémentaire demandée) des lignes concordantes `10namic` + `afad`.
- **Versions créées** : `3` nouvelles versions dans `ingest_staging_standings` (`previous_version_id` pointant vers `f0fe3792-...`, `1acac7c0-...`, `f75286e1-...` passées à `is_current=false, superseded_at=now()`), plus éventuelle mise à jour de gouvernance des lignes miroirs (`b0b331fc-...`, `9a96ade5-...`, `787fcd0d-...`).
- **Relations à préserver** : aucune modification de `run_id` / `raw_snapshot_id` sur les anciennes versions ; `uq_ingest_staging_standings_validated_rank` respecté (rangs 2 et 3 uniques par source).
- **Contrôles avant/après** :
  - *Avant* : vérifier présence des 4 UUID, `resolution_status = 'open'`, `blocks_publication = true`, `26` lignes `is_current = true`.
  - *Après* : `0` divergence `open` pour ces 4 UUID, unicité des rangs 1–16 (`10namic`) et 1–10 (`afad`), équations `played = won + drawn + lost`, `points = 3*won + drawn`, `goal_diff = goals_for - goals_against` toutes exactes à 100 %.
- **Conditions d'arrêt / annulation** : si une nouvelle collecte live entre 3.14A et 3.14B montre que la journée 10 a déjà été jouée et que les classements ont évolué (`played > 9` ou `points` modifiés), **stopper immédiatement** l'application des valeurs J9 et ré-auditer sur les nouveaux snapshots.

---

### Plan B — Requalification du match J1 `Yakro FC – ASEC Mimosas` (**PREUVES SUFFISANTES — soumis à validation humaine finale**)

- **Cible actuelle** : `ingest_staging_matches` ligne `cf86c291-866a-48d1-95da-f1de1ed3f124` (`dedupe_key = match:2026-2027:j1:yakro-fc-vs-asec-mimosas`, `status = 'unknown'`, `validation_status = 'rejected'`, `home_score = 1`, `away_score = 0`).
- **Correction proposée** :
  - `status` : `'unknown'` → **`'finished'`**
  - `home_score` / `away_score` : **`1` - `0`** (inchangé)
  - `kickoff_at` / `venue` : `'2026-09-26T15:30:00Z'`, `'Stade Charles Konan Banny'` (confirmés par `asec.ci/season/results` et `news/...` du 23 et 25/09/2026)
  - `validation_status` : `'rejected'` → **`'validated'`**, `quarantine_reason = NULL`, `season_verified = true`.
- **Tables & colonnes concernées** : `ingest_staging_matches` (`status`, `validation_status`, `quarantine_reason`, `kickoff_at`, `venue`, `season_verified`, `payload_hash`, `previous_version_id`, `is_current`, `superseded_at`) + `ingest_error_logs` (trace de l'arbitrage).
- **Couplage impératif avec Plan C** :
  - Si **Plan C est autorisé en même temps** (cas recommandé) : appliquer Plan C **avant** (ou conjointement) de sorte que la version active requalifiée porte directement `dedupe_key = match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas` et `home_club_slug = 'yamoussoukro-fc'`, tout en conservant `cf86c291-...` (`yakro-fc`) avec `is_current = false` dans l'historique.
  - Si Plan C était différé : requalifier sous `match:2026-2027:j1:yakro-fc-vs-asec-mimosas` (`previous_version_id = cf86c291-...`).
- **Contrôles avant/après** :
  - *Avant* : `cf86c291-...` est `is_current=true`, `status='unknown'`, `validation_status='rejected'`.
  - *Après* : `1` seule ligne `is_current=true` pour J1 Yamoussoukro/Yakro–ASEC, `status='finished'`, `home_score=1`, `away_score=0`, `quarantine_reason IS NULL`, `cf86c291-...` conservée (`is_current=false`).
- **Conditions d'arrêt** : refus explicite d'appliquer si la décision d'arbitrage humaine n'est pas fournie, ou si le score source sur `10namic.ci` a changé par rapport à `1 - 0`.

---

### Plan C — Normalisation de l'alias `yakro-fc` → `yamoussoukro-fc` (**PREUVES SUFFISANTES — soumis à validation humaine finale**)

- **Modification locale préparée (uniquement en 3.14B après feu vert)** :
  - `scraper/onze_scraper/canonical.py` :
    - `CLUB_ALIASES["yakro fc"] = "yamoussoukro-fc"` et `"yakro": "yamoussoukro-fc"`
    - Retrait de l'entrée séparée `"yakro-fc"` de `CANONICAL_CLUBS` (ou maintien en référence d'alias documentée), nom canonique unique **`"Yamoussoukro FC"`**.
  - Mise à jour des tests unitaires existants qui testaient explicitement la séparation provisoire (`test_phase39_hardening.py::test_club_normalization_aliases_numeric_names_and_distinct_yakro` et `test_tennamic_ligue1_dom_indicators`).
- **Tables & lignes impactées en STAGING** :
  - `ingest_staging_clubs` : `937da310-...` (`club:2026-2027:yakro-fc`) → `is_current=false, superseded_at=now()` ; création de `club:2026-2027:yamoussoukro-fc` (`source='10namic'`, `is_current=true`).
  - `ingest_staging_standings` : `ccf2b7eb-...` (`standing:2026-2027:yakro-fc`) → `is_current=false, superseded_at=now()` ; création de `standing:2026-2027:yamoussoukro-fc` (`source='10namic'`, `is_current=true`, désormais appariée avec `afad` `d052c046-...` !).
  - `ingest_staging_matches` : les `10` lignes actives `10namic` impliquant `yakro-fc` (J1 à J10) → `is_current=false, superseded_at=now()` ; création des `10` lignes équivalentes sous `yamoussoukro-fc` (`is_current=true`).
- **Préservation de la traçabilité** :
  - Comme `dedupe_key` change, `ingest_stage_record()` ne remplit pas `previous_version_id` automatiquement entre l'ancienne clé `yakro-fc` et la nouvelle `yamoussoukro-fc` : le journal de run `ingest_runs.metadata` (et/ou un champ `alias_migrated_from` dans les notes d'audit du run) enregistrera la correspondance exacte des 12 anciens UUID (`is_current=false`) vers les 12 nouveaux UUID (`is_current=true`).
- **Contrôles avant/après** :
  - *Avant* : `26` clubs actifs (`16` `10namic` + `10` `afad`), dont `yakro-fc` (`10namic`) et `yamoussoukro-fc` (`afad`) ; `80` matchs actifs.
  - *Après* : `26` lignes `ingest_staging_clubs` (`16` `10namic` + `10` `afad`) mais **`16` `canonical_slug` distincts** au lieu de `17` ; `0` ligne `is_current=true` portant `yakro-fc` ; toujours `80` matchs actifs et `26` classements actifs ; `0` doublon de rang 8.
- **Conditions d'arrêt** : si un club distinct nommé « Yakro FC » et « Yamoussoukro FC » apparaissait simultanément dans une même source (`len(clubs_10namic) > 16`), arrêt immédiat.

---

### Plan D — Deux divergences de scores additionnelles J2 et J5 (**NON ENCORE AUTORISÉES**)

| Match | `dedupe_key` | Valeur `10namic` actuelle (STAGING) | Valeur observée sur sources tierces (`afad.ci` / `asec.ci`) | Statut d'autorisation |
| --- | --- | --- | --- | --- |
| **J2** ASEC Mimosas – Stella Club | `match:2026-2027:j2:asec-mimosas-vs-stella-club` | `1 - 1` (`finished/pending`) | **`0 - 0`** (`asec.ci/season/results`, `afad.ci/club/asec-mimosas/`, `afad.ci/club/stella-dadjame/`) | **NON AUTORISÉ — en attente de feu vert humain** |
| **J5** SOL FC – ES Agboville | `match:2026-2027:j5:sol-fc-vs-es-agboville` | `1 - 1` (`finished/pending`) | **`1 - 2`** (`afad.ci/club/es-dagboville/`, `afad.ci/club/sol-fc/`) | **NON AUTORISÉ — en attente de feu vert humain** |

- **Ce qui est préparé dès 3.14A sans modifier STAGING** :
  - Tests locaux de non-régression modélisant la détection automatique des 2 divergences croisées (`home_score`/`away_score`) dès que `afad.ci/club/...` ou `www.asec.ci` seront branchés comme sources complémentaires.
  - Documentation de l'impact si ces 2 corrections sont autorisées ultérieurement :
    - Table concernée : `ingest_staging_matches` (`home_score`, `away_score`, `validation_status`, `payload_hash`, `previous_version_id`).
    - Impact : crée `2` nouvelles versions `is_current=true` (`10namic` ou multi-sources concordantes) et clôt les 4 `StandingMatchArithmeticDiagnostic` d'`ingest_error_logs` pour `stella-club`, `es-agboville` et `sol-fc`.
- **Règle stricte** : en Phase 3.14B, **ne pas modifier** J2 ni J5 sans une autorisation humaine explicite distincte (ou, si le collecteur multi-sources est activé, laisser ces 2 matchs passer en `divergent` + `ingest_discrepancies` ouverts en attente d'arbitrage).

---

## 4. Préparation des collecteurs (`afad.ci` étendu & `www.asec.ci`) et tests de non-régression

### 4.1 Extension du collecteur AFAD (`scraper/onze_scraper/collectors/afad.py`)

1. **Classement complet 16 clubs (`https://afad.ci/classement/classement-ligue1/`)** :
   - **Accès & `robots.txt`** : HTTP `200`, autorisé par `afad.ci/robots.txt`.
   - **Sélecteur HTML vérifié** : `<table class="sp-league-table ...">` avec en-têtes `['Pos', 'Club', 'MJ', 'G', 'N', 'D', 'BP', 'BC', 'DIFF.', 'Pts']` — **structure identique** à celle déjà parsée par `AfadCollector.parse_standings_html()`.
   - **Gain** : couvre les rangs 11 à 16 (`San Pédro`, `Zoman`, `SOL FC`, `Korhogo`, `US Tchologo`, `OFC Adiaké`), permettant la réconciliation complète sur 16 clubs au lieu de 10.
   - **Risque identifié** : le widget SportsPress d'`afad.ci/classement/classement-ligue1/` présente des écarts sur `ES Agboville (BC=8)` et `SOL FC (BC=14)` par rapport à ses propres fiches matchs. Le collecteur ne doit jamais écraser `10namic` automatiquement : il doit émettre la divergence vers `reconcile_bundles()`.
2. **Pages individuelles des clubs (`https://afad.ci/club/<slug>/`) — matchs uniquement** :
   - **Sélecteur HTML vérifié** : `<table class="sp-event-blocks ...">` avec lignes `<tr class="sp-row sp-post ...">` contenant date, score (`1 - 2`), compétition + saison (`Ligue 1 2026-2027`), et titre (`J5 - SOL VS Agboville`).
   - **Garde-fous obligatoires contre les risques DOM et de sécurité** :
     - **Conservation absolue de `is_allowed_afad_squad_url()`** : ne JAMAIS invoquer `parse_squad_html()` sur `/club/<autre-club>/` (uniquement un nouveau `parse_club_matches_html()` dédié aux rencontres).
     - **Filtrage strict compétition + saison par ligne** : la table mélange `Ligue 1 2026-2027`, `Ligue 1 2025-2026` et `Coupe de la Confédération 2025-2026` ; toute ligne ne mentionnant pas exactement `Ligue 1 {season}` doit être ignorée.
     - **Gestion des libellés irréguliers** : tolérer les variantes observées en réel (`J-1 SOA VS Stella Club`, `J22 - SOA // ISCA`, faute de frappe `ES Agbolllive` → à ajouter à `CLUB_ALIASES` ou rejeter proprement si non résolu, et titre sans numéro de journée comme `FC San-Pedro vs AFAD` → ne pas deviner la journée sans indice fiable).
     - **Déduplication inter-pages** : un match `A vs B` apparaît sur `/club/a/` ET `/club/b/` ; `deduplicate_bundle()` les fusionne de façon déterministe par `dedupe_key`.

### 4.2 Ajout de `https://www.asec.ci` comme source complémentaire (`ClubSitesCollector` / `AsecCollector`)

- **`robots.txt` & accès** : `https://www.asec.ci/robots.txt` retourne HTTP `200` avec `User-agent: *` et `Disallow:` vide (crawl public explicitement autorisé, délai poli >= 1.5s à respecter).
- **Pages et sélecteurs vérifiés** :
  - **Classement (`/season/ranking`)** : `<table class="table table-striped border-0">` (`['Pos', 'Club', 'J', 'G', 'N', 'P', 'BP', 'BC', 'DIFF.', 'PTS']`), 16 clubs `SAISON 2026-2027`.
  - **Calendrier & résultats (`/season/results`)** : cartes `<div class="card ...">` / `<li>` exposant compétition/journée (`Ligue 1 - Journée 1`), date (`samedi 26 Sep 2026`), équipes/score (`Yamoussoukro FC 1 0 ASEC Mimosas`) et stade (`Stade Charles Konan Banny`).
  - **Effectif pro (`/season/team`)** : uniquement pour `club_slug = 'asec-mimosas'` avec `club_ownership_verified = True` et vérification de saison explicite.
- **Risques & protections obligatoires** :
  - `/season/results` mélange la **Ligue 1** et la **Ligue des champions CAF** (`Mas de Fès vs ASEC Mimosas`) : filtrer strictement sur l'en-tête `Ligue 1 - Journée N`.
  - Le bandeau de tête répète le dernier match (`Journée 9` apparaît 2 fois) : déduplication stricte par `(matchday, home_slug, away_slug)`.
  - `fifciv.com` reste strictement exclu (`RobotsHTTP500`) et `stadedabidjan.ci` reste exclu pour `2026-2027` tant que sa page statique affiche `2024-25`.

### 4.3 Tests de non-régression préparés (`scraper/tests/test_phase314a_editorial_non_regression.py`)

Un nouveau module de tests unitaires locaux (zéro réseau, zéro écriture Supabase) a été ajouté et validé :
1. `test_four_audited_standing_discrepancies_reproduce_deterministically_and_block_publish` : vérifie la reproduction exacte des 4 anomalies (`ISCA rank`, `ISCA goals_for`, `Stade d'Abidjan rank`, `ES Agboville goals_against`), leurs sévérités (`warning`/`blocking`) et le blocage de publication.
2. `test_j1_yakro_asec_10namic_unknown_remains_rejected_and_isolated` : garantit que le HTML `10namic` sans mention `Terminé` garde J1 `Yakro FC – ASEC Mimosas` en `status='unknown'`, `validation_status='rejected'` et non publiable tant qu'un arbitrage humain n'a pas été validé.
3. `test_j2_asec_stella_and_j5_sol_agboville_cross_source_discrepancies_are_detected` : vérifie que le branchement d'une 2e source (`afad` ou `asec.ci`) sur J2 (`0-0` vs `1-1`) et J5 (`1-2` vs `1-1`) déclenche bien 3 `DiscrepancyRecord` bloquants (`home_score`, `away_score`) et passe les matchs concernés en `DIVERGENT`.
4. `test_yakro_vs_yamoussoukro_remains_distinct_until_approved_in_phase_314b` : garantit qu'en phase 3.14A aucune fusion silencieuse n'a été activée dans `canonical.py`.
5. `test_afad_club_pages_stay_blocked_from_squad_import_even_when_collecting_matches` : vérifie que le garde-fou `NonAfadClubUrlRejected` continue de bloquer tout import d'effectif depuis `/club/<autre-club>/`.

---

## 5. Décisions nécessitant une autorisation humaine avant Phase 3.14B

| Décision | Référence | Action proposée en Phase 3.14B | Statut actuel |
| --- | --- | --- | --- |
| **Décision 1** | Plans A1–A4 (`44c833f7`, `17362feb`, `e86376a4`, `4deceebc`) | Arbitrer `ISCA BP=10, rank=3`, `Stade d'Abidjan rank=2`, `ES Agboville BC=7`, clôturer les 4 `ingest_discrepancies` et versionner les lignes STAGING correspondantes | **En attente de validation humaine** |
| **Décision 2** | Plan B (`cf86c291-...` J1 `Yakro/Yamoussoukro – ASEC`) | Requalifier J1 en `status='finished'`, `1-0`, `validation_status='validated'`, date `26/09/2026`, Stade Charles Konan Banny | **En attente de validation humaine** |
| **Décision 3** | Plan C (`yakro-fc` → `yamoussoukro-fc`) | Ajouter l'alias dans `canonical.py`, superséder les 12 lignes `yakro-fc` (`1` club, `1` standing, `10` matchs) et activer les versions sous `yamoussoukro-fc` (`Yamoussoukro FC`) | **En attente de validation humaine** |
| **Décision 4** | Plan D (J2 `ASEC–Stella 0-0` et J5 `SOL–Agboville 1-2`) | Choisir entre : (i) autoriser aussi l'arbitrage explicite de J2 et J5, **ou** (ii) les laisser non modifiés / les exposer en `divergent` après extension des collecteurs | **NON AUTORISÉ — arbitrage requis** |
| **Décision 5** | Extension des collecteurs (Section 4) | Autoriser l'extension d'`AfadCollector` (`/classement/classement-ligue1/` + `/club/<slug>/` matchs uniquement) et l'ajout de `www.asec.ci` en Phase 3.14B | **En attente de validation humaine** |

---

## 6. Séquence recommandée pour la Phase 3.14B (STAGING uniquement)

1. **Prévol & snapshot de sécurité (lecture seule)** : vérifier l'état de STAGING (`rolpapzbszmfdhrfqkfy`), vérifier que J10 n'a pas invalidé les chiffres J9, confirmer l'isolation stricte vis-à-vis de Production (`nbstkcvovldxjqddvrvn`).
2. **Enregistrement de l'approbation humaine** : figer les décisions approuvées (Plans A, B, C, et statut de D) dans un registre d'arbitrage audité horodaté (`approved_by`, `approved_at`, `reason`, `evidence`).
3. **Mises à jour de code & tests locaux** :
   - Appliquer Plan C (`canonical.py` : `yakro-fc` → `yamoussoukro-fc`, alias `ES Agbolllive` si collecteurs étendus).
   - Implémenter les extensions autorisées (`afad.ci/classement/classement-ligue1/`, `/club/<slug>/` matchs uniquement, `www.asec.ci`) et le mécanisme traçable d'application des décisions éditoriales autorisées.
   - Exécuter l'ensemble des tests Python (`unittest`), Node bridge, `tsc --noEmit` et `npm run build`, ainsi qu'un `--dry-run` local de bout en bout.
4. **Exécution contrôlée sur STAGING uniquement via `runStagingPipelineFromServer()`** :
   - Appliquer Plan C → puis Plan B → puis Plan A (et Plan D uniquement si autorisé explicitement), en veillant à ce qu'aucune ligne `is_current=true` ne reste orpheline sous `yakro-fc` et que les 4 UUID `ingest_discrepancies` soient clôturés avec `resolved_by`, `resolved_at`, `resolution_notes` complets.
5. **Vérifications post-exécution en lecture seule** :
   - Confirmer `0` divergence bloquante ouverte sur les 4 anomalies arbitrées (et vérifier le statut des éventuelles nouvelles divergences détectées si J2/J5 restent non arbitrés).
   - Confirmer `16` clubs canoniques distincts (`0` `yakro-fc` actif), `80` matchs actifs cohérents, `0` doublon de rang, historique `is_current=false` intégralement préservé, Production (`nbstkcvovldxjqddvrvn`) strictement intacte.
6. **Aucune promotion Production** sans une phase dédiée explicite et validation de `can_promote_staging_record() = true` sur chaque entité cible.
