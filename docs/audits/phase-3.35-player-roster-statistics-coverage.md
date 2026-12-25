# Audit & Rapport d'Exécution — Phase 3.35 : Extension de la Couverture Réelle des Effectifs, Joueurs et Statistiques (ONZE CI)

**Date** : 25 décembre 2026  
**Environnement ciblé exclusivement** : Supabase **STAGING** (`rolpapzbszmfdhrfqkfy`)  
**Production** (`nbstkcvovldxjqddvrvn`) : **AUCUN accès, AUCUNE requête, AUCUNE migration, AUCUN repli**  
**Dépôt Git** : `.git` absent dans le conteneur (`NO_GIT_DIR`, aucun `git init` exécuté)

---

## 1. Objectif & Règles Respectées

La Phase 3.35 étend la couverture réelle des **effectifs par club**, **fiches joueurs**, **gardiens de but** et **statistiques individuelles vérifiables** de la LONACI Ligue 1 (`2026-2027`) sans jamais inventer de chiffre manquant :

- Toute donnée absente des sources (`assists`, `minutes`, `appearances`, `starts`, `yellowCards`, `redCards`, `rating`/`evaluation.overall`, `saves`, `cleanSheets`, `goalsConceded`, et `shirtNumber` / `height` / `age` non fournis) reste strictement **`null`** et s'affiche explicitement `—` / `Indisp.` / `Donnée indisponible` (zéro valeur `0` fabriquée).
- Le circuit complet reste connecté bout en bout : **Sources HTML autorisées (`10namic`, `gsa`, `afad`, `asec`, `club_site:stade-abidjan`) → collecte STAGING → normalisation & rapprochement inter-sources → arbitrage éditorial humain → `promote_validated_staging` → `simulate_publication` → `publish_to_onze_ci` (`cacheVersion: 4`) → PWA**.

---

## 2. Tableau de Couverture STAGING (Initial Phase 3.34 → Final Phase 3.35)

| Domaine | Total disponible STAGING (`2026-2027`) | Vérifié / Validé | Publié (`cacheVersion: 3` → `4`) | À compléter / Transparence |
|---|---:|---:|---:|---|
| **Clubs** | 21 identités canoniques | 21 | **21** → **21** | Aliases préservés (`SOL FC` : 1 alias approuvé) |
| **Effectifs (clubs actifs couverts)** | 16 clubs Ligue 1 | 16 / 16 | 3 clubs → **16 / 16** | Les 16 clubs de Ligue 1 (`2026-2027`) disposent d'un effectif publié (17 à 39 joueurs/club) |
| **Joueurs** | 701 lignes `ingest_staging_players` (`gsa`: 538, `asec`: 68, `afad`: 67, `club_site:stade-abidjan`: 28 ; 615 lignes actives dédupliquées) | 471 validés (`accept_source`) ; 74 rejetés (`reject_proposal`) / 130 quarantaines / 14 en attente | 6 → **471** | **0 doublon intra-club** par jetons de nom ; `age`: 434, `shirtNumber`: 68, `height`: 34, `portraitUrl`: 68 (`null` si absent) |
| **Gardiens (`GB`)** | 46 gardiens vérifiés multi-sources | 46 | 0 → **46** | Identifiés au poste `GB` ; `saves`, `cleanSheets`, `goalsConceded` maintenus à **`null`** (indisponibles en source) |
| **Buteurs (`statsEntries`)** | 93 buteurs vérifiés (`goals > 0`) | 93 | 10 → **93** | Synchronisés et dédupliqués sur `season + clubSlug + entityName` (aucune duplication des entrées héritées) |
| **Passeurs (`assists`)** | 0 donnée vérifiée disponible | 0 | **0** → **0** | **`0 / 471`** non-null : aucune source ne publie de passes décisives vérifiées → « Donnée indisponible » |
| **Matchs** | 73 validés (`J2` inclus, `J5` exclu) | 73 | **73** → **73** | `J2 ASEC–Stella (0–0, finished)` intact ; `J5 SOL FC–ES Agboville (1–1)` exclu |
| **Classement** | 16 lignes (`is_current=true`, J10) | 16 | **16** → **16** | `1. SOA (17 pts)`, `2. ASEC Mimosas (16 pts)`, `3. AFAD Plateau (16 pts)` |
| **Statistiques individuelles / collectives avancées** | Buts uniquement côté individuel ; bilan J/V/N/D/BP/BC/Diff/Pts côté classement | 93 entrées buteurs | 10 → **93** | `minutes`: `0/471`, `evaluation.overall`: `0/471`, `assists`: `0/471` ; aucune métrique inventée |

### Couverture publiée par club (`471` joueurs sur `16` clubs, `/api/players?season=2026-2027`)

`afad-plateau`: **27** · `asec-mimosas`: **34** · `bouake-fc`: **20** · `co-korhogo`: **33** · `es-agboville`: **32** · `fc-mouna`: **39** · `fc-san-pedro`: **33** · `isca`: **39** · `ofc-adiake`: **22** · `soa`: **30** · `sol-fc`: **25** · `stade-abidjan`: **39** · `stella-club`: **24** · `us-tchologo`: **17** · `yamoussoukro-fc`: **25** · `zoman-fc`: **32**.

Top 3 buteurs vérifiés publiés (`statsEntries`) : `Michel N'Guessan (6 buts, sol-fc)`, `Enoch Quaicoe (5 buts, isca)`, `Idriss Traoré (4 buts, soa)`.

---

## 3. Rapprochement Inter-Sources, Homonymies & Corrections Techniques

- **Corroboration inter-sources (`src/lib/server/governance/governance-service.ts`)** : les observations GSA vérifiées sur la saison `2026-2027` alimentent le rapprochement multi-sources sans jamais fusionner automatiquement des joueurs distincts (`asec`: `34/34` corroborés, `afad`: `26` corroborés, `stade-abidjan`: `7` + `1` variante orthographique corroborés).
- **Quarantaine & arbitrages croisés** :
  - `68` lignes GSA doublons de joueurs déjà validés via les sites officiels `asec`, `afad` ou `stade-abidjan` mises en quarantaine/superseded.
  - `6` anciens joueurs transférés de `stadedabidjan.ci`, `54` lignes GSA incomplètes (sans poste ni but), `1` archive AFAD et `1` doublon incomplet `us-tchologo` mis en quarantaine (`130` quarantaines au total), et `14` fiches `stadedabidjan.ci` non corroborées laissées en attente (`pending`).
  - Cas inter-clubs arbitrés explicitement sans fusion aveugle : `transfer_recorded` (Ben Guel Kouyaté, Saint-Jean Koré, Olivarès Tra Bi, Adama Bayo, Ousmane Diallo, Youssouf Koné) et `homonym_confirmed` (Samba Koné, Sidick Camara, Mohamed Touré).
- **Garde-fous d'enrichissement & publication** :
  - `src/lib/server/editorial-actions.ts` : déduplication des `extraPlayers` par `id`, `slug` et `dedupeKey`.
  - `src/lib/server/governance/staging-repository.ts` : repli `rawStats.height` / `rawStats.weight` pour les profils ASEC et filtrage strict des `admin_editorial_decisions` par `target_sources`.
  - `src/lib/server/publication-engine.ts` : déduplication des `statsEntries` buteurs par `id`, `entityId` ou `(season + clubSlug + entityName)`.
  - `src/lib/server/governance/sandbox-repository.ts` : parité de persistance des champs retenus (`bio`, `stats`, `transfer`, `duplicateDisposition`).

---

## 4. Vérifications, Tests & Sécurité

### Compilation, lint & tests automatisés
- **Compilation & TypeScript/Sécurité** : `compile_applet` → **succès** ; `lint_applet` (`tsc --noEmit` + `node scripts/lint-security-boundaries.mjs`) → **0 violation**.
- **Tests Python (collecteurs, normalisation, bio/stats)** : `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p "test_*.py"` → **120 / 120 OK (`7.593s`)** (incluant `scraper/tests/test_phase335_players_stats.py`).
- **Tests pipeline TypeScript / Node** :
  - `npx tsx --test scraper/tests/test_phase334_real_data_pipeline.mjs scraper/tests/test_phase335_pipeline.mjs` → **6 / 6 OK (`420ms`)**.
  - `node --test scraper/tests/test_phase319_staging_integration.mjs` → **5 / 5 OK (`685ms`)**.

### Smoke-tests live (`http://127.0.0.1:3000`, STAGING `rolpapzbszmfdhrfqkfy`)
- `GET /api/published-content` → **HTTP 200**, `ETag: "onze-pub-v4"`, revalidation conditionnelle **HTTP 304**, `cacheVersion: 4`, `clubs: 21`, `matches: 73`, `standings: 16`, `players: 471`, `statsEntries: 93`, `activeSources: ["10namic", "gsa", "afad", "asec", "club_site:stade-abidjan"]`.
- `GET /api/public-data-status` → **HTTP 200**, `environmentMode: "staging_supabase"`, `realPublicationActive: true`, `cacheVersion: 4`, les 6 sections en `official_verified`.
- `GET /api/players?season=2026-2027` → **HTTP 200**, **471 joueurs**, **46 gardiens (`GB`)**, **93 buteurs**, **0 doublon intra-club**, `assists/minutes/evaluation.overall/saves = null` (aucune donnée fabriquée).
- **8 routes contrôlées** (`/`, `/competition`, `/matchs`, `/clubs`, `/joueurs`, `/joueurs-a-suivre`, `/recherche`, `/administration`) → **HTTP 200**, sans error boundary.

### Invariants & isolation STAGING (`rolpapzbszmfdhrfqkfy`)
- `J2 ASEC–Stella (0–0, finished)` : **présent et intact**.
- `J5 SOL FC–ES Agboville (1–1)` : **non publié / protégé**.
- `SOL FC` alias approuvé (`Stars Olympic Football Club d'Abobo`) : **1**.
- Bucket `onze-ci-media` : **`public: false`**.
- Verrous permanents : `live_match.enabled = false`, `auto_publish.enabled = false`, `sofascore.auto_collect = false`, `api_football` exclu et intact.
- Audit `.output/public` : aucune clé `service_role`, aucun `sb_secret_*`, aucune chaîne `postgres://` ; seules les gardes de rejet et libellés d'isolation mentionnent `nbstkcvovldxjqddvrvn`.

---

## 5. Verdict Final

**PHASE 3.35 VALIDÉE SUR STAGING (`rolpapzbszmfdhrfqkfy`)** : la couverture réelle des effectifs passe de **6 joueurs sur 3 clubs (`cacheVersion: 3`)** à **471 joueurs vérifiés sur les 16 clubs de LONACI Ligue 1 (`cacheVersion: 4`)**, incluant **46 gardiens (`GB`)** et **93 buteurs vérifiés**, avec **zéro donnée fabriquée** (`null` conservé sur les passes décisives, minutes, notes et arrêts indisponibles) et **aucun contact avec la Production (`nbstkcvovldxjqddvrvn`)**.
