# ONZE CI — Phase 3.13 : Dossier d'arbitrage éditorial et technique

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Compétition & Saison** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027`
- **Date de l'audit** : `2026-12-16`
- **Environnement audité** : Supabase STAGING (`rolpapzbszmfdhrfqkfy`) — **lecture seule stricte (`BEGIN TRANSACTION READ ONLY`)**
- **Production (`nbstkcvovldxjqddvrvn`)** : **intacte, aucun accès**
- **Règle de gouvernance** : aucune écriture distante, aucune modification de statut (`open` / `rejected` / `divergent`), aucune fusion automatique de clubs, aucun contournement de `robots.txt`.

---

## 1. Synthèse exécutive et inventaire STAGING vérifié

### 1.1 Inventaire des runs et comptages certifiés en STAGING

| Élément | Valeur observée en STAGING | Notes |
| --- | --- | --- |
| Run 1 | `d577133b-d0f6-4523-b55e-a7b90cd2800f` | `2026-12-16T16:43:34.228Z` → `16:44:54.681Z`, `completed_with_warnings`, `238` staged records, `4` discrepancies, `11` errors |
| Run 2 | `de1e98d1-e0e7-402e-ab99-f940bd3853f0` | `2026-12-16T17:04:26.238Z` → `17:05:54.180Z`, `completed_with_warnings`, `35` staged records, `0` nouvelles discrepancies, `5` errors |
| `ingest_raw_snapshots` | `6` | 3 snapshots par run (`10namic`, `afad` `/`, `afad` `/equipe/`) |
| `ingest_staging_clubs` | `26` (`26` `is_current=true`) | 10 clubs présents dans les 2 sources, 6 uniquement dans `10namic` (dont `yakro-fc` vs `yamoussoukro-fc` non fusionnés) |
| `ingest_staging_standings` | `26` (`26` `is_current=true`) | 16 lignes `10namic` (rangs 1–16) + 10 lignes `afad` (rangs 1–10 de la page d'accueil) |
| `ingest_staging_matches` | `160` (`80` `is_current=true`) | 69 `finished/pending`, 8 `scheduled/pending` (J10), 2 `postponed/pending` (J9), 1 `unknown/rejected` (J1 Yakro–ASEC) |
| `ingest_staging_players` | `61` (`27` `is_current=true`, `6` `season_verified=true`) | 6 joueurs AFAD 2026-2027 vérifiés (`season_verified=true`, `validation_status=pending`), 21 cartes saisons antérieures en quarantaine (`rejected`) |
| `ingest_discrepancies` | `4` (`4` `open`, `blocks_publication=true`) | Conservées avec leurs UUID d'origine entre Run 1 et Run 2 |
| `ingest_error_logs` | `16` (`11` Run 1 + `5` Run 2) | Dont 4 diagnostics arithmétiques internes `StandingMatchArithmeticDiagnostic` en Run 2 (`stella-club`, `isca`, `es-agboville`, `sol-fc`) |

### 1.2 Snapshots HTML bruts archivés en STAGING

| Snapshot ID | Run ID | Source / URL | Collecté le (UTC) | SHA-256 (`content_hash`) | Taille |
| --- | --- | --- | --- | --- | --- |
| `4d6a1710-b191-43fc-820c-9edc7f5129f6` | `d577133b-...` | `10namic` — `https://10namic.ci/competitions/ligue-1` | `2026-12-16T16:43:31.563Z` | `489d94d62d5ef1aed8d9998351b2f13d4bad8023b95e4ede73f1b9aa6b3558ff` | `240 689` o |
| `6393c209-7953-44ff-abd7-363e1fcf4895` | `d577133b-...` | `afad` — `https://afad.ci/` | `2026-12-16T16:43:32.498Z` | `30e4c7980824cc675ed5daaef396ad3c2ce06a178a947de5f77e3be188efba4b` | `271 087` o |
| `806b1c94-a20e-47da-b7bc-3058705495cf` | `d577133b-...` | `afad` — `https://afad.ci/equipe/` | `2026-12-16T16:43:34.025Z` | `00e6e303caf1f7d7d6dcd4b773cccf4266ad2b68165edce2aebf045c4c8607d0` | `222 054` o |
| `3e359ab7-3bce-4217-93e7-369d2cf525ce` | `de1e98d1-...` | `10namic` — `https://10namic.ci/competitions/ligue-1` | `2026-12-16T17:04:23.500Z` | `489d94d62d5ef1aed8d9998351b2f13d4bad8023b95e4ede73f1b9aa6b3558ff` | `240 689` o |
| `21bbcb3b-d68f-4445-abb1-51f0ad0d8bc7` | `de1e98d1-...` | `afad` — `https://afad.ci/` | `2026-12-16T17:04:24.602Z` | `f5aa122adb418950ef02bdf0f915bb722c20a6c0414836870a86e7c8d9cc9041` | `270 869` o |
| `9e5777b7-5005-450b-8a77-8ab2be0b2620` | `de1e98d1-...` | `afad` — `https://afad.ci/equipe/` | `2026-12-16T17:04:26.136Z` | `64b42c3d7ccf3d2c099c032877ac5301f4bbcacddaef37462ea9bf3c17327899` | `222 016` o |

> **Observation technique** : le HTML brut de `10namic.ci` est strictement identique au bit près entre le Run 1 et le Run 2 (`489d94d6...`). Les deux snapshots `afad.ci/` produisent exactement les mêmes 10 lignes de classement Ligue 1 2026-2027.

### 1.3 Tableau récapitulatif des conclusions d'arbitrage

| # | Anomalie | UUID STAGING / Clé | Valeurs en conflit | Verdict recommandé | Conclusion normée |
| --- | --- | --- | --- | --- | --- |
| 1 | ISCA — Buts marqués (`BP`) | `44c833f7-5905-4887-835a-20e18853a945` | `10namic: 12` vs `afad: 10` | **`BP = 10`** (`DB = +1`) | **CONFIRMÉ PAR PREUVES SUFFISANTES** |
| 2 | ISCA — Rang | `17362feb-eaab-40f0-8510-d8b3b85b0bed` | `10namic: 2` vs `afad: 3` | **`rank = 3`** (cascade de `DB=+1`) | **CONFIRMÉ PAR PREUVES SUFFISANTES** |
| 3 | Stade d'Abidjan — Rang | `e86376a4-e404-4a9c-b4e3-fc60ae5eb380` | `10namic: 3` vs `afad: 2` | **`rank = 2`** (`DB = +2`) | **CONFIRMÉ PAR PREUVES SUFFISANTES** |
| 4 | ES Agboville — Buts encaissés (`BC`) | `4deceebc-cec4-4b2e-96d3-67c66fabec57` | `10namic: 7` vs `afad: 8` | **`BC = 7`** (`DB = +1`) | **CONFIRMÉ PAR PREUVES SUFFISANTES** |
| 5 | Match J1 Yakro FC – ASEC Mimosas | `cf86c291-866a-48d1-95da-f1de1ed3f124` (`match:2026-2027:j1:yakro-fc-vs-asec-mimosas`) | `1-0` (`unknown` / `rejected`) | **`finished`, `1-0`** (le 26/09/2026 à Yamoussoukro) | **CONFIRMÉ PAR PREUVES SUFFISANTES** |
| 6 | Alias `Yakro FC` / `Yamoussoukro FC` | `yakro-fc` (`937da310-...`) vs `yamoussoukro-fc` (`8bb4f237-...`) | 2 fiches distinctes en STAGING | **Même club** — canonique recommandé : **`Yamoussoukro FC`** (alias `Yakro FC`) | **CONFIRMÉ PAR PREUVES SUFFISANTES** |

---

## 2. Audit détaillé des quatre divergences de classement

### 2.1 Note méthodologique transversale

L'audit comparatif entre :
1. les tables de classement archivées dans STAGING (`10namic` et `afad`),
2. les 69 matchs `finished` extraits de `10namic.ci`,
3. les fiches de matchs détaillées par club sur `afad.ci/club/...`,
4. le classement et le calendrier officiels publiés par l'ASEC Mimosas (`https://www.asec.ci/season/ranking` et `/season/results`),

met en évidence **trois erreurs de saisie ou de rendu ponctuelles dans la liste des matchs de `10namic.ci`** (qui avaient brouillé la réconciliation arithmétique brute lors des phases précédentes) ainsi qu'**une erreur de tableau de classement dans le widget SportsPress d'`afad.ci`** :

- **Erreur A (`10namic` classement ISCA)** : `10namic.ci` affiche `BP = 12` (`DB = +3`) pour ISCA, alors que ses propres 9 matchs d'ISCA totalisent `BP = 10` (`DB = +1`).
- **Erreur B (`10namic` match J1 Yakro–ASEC)** : `10namic.ci` omet le libellé `Terminé` (`"$undefined"`) sur le seul item `"li","116"` (`1 - 0`).
- **Erreur C (`10namic` match J2 ASEC–Stella)** : `10namic.ci` affiche `1 - 1` pour J2 `ASEC Mimosas – Stella Club`, alors qu'`asec.ci/season/results`, `afad.ci/club/asec-mimosas/` et `afad.ci/club/stella-dadjame/` enregistrent tous **`0 - 0`** le `4 octobre 2026`. Ce seul écart explique simultanément pourquoi la somme brute des matchs `10namic` donnait `+1 BP / +1 BC` à la fois pour `Stella Club` (`12-8` au lieu de `11-7`) et pour `ASEC Mimosas` (`8-6` J1 inclus au lieu de `7-5`).
- **Erreur D (`10namic` match J5 SOL–ES Agboville)** : `10namic.ci` affiche `1 - 1` pour J5 `SOL FC – ES Agboville`, alors qu'`afad.ci/club/es-dagboville/` et `afad.ci/club/sol-fc/` enregistrent **`SOL FC 1 - 2 ES Agboville`** le `23 octobre 2026`. Ce seul écart explique simultanément les `StandingMatchArithmeticDiagnostic` de `SOL FC` (`V/N/D 2-4-3, BC=13, Pts=10` vs `2-5-2, BC=12, Pts=11`) et d'`ES Agboville` (`V/N/D 3-3-2, BP=8, Pts=12` vs `2-4-2, BP=7, Pts=10`).
- **Erreur E (`afad.ci` widget classement)** : sur `afad.ci/` et `afad.ci/classement/classement-ligue1/`, le tableau classement affiche `ES d'Agboville BC = 8` (et `SOL FC BC = 14`, `OFC Adiaké BC = 11`, `Zoman BC = 6`), en contradiction avec la somme des fiches de matchs publiées sur `afad.ci/club/...` elle-même.

---

### 2.2 Anomalie 1 — ISCA : buts marqués (`BP`)

- **UUID divergence** : `44c833f7-5905-4887-835a-20e18853a945`
- **`discrepancy_key`** : `42c367fc39448f347aa062bdfd997126b94a02cd345956098d45c73b51148193`
- **Entité** : `standing:2026-2027:isca` (`severity = blocking`, `blocks_publication = true`, `resolution_status = open`)
- **Lignes STAGING** :
  - `10namic` (`f0fe3792-72e0-4bfe-a374-ab3ab823e42e`, `validation_status = divergent`) : `rk=2, J=9, V=4, N=2, D=3, BP=12, BC=9, DB=+3, Pts=14`
  - `afad` (`b0b331fc-d5c2-4baf-a677-dddb28044d30`, `validation_status = divergent`) : `rk=3, J=9, V=4, N=2, D=3, BP=10, BC=9, DB=+1, Pts=14`
- **Snapshots correspondants** :
  - `10namic` : `4d6a1710-...` (Run 1, `16:43:31Z`) & `3e359ab7-...` (Run 2, `17:04:23Z`), hash `489d94d62d5ef1ae...`
  - `afad` : `6393c209-...` (Run 1, `16:43:32Z`) & `21bbcb3b-...` (Run 2, `17:04:24Z`)

#### Recalcul complet sur les 9 matchs terminés d'ISCA (J1–J9)

Tous les matchs ci-dessous sont concordants entre la liste des matchs `10namic.ci` et la fiche `https://afad.ci/club/isca/` (J10 `ISCA – OFC Adiaké` est `scheduled`, sans incidence sur J1–J9) :

| Journée | Date (`afad.ci/club/isca/`) | Rencontre | Score `10namic` | Score `afad` | Issue ISCA | BP ISCA | BC ISCA |
| --- | --- | --- | --- | --- | --- | --- | --- |
| J1 | 26 sept. 2026 | US Tchologo – ISCA | `0 - 0` | `0 - 0` | N (1 pt) | `0` | `0` |
| J2 | 7 oct. 2026 | ISCA – Bouaké FC | `1 - 0` | `1 - 0` | V (3 pts) | `1` | `0` |
| J3 | 12 oct. 2026 | SOA – ISCA | `1 - 0` | `1 - 0` | D (0 pt) | `0` | `1` |
| J4 | 29 oct. / 5 nov. 2026* | ASEC Mimosas – ISCA | `1 - 1` | `1 - 1` | N (1 pt) | `1` | `1` |
| J5 | 25 oct. 2026 | ISCA – Stella Club | `1 - 2` | `1 - 2` | D (0 pt) | `1` | `2` |
| J6 | 21 nov. 2026 | AFAD Plateau – ISCA | `2 - 1` | `2 - 1` | D (0 pt) | `1` | `2` |
| J7 | 28 nov. 2026 | Yakro/Yamoussoukro FC – ISCA | `1 - 2` | `1 - 2` | V (3 pts) | `2` | `1` |
| J8 | 6 déc. 2026 | ISCA – FC San Pedro | `2 - 1` | `2 - 1` | V (3 pts) | `2` | `1` |
| J9 | 13 déc. 2026 | ISCA – CO Korhogo | `2 - 1` | `2 - 1` | V (3 pts) | `2` | `1` |
| **Total** | — | **9 matchs terminés** | — | — | **4V 2N 3D (14 pts)** | **`10`** | **`9`** |

*\*Note : J4 ASEC–ISCA a été reporté pour cause de Ligue des Champions CAF de l'ASEC ; `asec.ci/season/results` indique la date de reprogrammation `jeudi 05 Nov 2026 | Isca 1 - 1 ASEC Mimosas` (même score `1-1`).*

#### Vérification croisée et origine de l'écart

1. **Incohérence interne dans `10namic.ci`** : `10namic.ci` crédite ISCA de `BP=12` (`DB=+3`) dans son tableau classement, mais la somme des 9 scores publiés par `10namic.ci` elle-même vaut exactement **`BP=10`** (`DB=+1`). L'anomalie est déjà tracée dans `ingest_error_logs` (`StandingMatchArithmeticDiagnostic`).
2. **Preuve par `afad.ci`** : `afad.ci/` et `afad.ci/classement/classement-ligue1/` affichent `BP=10, BC=9, DB=+1`.
3. **Preuve par une 3e source indépendante (`asec.ci`)** : `https://www.asec.ci/season/ranking` affiche `3 | Isca | J=9 | G=4 | BP=10 | BC=9 | DIFF=1 | PTS=14`.

- **Niveau de confiance** : Élevé (3 sources concordantes sur les scores/classement réel ; seul le tableau récapitulatif `10namic` porte `+2` buts erronés).
- **Limites** : indisponibilité du site officiel de la FIF (`fifciv.com` HTTP 500 sur `robots.txt`) ; absence de site officiel identifié pour ISCA.
- **Conclusion normée** : **`CONFIRMÉ PAR PREUVES SUFFISANTES`** — la valeur exacte est **`BP = 10`** (`DB = +1`).
- **Recommandation & décision humaine requise** : valider `goals_for = 10` (`goal_diff = +1`) pour `standing:2026-2027:isca` côté `afad` / arbitrer l'écart `10namic` (`BP=12` erroné).

---

### 2.3 Anomalie 2 — ISCA : rang (`rank`) & Anomalie 3 — Stade d'Abidjan : rang (`rank`)

Ces deux divergences forment un **couple indissociable** lié au départage à 14 points entre le 2e et le 3e du classement :

- **ISCA — rang** :
  - **UUID** : `17362feb-eaab-40f0-8510-d8b3b85b0bed` (`discrepancy_key` : `0f0aeb567b506b753c4bafd3ff11ddce49ce95d5d573b7370c91661798b3bc16`, `severity = warning`, `blocks_publication = true`, `resolution_status = open`)
  - `10namic` (`f0fe3792-...`) : `rank = 2` (avec `BP=12, BC=9, DB=+3, Pts=14`)
  - `afad` (`b0b331fc-...`) : `rank = 3` (avec `BP=10, BC=9, DB=+1, Pts=14`)
- **Stade d'Abidjan — rang** :
  - **UUID** : `e86376a4-e404-4a9c-b4e3-fc60ae5eb380` (`discrepancy_key` : `14404ed45ca57615f332d63a0f13f0a8e426ab31c6eec0e2cd24591f29a59792`, `severity = warning`, `blocks_publication = true`, `resolution_status = open`)
  - `10namic` (`1acac7c0-552b-4f40-b118-bced20cefffb`, `validation_status = divergent`) : `rank = 3` (`J=9, V=3, N=5, D=1, BP=13, BC=11, DB=+2, Pts=14`)
  - `afad` (`9a96ade5-1362-4b82-9acf-d2de7fd888a4`, `validation_status = divergent`) : `rank = 2` (`J=9, V=3, N=5, D=1, BP=13, BC=11, DB=+2, Pts=14`)

#### Recalcul complet des 9 matchs terminés du Stade d'Abidjan (J1–J9)

Concordance parfaite sur les 9 matchs entre `10namic.ci` et `https://afad.ci/club/stade-dbidjan/` (J10 `Stade d'Abidjan – AFAD Plateau` est `scheduled`) :

| Journée | Date (`afad.ci`) | Rencontre | Score | Issue Stade | BP | BC |
| --- | --- | --- | --- | --- | --- | --- |
| J1 | 26 sept. 2026 | Stade d'Abidjan – FC Mouna | `0 - 0` | N (1 pt) | `0` | `0` |
| J2 | 15 oct. 2026 | SOL FC – Stade d'Abidjan | `5 - 6` | V (3 pts) | `6` | `5` |
| J3 | 12 oct. 2026 | Stade d'Abidjan – ES Agboville | `1 - 1` | N (1 pt) | `1` | `1` |
| J4 | 18 oct. 2026 | Zoman FC – Stade d'Abidjan | `0 - 2` | V (3 pts) | `2` | `0` |
| J5 | 25 oct. 2026 | US Tchologo – Stade d'Abidjan | `1 - 1` | N (1 pt) | `1` | `1` |
| J6 | 21 nov. 2026 | Stade d'Abidjan – Bouaké FC | `1 - 1` | N (1 pt) | `1` | `1` |
| J7 | 28 nov. 2026 | Stade d'Abidjan – SOA | `2 - 1` | V (3 pts) | `2` | `1` |
| J8 | 6 déc. 2026 | ASEC Mimosas – Stade d'Abidjan | `0 - 0` | N (1 pt) | `0` | `0` |
| J9 | 13 déc. 2026 | Stella Club – Stade d'Abidjan | `2 - 0` | D (0 pt) | `0` | `2` |
| **Total** | — | **9 matchs terminés** | — | **3V 5N 1D (14 pts)** | **`13`** | **`11`** |

#### Analyse causale de l'inversion de rang

1. **Aucune divergence sur les chiffres du Stade d'Abidjan** : `10namic`, `afad` et `asec.ci/season/ranking` s'accordent à 100 % sur `J=9, V=3, N=5, D=1, BP=13, BC=11, DB=+2, Pts=14`.
2. **Cascade mathématique de l'anomalie ISCA (`BP=12` vs `10`)** :
   - Sur `10namic.ci`, l'erreur `ISCA BP=12` produit artificiellement `DB = +3` pour ISCA contre `DB = +2` pour Stade d'Abidjan, plaçant ainsi ISCA 2e et Stade d'Abidjan 3e.
   - Une fois `BP = 10` (`DB = +1`) rétabli pour ISCA, les trois équipes à **14 points** se départagent ainsi à la différence de buts générale :
     - **2e : Stade d'Abidjan** (`14 pts`, `DB = +2`, `BP = 13`)
     - **3e : ISCA** (`14 pts`, `DB = +1`, `BP = 10`)
     - **4e : SOA** (`14 pts`, `DB = +1`, `BP = 8`)
3. **Confirmation par une 3e source indépendante (`asec.ci`)** : `https://www.asec.ci/season/ranking` classe également **`2e Stade d'Abidjan`** (`13-11, +2`) et **`3e Isca`** (`10-9, +1`).
4. **Point réglementaire** : en J1–J9, Stade d'Abidjan et ISCA ne se sont pas encore affrontés (match prévu après J10). Même si un critère secondaire (nombre de victoires : ISCA 4 vs Stade 3) était envisagé, `afad.ci`, `asec.ci` et la règle usuelle de différence de buts générale en cours de phase aller confirment tous deux l'ordre **2e Stade d'Abidjan / 3e ISCA** (et `10namic.ci` elle-même a classé selon `DB` et non selon `V`, puisque `ISCA V=4` vs `Stade V=3` ne joue que si `10namic` utilisait `DB=+3`).

- **Niveau de confiance** : Élevé (2 sources complètes concordantes + recalcul exact sur les matchs `10namic`).
- **Limites** : absence du classement officiel FIF (`fifciv.com` HTTP 500 sur `robots.txt`) ; le site `stadedabidjan.ci/classement` affiche par défaut la saison `2024-25`.
- **Conclusion normée** :
  - ISCA (`17362feb-...`, `rank = 3`) : **`CONFIRMÉ PAR PREUVES SUFFISANTES`**
  - Stade d'Abidjan (`e86376a4-...`, `rank = 2`) : **`CONFIRMÉ PAR PREUVES SUFFISANTES`**
- **Décision humaine requise** : valider `Stade d'Abidjan rank = 2` et `ISCA rank = 3` dans le cadre de la résolution conjointe avec `ISCA BP = 10`.

---

### 2.4 Anomalie 4 — ES Agboville : buts encaissés (`BC`)

- **UUID divergence** : `4deceebc-cec4-4b2e-96d3-67c66fabec57`
- **`discrepancy_key`** : `696fe72cd6f97af7bbd1ca3e6cfad67f1546b6ee1aba985d3cc459995e5ac1c5`
- **Entité** : `standing:2026-2027:es-agboville` (`severity = blocking`, `blocks_publication = true`, `resolution_status = open`)
- **Lignes STAGING** :
  - `10namic` (`787fcd0d-42f3-4733-884a-3ae42b0bb813`, `validation_status = divergent`) : `rk=10, J=8, V=3, N=3, D=2, BP=8, BC=7, DB=+1, Pts=12`
  - `afad` (`f75286e1-185b-46f0-bcfd-8a6b9ec10626`, `validation_status = divergent`) : `rk=10, J=8, V=3, N=3, D=2, BP=8, BC=8, DB=0, Pts=12`

#### Recalcul complet sur les 8 matchs joués d'ES Agboville (J1–J8 ; J9 reporté, J10 programmé)

Comparaison entre la liste des matchs `10namic.ci` et la fiche officielle `https://afad.ci/club/es-dagboville/` :

| Journée | Date (`afad.ci`) | Rencontre | Score `10namic` | Score `afad.ci/club/es-dagboville/` | Écart | BP Agboville | BC Agboville |
| --- | --- | --- | --- | --- | --- | --- | --- |
| J1 | 27 sept. 2026 | CO Korhogo – ES Agboville | `0 - 1` | `0 - 1` | — | `1` | `0` |
| J2 | 15 oct. 2026 | ES Agboville – OFC Adiaké | `2 - 1` | `2 - 1` | — | `2` | `1` |
| J3 | 12 oct. 2026 | Stade d'Abidjan – ES Agboville | `1 - 1` | `1 - 1` | — | `1` | `1` |
| J4 | 19 oct. 2026 | ES Agboville – FC Mouna | `0 - 1` | `0 - 1` | — | `0` | `1` |
| **J5** | **23 oct. 2026** | **SOL FC – ES Agboville** | **`1 - 1`** | **`1 - 2`** | **OUI (`1-1` vs `1-2`)** | **`2` (`afad`)** | **`1`** |
| J6 | 21 nov. 2026 | Yakro/Yamoussoukro FC – ES Agboville | `1 - 0` | `1 - 0` | — | `0` | `1` |
| J7 | 29 nov. 2026 | ES Agboville – Zoman FC | `1 - 1` | `1 - 1` | — | `1` | `1` |
| J8 | 4 déc. 2026 | ES Agboville – US Tchologo | `1 - 1` | `1 - 1` | — | `1` | `1` |
| J9 | — | Bouaké FC – ES Agboville | `Reporté` | Non joué | — | — | — |
| J10 | — | ES Agboville – SOA | `Programmé` | Non joué | — | — | — |
| **Total (`afad` matchs)** | — | **8 matchs joués** | (`7-7`, 10 pts) | **`3V 3N 2D (12 pts)`** | — | **`8`** | **`7`** |

#### Éléments décisifs

1. **Preuve arithmétique croisée (`J5 SOL FC 1-2 ES Agboville`)** :
   - Sur `10namic.ci`, la liste des matchs crédite ES Agboville de `2V 4N 2D, BP=7, BC=7, Pts=10` uniquement parce que J5 affiche `1-1` au lieu de `1-2`.
   - Sur `afad.ci/club/es-dagboville/` **et** sur `afad.ci/club/sol-fc/`, le match J5 du 23 octobre 2026 est enregistré **`1 - 2`** en faveur d'ES Agboville (`BP=8, BC=7, 12 pts`).
   - Ce score `1 - 2` rétablit **simultanément** les lignes de classement de `SOL FC` (`V=2, N=4, D=3, BP=12, BC=13, Pts=10` sur `10namic` et `asec.ci`) et d'`ES Agboville` (`V=3, N=3, D=2, BP=8, BC=7, Pts=12`).
2. **Incohérence interne sur `afad.ci`** :
   - Bien que les 8 fiches de matchs d'`afad.ci/club/es-dagboville/` additionnent exactement **`BC = 7`**, le tableau de classement affiché sur `afad.ci/` et `afad.ci/classement/classement-ligue1/` indique **`BC = 8` (`DB = 0`)**.
   - On relève le même type de décalage manuel SportsPress sur d'autres clubs bas de tableau d'`afad.ci/classement/classement-ligue1/` (`SOL FC BC=14` au lieu de `13`, `OFC Adiaké BC=11` au lieu de `10`, `Zoman BC=6` au lieu de `7`).
3. **Confirmation par une 3e source indépendante (`asec.ci`)** :
   - `https://www.asec.ci/season/ranking` indique : `10 | ES AGBOVILLE | J=8 | G=3 | BP=8 | BC=7 | DIFF=1 | PTS=12` (ainsi que `12 | Sol FC | BC=13 | DIFF=-1 | PTS=10`).

- **Niveau de confiance** : Élevé (`BC = 7` confirmé par le classement `10namic`, le classement `asec.ci`, ET la somme arithmétique des propres fiches de matchs publiées par `afad.ci`).
- **Limites** : le site `fifciv.com` reste inaccessible (`RobotsHTTP500`) ; aucun site officiel d'ES Agboville ou de SOL FC n'est disponible. Par ailleurs, la correction éditoriale du classement `ES Agboville` doit s'accompagner de la vigilance sur le match J5 `SOL FC – ES Agboville` (`1-1` sur `10namic` vs `1-2` sur `afad.ci`).
- **Conclusion normée** : **`CONFIRMÉ PAR PREUVES SUFFISANTES`** — la valeur exacte est **`BC = 7`** (`DB = +1`).
- **Décision humaine requise** : valider `goals_against = 7` (`goal_diff = +1`) pour `standing:2026-2027:es-agboville` côté `10namic` (et traiter/documenter l'écart `1-1` vs `1-2` sur `match:2026-2027:j5:sol-fc-vs-es-agboville`).

---

## 3. Audit du match J1 : Yakro FC – ASEC Mimosas (`1-0`)

### 3.1 État actuel certifié en STAGING

- **Ligne STAGING (`is_current = true`)** :
  - `id` : `cf86c291-866a-48d1-95da-f1de1ed3f124` (inséré lors du Run 1 `d577133b-...`, préservé à l'identique au Run 2 `de1e98d1-...`)
  - `dedupe_key` : `match:2026-2027:j1:yakro-fc-vs-asec-mimosas`
  - `home_club_name` / `away_club_name` : `Yakro FC` vs `ASEC Mimosas`
  - `home_score` / `away_score` : `1 - 0`
  - `status` : `unknown`
  - `validation_status` : `rejected`
  - `quarantine_reason` : `"Ambiguous match status 'unknown' cannot be auto-confirmed"`
- **Journal d'erreur** : `MatchAmbiguousStatus` consigné dans `ingest_error_logs` aux Runs 1 et 2.

### 3.2 Analyse technique du snapshot HTML `10namic`

Dans les deux snapshots `10namic.ci` (`4d6a1710-...` et `3e359ab7-...`), au sein du bloc `Journée 1` du payload React Server Components (RSC), l'élément `["$","li","116", ...]` est encodé ainsi :
- Équipe domicile : `"Yakro FC"`
- Cellule centrale : `["$","span",null,{"children":"1 - 0"}]` suivi de **`"$undefined"`**
- Équipe visiteuse : `"ASEC Mimosas"`

Sur l'ensemble des 69 autres matchs disputés (J1 à J9), la deuxième balise enfant de la cellule centrale est systématiquement `["$","span",null,{"children":"Terminé"}]`. La valeur `"$undefined"` sur `"li","116"` résulte donc d'un **défaut d'attribut statut dans la base source de `10namic.ci`** (champ statut vide/null non rendu côté RSC), et non d'un match interrompu ou annulé. Le parser ONZE CI a appliqué le comportement sûr attendu en refusant d'inférer `finished` à partir du seul score.

### 3.3 Preuves indépendantes multi-sources

1. **Site officiel de l'ASEC Mimosas (`https://www.asec.ci/season/results`)** — source officielle d'un des deux clubs disputant le match :
   - Enregistrement explicite dans la liste des résultats pro :
     **`Ligue 1 - Journée 1 | samedi 26 Sep 2026 | Yamoussoukro FC 1 - 0 ASEC Mimosas | Stade Charles Konan Banny`**
2. **Communiqués officiels pré-match d'ASEC Mimosas (`asec.ci/news/...`)** :
   - `23 septembre 2026` (`le-calendrier-des-mimos-est-connu`) : annonce l'ouverture du championnat le `samedi 26 septembre 2026 à 15h30 GMT`, au Stade Charles Konan Banny, face à Yamoussoukro FC.
   - `25 septembre 2026` (`derniere-seance-avant-le-depart-pour-yamoussoukro`) : confirme le déplacement à Yamoussoukro pour la 1re journée face à Yamoussoukro FC, promu 2026-2027.
3. **Fiches clubs `afad.ci` (`https://afad.ci/club/asec-mimosas/` et `/club/yamoussoukro-fc/`)** :
   - Les deux pages enregistrent de façon concordante :
     **`septembre 26, 2026 | 1 - 0 | Ligue 1 2026-2027 | J1 - Yakro FC VS ASEC`**
4. **Preuve arithmétique sur les classements des trois sources (`10namic`, `afad`, `asec.ci`)** :
   - **`Yakro FC / Yamoussoukro FC`** : les 8 matchs J2–J9 ne totalisent que `J=8, V=2, N=4, D=2, BP=7, BC=8, Pts=10`. L'ajout de `J1 (1-0)` donne **`J=9, V=3, N=4, D=2, BP=8, BC=8, Pts=13`**, soit la ligne **exacte au chiffre près** publiée sur `10namic`, `afad.ci` et `asec.ci/season/ranking`.
   - **`ASEC Mimosas`** : les 8 matchs `finished` J2–J9 sur `10namic` donnaient `J=8, V=3, N=4, D=1, BP=8, BC=5, Pts=13` en raison du score erroné `1-1` sur J2 `ASEC–Stella` dans `10namic`. En appliquant le score réel confirmé de J2 (`0-0` sur `asec.ci/season/results` et `afad.ci`) **et** en incluant `J1 (0-1)` pour l'ASEC, on obtient **`J=9, V=3, N=4, D=2, BP=7, BC=5, Pts=13`**, soit la ligne **exacte au chiffre près** publiée par `10namic`, `afad.ci` et `asec.ci/season/ranking`.

- **Niveau de confiance** : Très élevé (confirmé par le site officiel du club perdant lui-même, `afad.ci`, et l'arithmétique exacte des classements sur 3 sources).
- **Limites** : la feuille de match officielle FIF (`fifciv.com`) n'est pas accessible automatiquement (`RobotsHTTP500`). En outre, le bug d'origine sur `10namic.ci` (`"$undefined"`) persiste tant que la source `10namic` n'a pas corrigé sa fiche match J1.
- **Conclusion normée** : **`CONFIRMÉ PAR PREUVES SUFFISANTES`** — le match J1 `Yamoussoukro FC (Yakro FC) 1 - 0 ASEC Mimosas` s'est bien tenu le `26 septembre 2026` au `Stade Charles Konan Banny` et son score final est **`1 - 0`**.
- **Recommandation & décision humaine requise** : maintenir le comportement strict du scraper (pas de passage automatique en `finished` sur un statut `unknown`) et procéder à une **validation éditoriale manuelle** (ou règle de corroboration multi-sources approuvée) pour passer `match:2026-2027:j1:yakro-fc-vs-asec-mimosas` à `status = 'finished'`, `validation_status = 'verified'`, avec date `2026-09-26T15:30:00Z` et stade `Stade Charles Konan Banny` (et surveiller en parallèle J2 `ASEC – Stella` : `1-1` sur `10namic` vs `0-0` réel).

---

## 4. Audit de l'alias `Yakro FC` / `Yamoussoukro FC`

### 4.1 État actuel certifié en STAGING

| Champ STAGING | Fiche `10namic` | Fiche `afad` |
| --- | --- | --- |
| `id` (`ingest_staging_clubs`) | `937da310-4d25-4ca2-919d-a3f85e474ce2` | `8bb4f237-e924-445f-9549-b03d768a6e8b` |
| `canonical_slug` | `yakro-fc` | `yamoussoukro-fc` |
| `name` | `Yakro FC` | `Yamoussoukro FC` |
| `dedupe_key` (`club`) | `club:2026-2027:yakro-fc` | `club:2026-2027:yamoussoukro-fc` |
| `standing` (rang 8) | `rk=8, J=9, V=3, N=4, D=2, BP=8, BC=8, Pts=13` | `rk=8, J=9, V=3, N=4, D=2, BP=8, BC=8, Pts=13` |
| `validation_status` | `pending` | `pending` |

Conformément à la règle prudente inscrite dans `scraper/onze_scraper/canonical.py` (ligne 76 : *« Yakro FC MUST remain distinct from Yamoussoukro FC unless human validation proves equivalence »*), aucun merge automatique n'a été effectué.

### 4.2 Preuves multi-sources convergentes

1. **Identité de ligne statistique exacte (3 sources)** :
   - Sur `10namic.ci` (`Yakro FC`), `afad.ci` (`Yamoussoukro FC`) et `asec.ci/season/ranking` (`Yamoussoukro FC`), le **8e du classement** présente rigoureusement les mêmes statistiques après 9 journées : `J=9, V=3, N=4, D=2, BP=8, BC=8, DB=0, Pts=13`. La Ligue 1 ivoirienne ne compte que **16 clubs** ; `Yakro FC` et `Yamoussoukro FC` n'apparaissent **jamais** simultanément dans un même classement.
2. **Preuve technique dans les actifs HTML d'`afad.ci` (snapshots `6393c209-...` et `21bbcb3b-...`)** :
   - Sur la page d'accueil d'`afad.ci/`, la ligne `8` affiche le libellé `Yamoussoukro FC` pointant vers `https://afad.ci/club/yamoussoukro-fc/`, **mais l'image associée à cette ligne est explicitement `https://afad.ci/wp-content/uploads/2026/09/Yakro-FC-400x400.png`** (téléversée en septembre 2026 à l'entame de la saison).
3. **Utilisation interchangeable des deux noms sur la même fiche `https://afad.ci/club/yamoussoukro-fc/`** :
   - Dans le tableau des matchs `2026-2027` de la fiche `/club/yamoussoukro-fc/`, `afad.ci` utilise successivement :
     - **`Yakro FC`** pour J1, J2, J3, J4, J5 et J9 ;
     - **`Yamoussoukro FC`** pour J6 et J7 ;
     - **`Yamoussoukro`** pour J8.
4. **Utilisation interchangeable au sein même de `10namic.ci`** :
   - Alors que le widget compétition de `10namic.ci` affiche `Yakro FC`, l'article éditorial publié par `10namic.ci` le `7 décembre 2026` (`/articles/8e-journee-bouake-fc-en-profite-le-cok-respire`) écrit explicitement : *« L'Es Agboville (7e) et **Yamoussoukro FC (8e)**, accrochés respectivement par l'Us Tchologo (1-1) et Zoman FC (0-0), perdent aussi du terrain. »*
5. **Preuve officielle de l'ASEC Mimosas (`asec.ci`)** :
   - Les articles officiels et résultats de l'ASEC Mimosas (`23/09/2026`, `25/09/2026`, `04/12/2026`, `/season/results`, `/season/ranking`) nomment systématiquement ce promu **`Yamoussoukro FC`**, domicilié au **Stade Charles Konan Banny de Yamoussoukro** (*« Yakro »* étant la dénomination courante et abrégée de Yamoussoukro en Côte d'Ivoire).
6. **Effectifs disponibles** : aucun effectif nominatif 2026-2027 de Yamoussoukro FC / Yakro FC n'est exposé sur `10namic.ci` ni sur `afad.ci/club/yamoussoukro-fc/` (qui ne publie pas de liste de joueurs adverses).

- **Niveau de confiance** : Quasi-certain (corroboration croisée à 100 % dans les classements, logos, URLs, fiches de matchs et articles éditoriaux des 3 sources).
- **Limites** : absence d'un site web officiel propre à Yamoussoukro FC et indisponibilité de `fifciv.com` (`RobotsHTTP500`) pour consulter la dénomination exacte sur la licence fédérale.
- **Conclusion normée** : **`CONFIRMÉ PAR PREUVES SUFFISANTES`** — `Yakro FC` et `Yamoussoukro FC` désignent un **seul et même club** (16 clubs distincts en Ligue 1).
- **Recommandation & décision humaine requise** : approuver manuellement la fusion éditoriale dans `canonical.py` et en base sous l'entrée canonique **`yamoussoukro-fc` (`Yamoussoukro FC`)** *(dénomination officielle utilisée par `asec.ci`, la fiche club `afad.ci` et l'éditorial `10namic.ci`)*, avec **`"yakro fc"` / `"yakro"` en alias dans `CLUB_ALIASES`**. *Aucun merge automatique exécuté en phase 3.13.*

---

## 5. Couverture réelle des sources et respect des accès

Toutes les vérifications externes ont été effectuées via `PoliteHttpClient` / `RobotsPolicyChecker` en respectant strictement `robots.txt` et le mode fail-closed :

| Source / Domaine | Statut d'accès (`robots.txt` & HTTP) | Données réellement exposées (Ligue 1 2026-2027) | Capacité à arbitrer les 5 anomalies | Fiabilité / Limites observées |
| --- | --- | --- | --- | --- |
| **`10namic.ci`** (`/competitions/ligue-1` + `/articles/...`) | HTTP `200` (`robots.txt` HTTP `404` → autorisé) | Calendrier/résultats J1–J10 (80 matchs), classement complet (16 clubs), articles de journées | **Partielle** : fournit l'ensemble du calendrier et les articles textuels (confirme `Yamoussoukro FC` en J8), mais contient les erreurs sources à l'origine des anomalies (`ISCA BP=12`, `J1 "$undefined"`, `J2 ASEC 1-1`, `J5 SOL 1-1`). | Bonne couverture globale, mais manque d'intégrité arithmétique entre la table classement et les fiches matchs. |
| **`afad.ci`** (`/`, `/classement/classement-ligue1/`, `/club/<slug>/`, `/equipe/`) | HTTP `200` (`robots.txt` HTTP `200`, crawl public autorisé) | Top-10 sur `/`, classement **16 clubs** sur `/classement/classement-ligue1/`, historiques matchs par club avec dates sur `/club/<slug>/`, effectif AFAD sur `/equipe/` | **Élevée** : arbitre `ISCA BP=10`, `Stade 2e / ISCA 3e`, `J1 Yakro 1-0 ASEC`, `J2 ASEC 0-0 Stella`, `J5 SOL 1-2 Agboville`, et fournit la preuve logo `Yakro-FC-400x400.png` sous `/club/yamoussoukro-fc/`. | Le widget classement affiche à tort `ES Agboville BC=8` (et `SOL BC=14`), en contradiction avec ses propres fiches matchs `/club/...` qui donnent `BC=7` (et `13`). `/equipe/` mélange des cartes de saisons passées sans balisage par carte. |
| **`www.asec.ci`** (`/season/ranking`, `/season/results`, `/season/team`, `/news/...`) | HTTP `200` (`robots.txt` HTTP `200` : `Disallow:` vide, crawl autorisé) | Classement complet **16 clubs 2026-2027**, résultats officiels ASEC (avec dates + stades), effectif pro ASEC, communiqués officiels | **Décisive (3e source indépendante officielle)** : confirme simultanément `ISCA BP=10`, `Stade 2e / ISCA 3e`, `ES Agboville BC=7`, `J1 Yamoussoukro FC 1-0 ASEC` (26/09/2026), `J2 ASEC 0-0 Stella`, et le nom officiel `Yamoussoukro FC`. | Ne couvre les feuilles de matchs détaillées que pour les rencontres impliquant l'ASEC Mimosas ; le classement complet fait foi à titre de 3e source de recoupement. |
| **`stadedabidjan.ci`** (`/`, `/classement`) | HTTP `200` (`robots.txt` vérifié) | Par défaut : matchs et classement de la **Saison 2024-25** uniquement (`18 Mai 2025`) ; filtre `Saison 2026-27` présent dans l'interface | **Nulle en l'état** | Le contenu HTML statique ne publie pas le classement 2026-2027 par défaut ; correctement écarté faute de données 2026-2027 vérifiables sans interaction client. |
| **`fifciv.com` / `www.fifciv.com`** (Fédération Ivoirienne de Football) | **Bloqué (`RobotsHTTP500`)** — `robots.txt` renvoie HTTP `500 Internal Server Error` | Non collectée | **Indisponible automatiquement** | Politique fail-closed strictement respectée : aucun contournement. La vérification manuelle éventuelle par un humain sur les communiqués officiels de la FIF reste l'autorité réglementaire ultime. |
| Autres clubs testés (`fcsanpedro.com/.ci`, `stellaclub.ci`, `soa.ci`, `solfc.ci`) | `RobotsURLError` (timeout) sur `fcsanpedro.com` ; `DNS NXDOMAIN` sur les autres | Aucune | **Nulle** | Pas de site web officiel actif/accessible identifié pour ces clubs. |

---

## 6. Limites globales de l'investigation et décision humaine requise

### 6.1 Limites de l'investigation

1. **Indisponibilité de l'autorité fédérale (`fifciv.com`)** : `RobotsHTTP500` empêche toute vérification automatisée des classements homologués et feuilles de match officielles de la FIF.
2. **Aucune source tierce unique exempte de défaut** : `10namic.ci` présente 4 écarts internes ; `afad.ci` présente un écart sur son widget classement pour les clubs de seconde moitié (`ES Agboville BC=8`, `SOL FC BC=14`). L'arbitrage s'appuie donc sur la **triangulation concordante** des trois sources accessibles (`10namic` + `afad` + `asec.ci`) et le recalcul match par match.
3. **Écart connexe détecté hors liste des 5 anomalies initiales** : pour expliquer complètement la cohérence globale, l'audit a également mis en lumière deux divergences de score dans les matchs `10namic.ci` qui n'avaient pas encore généré de `ingest_discrepancies` (car `afad.ci/` homepage n'expose pas les matchs hors AFAD au collecteur actuel) :
   - `match:2026-2027:j2:asec-mimosas-vs-stella-club` (`10namic`: `1-1` vs `afad.ci` & `asec.ci`: `0-0`) ;
   - `match:2026-2027:j5:sol-fc-vs-es-agboville` (`10namic`: `1-1` vs `afad.ci`: `1-2`).

### 6.2 Décisions humaines requises avant toute modification en STAGING (Phase 3.14+)

1. **Arbitrer les 4 divergences ouvertes (`ingest_discrepancies`)** :
   - Valider `standing:2026-2027:isca` → `goals_for = 10`, `goal_diff = +1`, `rank = 3` (`44c833f7-...` & `17362feb-...`).
   - Valider `standing:2026-2027:stade-abidjan` → `rank = 2` (`e86376a4-...`).
   - Valider `standing:2026-2027:es-agboville` → `goals_against = 7`, `goal_diff = +1` (`4deceebc-...`).
2. **Autoriser la requalification du match J1 `Yakro FC – ASEC Mimosas`** (`cf86c291-...`) de `unknown`/`rejected` vers `finished`/`verified` (`1 - 0`, `2026-09-26T15:30:00Z`, Stade Charles Konan Banny).
3. **Autoriser le mapping d'alias `Yakro FC` → `Yamoussoukro FC`** dans `scraper/onze_scraper/canonical.py` et la consolidation des 2 fiches clubs (`yakro-fc` / `yamoussoukro-fc`) en STAGING, ramenant `ingest_staging_clubs` à `16` clubs canoniques distincts (25 lignes par source fusionnables sur 16 slugs).
4. **Décider de l'intégration éventuelle de `www.asec.ci`** (respectueux de `robots.txt`) et/ou des pages `/club/<slug>/` + `/classement/classement-ligue1/` d'`afad.ci` comme sources complémentaires officielles dans le scraper afin de détecter automatiquement les écarts de scores de matchs tels que J2 `ASEC–Stella` et J5 `SOL–Agboville`.
