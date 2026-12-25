# Audit & Rapport d'Exécution — Phase 3.34 : Circuit Complet des Données Réelles (ONZE CI)

**Date** : 24 décembre 2026  
**Environnement ciblé exclusivement** : Supabase **STAGING** (`rolpapzbszmfdhrfqkfy`)  
**Production** (`nbstkcvovldxjqddvrvn`) : **AUCUN accès, AUCUNE requête, AUCUNE migration, AUCUN repli**  
**Dépôt Git** : `.git` absent dans le conteneur (aucun `git init` exécuté)

---

## 1. Objectif & Architecture Activée

La Phase 3.34 connecte de bout en bout les données publiques autorisées à la PWA ONZE CI sans donnée fictive présentée comme officielle :

```text
Sources publiques HTML autorisées (10namic, GSA, AFAD, ASEC)
  → Collecte & snapshots bruts (STAGING)
  → Normalisation & détection d'anomalies (13 types)
  → Rapprochement inter-sources & arbitrage humain (/administration)
  → Validation éditoriale & promotion contrôlée (simulate_publication + publish_to_onze_ci)
  → Snapshot public publié (public_published_snapshot, cacheVersion: 3)
  → APIs publiques (/api/published-content, /api/public-data-status, /api/players)
  → Vues PWA + métadonnées de fraîcheur & états explicites « Donnée indisponible »
```

---

## 2. Tableau de Couverture STAGING (Avant / Après Phase 3.34)

| Domaine | Observées (STAGING) | Normalisées / Validées (Avant → Après) | Publiées (`cacheVersion: 3`) | Notes de provenance & qualité |
|---|---|---|---|---|
| **Clubs** | 21 identités canoniques | 21 → 21 | **21** | Aliases préservés (`SOL FC` : 1 alias approuvé) |
| **Matchs** (`2026-2027`) | 257 obs. (`10namic`: 248, `asec`: 11, `gsa`: 8) | 73 validés (`10namic`: 71, `asec`: 2) / 5 en attente ou arbitrables | **73** | `J2 ASEC–Stella (0–0)` validé présent ; `J5 SOL FC–ES Agboville (1–1)` en attente exclu |
| **Classements** (`is_current=true`) | 64 lignes (`10namic`/AFAD/ASEC: 16 chacun, `gsa`: 16) | 0 → **16** décisions actives (overlay sur 61 lignes historiques/multi-sources) | **16** | `10namic` J9/J10 math-vérifiés, croisés avec GSA (`15/16` identiques) |
| **Joueurs** | 107 obs. (`afad`: 61, `asec`: 34, `gsa`: 12) | 0 → **6** fiches éligibles (`club_ownership_verified=true` & `season_verified=true`) | **6** | 6 joueurs AFAD validés ; fiches ASEC/GSA non vérifiées maintenues en quarantaine |
| **Buteurs** | 10 observations vérifiées GSA | 0 → **10** entrées vérifiées (`statsEntries`, `category: 'scorer'`) | **10** | Buts uniquement, slugs canoniques mappés (`inova-sca`→`isca`, `co-de-korhogo*`→`co-korhogo`, `olympique-fc-dadiake`→`ofc-adiake`) |
| **Passeurs** | 0 donnée vérifiée disponible | 0 → **0** | **0** | GSA renvoie `goal_involvements === goals` (aucune passe décisive vérifiée). **Aucune passe inventée.** |

Top 3 classement publié (`2026-2027`) : `1. SOA (17 pts, J10)`, `2. ASEC Mimosas (16 pts, J10)`, `3. AFAD Plateau (16 pts, J10)`.  
Top 3 buteurs vérifiés publiés (GSA) : `Michel N'Guessan (6 buts, sol-fc)`, `Enoch Quaicoe (5 buts, isca)`, `Idriss Traoré (4 buts, soa)`.

---

## 3. Constats Sources & Migration Additive STAGING

- **Global Sports Archive (GSA)** : Extraction HTML publique opérationnelle (`gsa-goals`, `gsa-assists`, `gsa-goal_involvements`, `gsa-penalty_goals`) avec `source_stats_verified=true`, `club_ownership_verified=false`, `portrait_url=None`. Aucune donnée de passes décisives réelle publiée par la source → affichage explicite « Donnée indisponible ».
- **10namic & GSA** : Rapprochement `J9/J10` vérifié arithmétiquement (`points = 3*V + N`, `J = V + N + D`). `15/16` clubs concordent strictement.
- **Migration additive appliquée sur STAGING uniquement (`rolpapzbszmfdhrfqkfy`)** :
  - `supabase/migrations/20261224000000_phase334_extended_anomalies_and_decisions_staging.sql`
  - Rollback associé : `supabase/proposals/20261224000000_phase334_extended_anomalies_and_decisions_rollback.sql`
  - Extension des 13 types d'anomalies et des décisions éditoriales (`player`, `club`), amorçage de `admin_source_registry`.
- **Verrous de registre des sources (`admin_source_registry`)** :
  - Actifs (`auto_collect_enabled=true`, `robots_allowed=true`) : `10namic`, `afad`, `asec`, `gsa`.
  - Bloqués/exclus (`false`, `false`) : `api_football`, `fifciv`, `sofascore`.

---

## 4. Intégration PWA & Garde-fous Anti-Données Fictives

- **`published-merge.ts`** : retourne des jeux de données publiés purs dès qu'un snapshot réel est actif (zéro mélange avec les matchs fictifs de démo), sans fabriquer d'année de fondation, d'entraîneur, d'âge, de nationalité, ni de note/radar.
- **Vues publiques connectées** : `home-dashboard.tsx`, `competition-view.tsx`, `matches-view.tsx`, `club-profile-view.tsx`, `players-hub-view.tsx`, `players-watchlist-view.tsx`, `directory-views.tsx`.
- **Transparence** : mentions explicites « Donnée indisponible » / « Indisp. » sur les passes décisives, Domicile/Extérieur détaillés, possession, clean sheets, xG, arbitres et compositions absents ; compteurs live à `0` (`live_match.enabled = false`).
- **Administration** : 13 libellés d'anomalies dans `anomalies-players-sources-audit.tsx`, validation manuelle des classements (`arbitrate_standing`) et promotion contrôlée (`promote_validated_staging`) dans `editorial-cms-panels.tsx`.

---

## 5. Vérifications, Smoke-Tests & Sécurité

### Tests automatisés
- **Collecteurs Python, rapprochement & anomalies** : `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p "test_*.py"` → **115 / 115 OK (`6.711s`)**.
- **Pipeline TypeScript / PWA (`scraper/tests/test_phase334_real_data_pipeline.mjs`)** : `npx tsx --test scraper/tests/test_phase334_real_data_pipeline.mjs` → **4 / 4 OK (`477ms`)** (couvre le filtrage `seasonVerified === true`, le rejet des classements mathématiquement incohérents et des divergences ouvertes, l'exclusion de `J5`, la préservation de `J2`, la pureté de `published-merge.ts` et l'honnêteté de `/api/public-data-status`).

### Smoke-tests live (`http://127.0.0.1:3000`, STAGING `rolpapzbszmfdhrfqkfy`)
- `GET /api/published-content` → **HTTP 200**, `ETag/304` vérifié, `cacheVersion: 3`, `clubs: 21`, `matches: 73`, `standings: 16`, `players: 6`, `scorers: 10`, `assists: 0`, `freshness.activeSources: ["10namic","gsa","afad","asec"]`, `liveMatchEnabled: false`, `autoPublishEnabled: false`.
- `GET /api/public-data-status` → **HTTP 200**, `environmentMode: "staging_supabase"`, `realPublicationActive: true`, `cacheVersion: 3`, les 6 sections (`accueil`, `matchs`, `classement`, `clubs`, `joueurs`, `statistiquesAvancees`) en statut `official_verified` (`pub=110, 73, 16, 21, 6, 10`).
- `GET /api/players?season=2026-2027` → **HTTP 200**, `count: 6`, aucune fuite d'email admin ni de référence Production.
- **7 routes publiques** (`/`, `/competition`, `/matchs`, `/clubs`, `/joueurs`, `/joueurs-a-suivre`, `/recherche`) → **HTTP 200**, sans error boundary.

### Invariants Phase 3.16B / 3.17 vérifiés (`BEGIN READ ONLY` STAGING)
- `canonicalClubs`: **21**
- `J2 ASEC–Stella (0–0, finished, validated)`: **présent et intact** (`10namic` & `asec`)
- `J5 SOL FC–ES Agboville (1–1, finished, pending)`: **non publié / protégé**
- `SOL FC` alias approuvé : **1**
- Bucket `onze-ci-media` : **`public: false`**
- Compte admin STAGING (`kiki2ways23@gmail.com`) : rôle `admin` inchangé
- Décisions éditoriales actives : `match: 77`, `player: 6`, `standing: 16`

### Verrous permanents & audit du bundle client
- `live_match.enabled = false`
- `auto_publish.enabled = false`
- `sofascore.auto_collect = false` (HTTP 403, référence manuelle uniquement)
- `api_football` : exclu et non modifié
- **Audit `.output/public`** : aucune clé `service_role`, aucun `sb_secret_*`, aucune chaîne `postgres://`. Les seules occurrences de `nbstkcvovldxjqddvrvn` / `service_role` dans le bundle client correspondent aux garde-fous explicites de rejet et au libellé d'isolation Production.

---

## 6. Verdict Final

**PHASE 3.34 VALIDÉE SUR STAGING (`rolpapzbszmfdhrfqkfy`)** : le circuit complet `sources publiques autorisées → collecte → normalisation → arbitrage humain → publication contrôlée (cacheVersion: 3) → PWA` est opérationnel, vérifié, traçable et exempt de toute donnée fabriquée. La Production (`nbstkcvovldxjqddvrvn`) est restée strictement isolée et intacte.
