# ONZE CI — Phase 3.16A : Vérification finale des arbitrages éditoriaux J2 et J5

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Périmètre** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027` uniquement
- **Date de vérification** : `2026-12-17`
- **Nature de la phase** : Audit documentaire et technique **strictement en lecture seule** (aucune écriture STAGING, aucune écriture Production, aucune promotion, aucune modification de `sync-ligue1` V6, aucun commit/push Git)
- **Projets Supabase de référence** :
  - STAGING : `rolpapzbszmfdhrfqkfy` (inchangé depuis le run `627d43cd-5514-4caf-8f9a-f61668d942e9` de Phase 3.14B)
  - Production : `nbstkcvovldxjqddvrvn` (strictement intact, zéro accès)

---

## 1. Fichiers, rapports et sources réellement examinés

### 1.1 Rapports d'audit et artefacts locaux inspectés
- `docs/audits/phase-3.13-arbitrage-editorial.md` (dossier initial d'arbitrage et preuves historiques des snapshots `10namic` / `afad` / `asec`)
- `docs/audits/phase-3.14a-plan-corrections.md` *(fichier réel présent dans `docs/audits/` ; le fichier nommé `phase-3.14a-git-checkpoint-audit.md` dans l'énoncé n'existe pas, l'audit Git correspondant étant `docs/audits/phase-3.15a-git-checkpoint-audit.md`)*
- `docs/audits/phase-3.14b-rapport-execution.md` (rapport certifié d'exécution STAGING `627d43cd-5514-4caf-8f9a-f61668d942e9` et vérification `postverify_314b.json`)
- `docs/audits/phase-3.15a-git-checkpoint-audit.md`

### 1.2 Modules du pipeline et registre éditorial inspectés
- `scraper/onze_scraper/editorial_decisions.py` (`APPROVED_DISCREPANCY_LOCKS`, `APPROVED_EDITORIAL_DECISIONS`, `apply_editorial_decisions`, `is_editorial_discrepancy_protected`)
- `scraper/onze_scraper/reconciliation.py` (`reconcile_bundles`, `can_publish_to_production`)
- `scraper/onze_scraper/validation.py` (`cross_check_standings_vs_matches`, `StandingMatchArithmeticDiagnostic`)
- `scraper/onze_scraper/storage/supabase_staging.py` (`SupabasePostgRESTStorage`, `_persist_discrepancy`, `check_promotion_gate_readonly`)
- `scraper/onze_scraper/pipeline.py` (`Ligue1IngestionPipeline`, `build_default_providers`)
- `scraper/onze_scraper/canonical.py` (`CANONICAL_CLUBS`, `CLUB_ALIASES`)
- `scraper/onze_scraper/collectors/afad.py` & `scraper/onze_scraper/collectors/asec.py`

### 1.3 Accès STAGING et vérification live publique en lecture seule
- **Environnement STAGING dans le shell courant** : la vérification de `inspectStagingEnvBridge()` montre que les 4 variables `STAGING_*` ne sont pas injectées dans le shell Bash courant (`ok: false`). Aucune requête SQL/REST distante vers STAGING n'a donc été exécutée dans cette session ; l'état certifié de STAGING s'appuie sur `postverify_314b.json` documenté dans `docs/audits/phase-3.14b-rapport-execution.md` et sur le registre `APPROVED_EDITORIAL_DECISIONS` versionné dans le dépôt.
- **Contrôle live public en lecture seule (`PoliteHttpClient`, respect strict de `robots.txt`)** effectué le `2026-12-17` sur :
  - `https://10namic.ci/competitions/ligue-1` (`robots.txt` 404 → autorisé, HTTP `200`)
  - `https://www.asec.ci/season/ranking`, `https://www.asec.ci/season/results`, `https://www.asec.ci/news` (`robots.txt` HTTP `200` autorisé, HTTP `200`)
  - `https://afad.ci/classement/classement-ligue1/`, `https://afad.ci/club/asec-mimosas/`, `https://afad.ci/club/stella-dadjame/`, `https://afad.ci/club/sol-fc/`, `https://afad.ci/club/es-dagboville/`, `https://afad.ci/match/j2-asec-vs-stella/`, `https://afad.ci/match/j5-sol-vs-agboville/` (`robots.txt` HTTP `200` autorisé, HTTP `200`)
  - `https://fifciv.com/` (`robots.txt` HTTP `500` → **`RobotsHTTP500`**, mis en quarantaine fail-closed, zéro requête sur les pages du site)

---

## 2. Preuves disponibles pour J2 : ASEC Mimosas – Stella Club (`0–0` candidat vs `1–1` `10namic`)

| Preuve | Source / URL exacte | Date / Saison | Nature & Contenu exact | Force de preuve |
| --- | --- | --- | --- | --- |
| **P2.1 — Site officiel d'un club participant (`asec.ci`)** | `https://www.asec.ci/season/results` | `2026-10-04` / `Ligue 1 - Journée 2` (`SAISON 2026-2027`) | `ASEC Mimosas 0 - 0 Stella Club` (`status=finished`, `kickoff=2026-10-04T00:00:00Z`, lieu indiqué : `Stade Alassane Ouattara d'Ebimpé`). Source officielle directe de l'équipe hôte. | **Forte** |
| **P2.2 — Portail structuré tiers (`afad.ci`)** | `https://afad.ci/match/j2-asec-vs-stella/` (également listé sur `/club/asec-mimosas/` et `/club/stella-dadjame/`) | `octobre 4, 2026` (`2026-10-04T15:30:48+00:00`) / `Ligue 1 2026-2027` | `J2 – Asec VS Stella` : **`0 - 0 (Temps plein)`**, `ASEC 0 Nul / Stella d'Adjamé 0 Nul`. *(Note mineure : stade mentionné `Stade Robert-Champroux`, distinct d'`Ebimpé` sur `asec.ci`.)* | **Moyenne** |
| **P2.3 — Contrainte arithmétique des 3 classements (`10namic`, `afad`, `asec`)** | `https://10namic.ci/competitions/ligue-1`, `https://afad.ci/classement/classement-ligue1/`, `https://www.asec.ci/season/ranking` | Après 9 journées (`2026-2027`) | Les 3 classements concordent au chiffre près : **`ASEC Mimosas` : `J=9, V=3, N=4, D=2, BP=7, BC=5, DB=+2, Pts=13`** et **`Stella Club` : `J=9, V=4, N=4, D=1, BP=11, BC=7, DB=+4, Pts=16`**. | **Forte** *(preuve mathématique)* |
| **P2.4 — Diagnostic interne `10namic` (`StandingMatchArithmeticDiagnostic`)** | Calcul vérifié sur les 9 matchs `10namic` (avec J1=`1-0` corrigé en 3.14B) | `2026-2027` (J1–J9) | Avec **`J2 = 1-1`**, la somme des 9 matchs `10namic` vaut **`ASEC: BP=8, BC=6`** (+1 BP / +1 BC en trop) et **`Stella: BP=12, BC=8`** (+1 BP / +1 BC en trop). Remplacer **uniquement** `J2` par **`0-0`** restaure exactement `7-5` et `11-7`. | **Forte** *(réfutation interne de `1-1`)* |
| **P2.5 — Communiqués `asec.ci/news`** | `https://www.asec.ci/news` (vérifié le `2026-12-17`) | Page actualités courante | Aucun article d'après-match J2 ASEC–Stella trouvé sur la page courante `/news`. | **Absente** *(non bloquante au vu de `/season/results`)* |

**Données contradictoires pour J2** :
- `10namic.ci` (`/competitions/ligue-1`) publie `1 - 1` (`Terminé`) pour `J2 ASEC Mimosas - Stella Club`. Cependant, son **propre tableau de classement** (`ASEC 7-5`, `Stella 11-7`) rend le score `1-1` arithmétiquement impossible avec les 8 autres résultats publiés par `10namic.ci`.
- Divergence secondaire non bloquante sur le lieu (`Stade Alassane Ouattara d'Ebimpé` sur `asec.ci` vs `Stade Robert-Champroux` sur `afad.ci`).

---

## 3. Preuves disponibles pour J5 : SOL FC – ES Agboville (`1–2` candidat vs `1–1` `10namic`)

| Preuve | Source / URL exacte | Date / Saison | Nature & Contenu exact | Force de preuve |
| --- | --- | --- | --- | --- |
| **P3.1 — Portail structuré tiers (`afad.ci`)** | `https://afad.ci/match/j5-sol-vs-agboville/` (exposé sur `/club/sol-fc/` et `/club/es-dagboville/`) | `octobre 23, 2026` (`2026-10-23T15:30:57+00:00`) / `Ligue 1 2026-2027` | `J5 – SOL VS Agboville` : **`1 - 2 (Temps plein)`**, `SOL FC 1 Perdu / ES d'Agboville 2 Gagné` *(aucun stade indiqué)*. L'AFAD Plateau n'est pas participante à cette rencontre. | **Moyenne** *(source secondaire unique)* |
| **P3.2 — Arithmétique `ES Agboville` sur 3 classements (`10namic`, `afad`, `asec`)** | `10namic.ci`, `afad.ci/classement/classement-ligue1/`, `asec.ci/season/ranking` | Après 8 matchs joués (`2026-2027`) | Les 3 classements convergent sur **`J=8, V=3, N=3, D=2, BP=8, Pts=12`** (et `BC=7` sur `10namic` + `asec`, arbitré `BC=7` en 3.14B). Avec **`J5 = 1-1`**, les 8 matchs `10namic` ne somment qu'à `V=2, N=4, D=2, BP=7, BC=7, Pts=10` (**écart : `-1V, +1N, -1BP, -2Pts`**). Seul **`J5 = 1-2`** restaure exactement `3-3-2`, `8-7`, `12 pts`. | **Forte** *(preuve mathématique)* |
| **P3.3 — Arithmétique `SOL FC` sur 3 classements (`10namic`, `afad`, `asec`)** | `10namic.ci`, `afad.ci/classement/classement-ligue1/`, `asec.ci/season/ranking` | Après 9 matchs joués (`2026-2027`) | `10namic` et `asec` affichent **`J=9, V=2, N=4, D=3, BP=12, BC=13, Pts=10`** (`afad` affiche `BC=14`, mais mêmes `V=2, N=4, D=3, BP=12, Pts=10`). Avec **`J5 = 1-1`**, les 9 matchs `10namic` somment à `V=2, N=5, D=2, BP=12, BC=12, Pts=11` (**écart : `+1N, -1D, -1BC, +1Pt`**). Seul **`J5 = 1-2`** restaure exactement `2-4-3`, `12-13`, `10 pts`. | **Forte** *(preuve mathématique)* |
| **P3.4 — Sources officielles directes du match (FIF, SOL FC, ES Agboville)** | `fifciv.com` (`RobotsHTTP500`), sites clubs (`solfc.ci` inaccessible / inexistant, ES Agboville sans site actif) | N/A | Aucune feuille de match officielle fédérale ni publication officielle directe de SOL FC ou d'ES Agboville n'a pu être vérifiée. | **Absente** |

**Données contradictoires et particularité technique pour J5** :
- `10namic.ci` publie `1 - 1` (`Terminé`) pour `J5 SOL FC - ES Agboville`, en contradiction arithmétique directe avec **ses propres classements** de `SOL FC` et `ES Agboville` (`StandingMatchArithmeticDiagnostic` émis pour les deux clubs).
- **Observation technique locale sur `AfadCollector`** : sur `https://afad.ci/club/sol-fc/` et `/club/es-dagboville/`, la fiche match J5 nomme SOL FC **`"Stars Olympic Football Club d'Abobo"`** (`stars-olympic-football-club-dabobo`), libellé absent de `CLUB_ALIASES` dans `scraper/onze_scraper/canonical.py` (qui ne contient que `"sol"`, `"sol fc"`, `"sol fc abobo"`). En exécution live sans alias supplémentaire, `AfadCollector` génère la clé `match:2026-2027:j5:stars-olympic-football-club-dabobo-vs-es-agboville` et ne l'apparie pas encore automatiquement avec `match:2026-2027:j5:sol-fc-vs-es-agboville`.

---

## 4. Tableau comparatif des scores et des sources

| Match (`dedupe_key`) | `10namic.ci` (match) | `asec.ci` (résultats officiels) | `afad.ci` (fiche match) | Contrainte des 3 classements (`10namic`, `afad`, `asec`) | FIF (`fifciv.com`) | Score candidat à arbitrer |
| --- | --- | --- | --- | --- | --- | --- |
| **J2** `match:2026-2027:j2:asec-mimosas-vs-stella-club` | `1 - 1` (`Terminé`) | **`0 - 0`** (`04/10/2026`, Ebimpé) | **`0 - 0`** (`04/10/2026`, Champroux) | **Impose `0 - 0`** (`ASEC` `7-5`, `Stella` `11-7` impossibles avec `1-1`) | Indisponible (`RobotsHTTP500`) | **`0 - 0`** |
| **J5** `match:2026-2027:j5:sol-fc-vs-es-agboville` | `1 - 1` (`Terminé`) | Non couvert par `/season/results` | **`1 - 2`** (`23/10/2026`) | **Impose `1 - 2`** (`Agboville +1V/+1GF/+2Pts`, `SOL +1D/+1GA/-1Pt`) | Indisponible (`RobotsHTTP500`) | **`1 - 2`** |

---

## 5. Évaluation rigoureuse de l'indépendance des sources

| Source / Domaine | Rôle dans le match | Type de source | Indépendance réelle |
| --- | --- | --- | --- |
| **`www.asec.ci`** | Club participant (hôte J2) ; tiers pour J5 | **Source primaire officielle** pour J2 (`/season/results`) ; source classement pour J2 & J5 (`/season/ranking`) | **Indépendante** de `afad.ci` et `10namic.ci` (infrastructure, CMS et rédaction propres à l'ASEC Mimosas). |
| **`afad.ci`** | Tiers non participant (pour J2 et J5) | **Source secondaire (portail SportsPress tiers)** | **Indépendante** d'`asec.ci` et de `10namic.ci`. **Attention** : `/club/asec-mimosas/`, `/club/stella-dadjame/`, `/match/j2-asec-vs-stella/`, `/club/sol-fc/`, `/club/es-dagboville/` et `/match/j5-sol-vs-agboville/` proviennent **d'une seule et même base WordPress/SportsPress (`afad.ci`)** et comptent pour **1 seule source tierce** (et non plusieurs sources). |
| **`10namic.ci`** | Hub agrégateur Ligue 1 | **Source secondaire / agrégateur** | **Indépendante** d'`asec.ci` et `afad.ci`. Auto-contradictoire entre sa liste de matchs (`1-1` sur J2 et J5) et sa table de classement (qui corrobore `0-0` et `1-2`). |
| **`fifciv.com`** | Autorité fédérale | **Source primaire officielle fédérale** | **Inaccessible** (`RobotsHTTP500` — fail-closed respecté). |

**Synthèse d'indépendance** :
- **Pour J2 (`0–0`)** : **2 sources directes techniquement indépendantes dont 1 source officielle participante** (`asec.ci` primaire + `afad.ci` secondaire), confirmées par **3 tableaux de classement indépendants** (`10namic.ci`, `afad.ci`, `asec.ci`).
- **Pour J5 (`1–2`)** : **1 seule source directe secondaire non participante** (`afad.ci`), confirmée indirectement par **3 tableaux de classement indépendants** (`10namic.ci`, `afad.ci`, `asec.ci`) dont les totaux `V/N/D/BP/BC/Pts` contraignent de manière unique la paire `(1, 2)` — mais **0 source primaire officielle directe du match**.

---

## 6. Statut actuel de J2 et J5 dans STAGING et vérification des invariants du pipeline

### 6.1 État STAGING certifié (`rolpapzbszmfdhrfqkfy`, post-3.14B)

| Match | UUID `ingest_staging_matches` (`is_current = true`) | `dedupe_key` | Valeurs actives STAGING | `validation_status` | Règle dans `APPROVED_EDITORIAL_DECISIONS` |
| --- | --- | --- | --- | --- | --- |
| **J2** ASEC – Stella | `23e35bd9-4de3-4b55-bfce-31fb1fa6956b` | `match:2026-2027:j2:asec-mimosas-vs-stella-club` | `source='10namic'`, `status='finished'`, `home_score=1`, `away_score=1` | **`pending`** | **Aucune (volontairement exclu)** |
| **J5** SOL – Agboville | `94e77a6b-1a55-4f99-a186-88fb1d8038cb` | `match:2026-2027:j5:sol-fc-vs-es-agboville` | `source='10namic'`, `status='finished'`, `home_score=1`, `away_score=1` | **`pending`** | **Aucune (volontairement exclu)** |

### 6.2 Vérification des invariants du pipeline (Section 4)

| Invariant vérifié | Mécanisme réel dans le code | Résultat du contrôle |
| --- | --- | --- |
| 1. Persistance des décisions 3.14B | `APPROVED_EDITORIAL_DECISIONS` (7 règles dans `editorial_decisions.py`) branché par défaut dans `Ligue1IngestionPipeline` avec pré-conditions strictes (`expected_played`, `expected_points`, `expected_raw_values`). | **Conforme** |
| 2. Non-réouverture des divergences résolues | `APPROVED_DISCREPANCY_LOCKS` (4 verrous) + `is_editorial_discrepancy_protected()` dans `_persist_discrepancy()` (`supabase_staging.py`). | **Conforme** |
| 3. Blocage de promotion des données non confirmées | `reconcile_bundles(..., auto_validate_uncontested=False)` maintient les fiches single-source à `pending` et les écarts à `divergent` (`blocks_publication=True`) ; `can_publish_to_production()` et RPC `can_promote_staging_record` refusent tout statut `!= 'validated'`, `season_verified=False`, `quarantine_reason != None` ou divergence `open`/`blocking`. | **Conforme** |
| 4. Préservation des versions historiques | `ingest_stage_record()` + `_supersede_staging_row()` passent les anciennes lignes à `is_current=false, superseded_at=now()` avec `previous_version_id` ; `ingest_raw_snapshots` n'est jamais modifié. | **Conforme** |
| 5. Aucune modification automatique sur J2 et J5 | J2 et J5 sont explicitement absents de `APPROVED_EDITORIAL_DECISIONS` ; en réconciliation locale avec `afad` / `asec`, J2 bascule en `divergent` (`home_score` / `away_score`), jamais en `validated`. | **Conforme** |
| 6. Règles strictes saison `2026-2027` | Filtrage par carte/compétition/saison dans `AfadCollector`, `AsecCollector` (`Ligue 1 : SAISON 2026-2027`) et `TennamicCollector`. | **Conforme** |

---

## 7. Décision éditoriale proposée et justification par match

### 7.1 Match J2 — ASEC Mimosas – Stella Club (`0–0`)
- **Statut proposé** : **`ready_for_editorial_validation`**
- **Justification** :
  1. Le score **`0–0`** est directement attesté par le **site officiel d'un des deux clubs participants** (`https://www.asec.ci/season/results`, force `Forte`).
  2. Il est corroboré de façon indépendante par un **portail tiers structuré** (`https://afad.ci/match/j2-asec-vs-stella/`, force `Moyenne`).
  3. Il est **mathématiquement requis** par les 3 tableaux de classement indépendants (`10namic.ci`, `afad.ci`, `asec.ci`), qui deviennent 100 % exacts pour l'ASEC Mimosas (`7-5`) et Stella Club (`11-7`) uniquement avec `J2 = 0-0`.
  4. **Les preuves suffisent pour demander l'autorisation humaine d'arbitrage** vers `0–0`, `status='finished'`, `validation_status='validated'`. *(Pour le champ `venue`, ne pas arbitrer aveuglément sans choix humain entre `Stade Alassane Ouattara d'Ebimpé` cité par l'hôte `asec.ci` et `Stade Robert-Champroux` cité par `afad.ci`.)*

### 7.2 Match J5 — SOL FC – ES Agboville (`1–2`)
- **Statut proposé** : **`pending`** *(en attente d'une confirmation primaire directe ou d'une validation humaine explicite acceptant la déduction arithmétique triple source)*
- **Justification rigoureuse** :
  1. L'indice en faveur de **`1–2`** est extrêmement solide sur le plan mathématique et secondaire : la fiche `https://afad.ci/match/j5-sol-vs-agboville/` (`1–2`, `23 octobre 2026`) et les 3 classements indépendants (`10namic`, `afad`, `asec`) convergent de façon unique sur une victoire `1–2` d'ES Agboville à l'extérieur (`Agboville +1V/-1N/+1BP/+2Pts`, `SOL +1D/-1N/+1BC/-1Pt`).
  2. **Toutefois, aucune source primaire officielle directe du match n'est disponible** : ni SOL FC, ni ES Agboville n'a de site officiel publiant ce résultat, `asec.ci` ne couvre pas les matchs tiers, et la FIF (`fifciv.com`) est bloquée (`RobotsHTTP500`). La seule source directe du score `1–2` est donc une source secondaire unique non participante (`afad.ci`).
  3. Par discipline éditoriale stricte — afin de ne pas confondre **cohérence mathématique + source tierce unique** avec une **attestation officielle directe du match** — J5 est maintenu **`pending`** jusqu'à ce qu'un validateur humain vérifie un communiqué officiel (FIF / feuille de match / presse fédérale) **ou** décide explicitement d'autoriser `1–2` en assumant l'absence de source primaire directe.

---

## 8. Preuves manquantes et impact exact

| Match | Preuve(s) manquante(s) | Raison de l'indisponibilité | Impact & pourquoi elle compte |
| --- | --- | --- | --- |
| **J2** (`ASEC – Stella`) | 1. Feuille de match officielle FIF (`fifciv.com`)<br>2. Publication officielle du Stella Club<br>3. Arbitrage du stade (`Ebimpé` vs `Champroux`) | `fifciv.com` retourne `RobotsHTTP500` ; pas de site officiel actif identifié pour Stella Club. | **Impact faible sur le score** (`0-0` déjà couvert par l'hôte officiel `asec.ci` + `afad.ci` + 3 classements). Impact limité au champ accessoire `venue`. |
| **J5** (`SOL – Agboville`) | 1. Feuille de match officielle FIF (`fifciv.com`)<br>2. Confirmation officielle directe par SOL FC ou ES Agboville | `fifciv.com` retourne `RobotsHTTP500` ; ni SOL FC ni ES Agboville ne dispose d'un site officiel actif vérifié. | **Impact décisif sur le niveau de gouvernance** : sans source officielle directe d'un participant ou de la fédération, la validation du score `1-2` repose uniquement sur `afad.ci` (source tierce non participante) + l'unicité arithmétique des classements. Une confirmation humaine ou fédérale reste donc requise pour lever toute réserve formelle. |

---

## 9. Recommandations pour la phase suivante et résultats des contrôles locaux

### 9.1 Recommandations
1. **Soumettre à autorisation humaine explicite (Phase 3.16B)** :
   - **Demande d'arbitrage pour J2 (`ASEC – Stella` → `0–0`)** : dossier complet (`ready_for_editorial_validation`). Préciser si le stade officiel retenu est `Stade Alassane Ouattara d'Ebimpé` (`asec.ci`) ou laissé non renseigné.
   - **Choix éditorial humain pour J5 (`SOL FC – ES Agboville` → `1–2`)** : soit (a) vérifier manuellement un communiqué officiel FIF / presse officielle avant d'autoriser `1–2`, soit (b) décider explicitement de différer tant qu'aucune source officielle directe n'est fournie (maintien en `pending` / `divergent`).
2. **Correction technique recommandée lors d'une phase de code autorisée** :
   - Ajouter `"stars olympic football club dabobo": "sol-fc"` et `"stars olympic football club d abobo": "sol-fc"` dans `CLUB_ALIASES` (`scraper/onze_scraper/canonical.py`) afin qu'`AfadCollector` apparie automatiquement les fiches matchs `/club/sol-fc/` et `/club/es-dagboville/` sur la clé `match:2026-2027:j5:sol-fc-vs-es-agboville`.

### 9.2 Contrôles locaux exécutés (après rédaction du présent audit)

| Contrôle | Commande exécutée | Résultat |
| --- | --- | --- |
| Tests unitaires Python | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -v` | **PASS — `55/55` tests OK** (`6.055s`) |
| Compilation Python | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **PASS — code `0`** |
| Tests pont Node ↔ Python | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs` | **PASS — `5/5` tests OK** (`754.7ms`) |
| Vérification TypeScript | `npm run typecheck` (`tsc --noEmit`) | **PASS — `0` erreur** |
| Build Vite + Nitro + PWA | `npm run build` / `compile_applet` | **PASS — client + SSR + Nitro OK** |
| Linter applet | `lint_applet` | Non applicable si absent dans `package.json` (vérifié ci-dessous) |
