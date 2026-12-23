# ONZE CI — PHASE 3.31
## Activation opérationnelle des collecteurs gratuits et préparation des données sportives réelles

- **Date d'exécution** : 2026-12-23
- **Dépôt cible** : `futuristic77/ONZE-CI-V1`
- **Budget données sportives** : **0 FCFA** (sources publiques gratuites exclusivement)
- **Périmètre Supabase autorisé** : STAGING isolé `rolpapzbszmfdhrfqkfy`
- **Production** : `nbstkcvovldxjqddvrvn` — **strictement exclue (zéro contact, zéro lecture, zéro écriture, zéro fallback)**
- **API-Football** : **totalement exclue (aucune inspection, modification, exécution ou consommation de quota)**

---

## A. Audit initial et cartographie des 134 entités bloquées

À l'ouverture de la Phase 3.31, le manifeste STAGING de prépublication (`docs/manifests/prepublication-staging-2026-2027.json`) recensait **139 entités canoniques évaluées** sur la saison `2026-2027` (`5` éligibles à la simulation et **`134` bloquées**), exportées et catégorisées dans `docs/manifests/phase-3.31-blocked-entities-134.json` :

| Catégorie principale de blocage | Effectif | Détail réel et condition de déblocage |
| --- | :---: | --- |
| `1_en_attente_arbitrage_humain` (`NOT_VALIDATED_PENDING`) | **101** (113 multi-label) | Enregistrements normalisés (`season_status="verified"`) nécessitant une confirmation humaine explicite dans `/administration`. |
| `3_alias_ou_identite_club_a_approuver` (`PENDING_CLUB_ALIAS` + `NOT_VALIDATED_PENDING`) | **12** | Entités liées à `sol-fc` bloquées tant que l'alias `Stars Olympic Football Club d'Abobo` reste au statut `proposed`. |
| `5_donnee_rejetee_ou_en_quarantaine` (`REJECTED_STATUS` + `QUARANTINED_RECORD` + `SEASON_CONFLICTING`) | **21** | 21 fiches joueurs AFAD des saisons archivées `2024-2025` / `2025-2026` maintenues en quarantaine (aucune réintégration automatique). |
| **Total entités bloquées / éligibles** | **134 / 5** | Invariants Phase 3.16B/3.17 intacts (`J2` 0–0 validé, `J5` 1–1 en attente, `21` clubs canoniques). |

---

## B. Priorisation des sources gratuites (0 FCFA)

| Source | Portée sportive gratuite | Statut `robots.txt` / légalité | Rôle opérationnel retenu |
| --- | --- | --- | --- |
| `10namic` (`https://10namic.ci/competitions/ligue-1`) | Calendrier, scores finaux J1–J10, classement Ligue 1, horaires RSC ISO | Autorisé (`robots_allowed=true`, HTTP `200`) | **Source ligue principale gratuite** (poids autorité `0.90` pour matchs/classement). |
| `afad` (`https://afad.ci/`, `/equipe/`) | Classement Ligue 1, résultats club datés FR, effectif AFAD Plateau | Autorisé (`robots_allowed=true`, HTTP `200`) | **Source secondaire gratuite** et source prioritaire pour l'effectif AFAD (`0.95` effectif AFAD, `0.80` ligue). |
| `asec` (`https://www.asec.ci/season/*`) | Classement (`verified`), résultats (`inferred`), effectif (`unknown`) | Autorisé (`robots_allowed=true`, HTTP `200`) | **Source secondaire gratuite** avec marquage strict de provenance saisonnière. |
| Sites officiels clubs (`ClubSitesCollector`) | Fiches clubs & effectifs officiels configurés | Vérifié par domaine | Collecteur prêt à activer par URL vérifiée sans dérive inter-clubs. |
| `fifciv` (`https://www.fifciv.com/`) | Refus HTTP `403` / `/robots.txt` HTTP `500` | **Fail-closed strict** | Maintenu hors ligne sans aucun contournement ni scraping illégal. |
| `api_football` | Payant / hors périmètre | **Exclu** | Jamais inspecté, appelé ni activé dans `build_operational_free_providers()`. |

---

## C. Durcissement des collecteurs et provenance des données

- **Transport HTTP résilient (`scraper/onze_scraper/http_client.py`)** :
  - Ajout de `RetryConfig` (jusqu'à 3 tentatives, backoff exponentiel borné, support `Retry-After`), journalisation des erreurs transitoires (`retryable=True`), extraction `Last-Modified` (`extract_http_published_at`), suivi de `attempts` et `duration_ms`, et maintien strict du mode **fail-closed** sur `robots.txt` / HTTP `403`.
- **Métadonnées de provenance réelles (`contracts.py`, `collectors/base.py`, `tennamic.py`, `afad.py`, `asec.py`, `club_sites.py`)** :
  - Ajout de `source_published_at`, `last_verified_at` et `stale_after_seconds` sans jamais inventer de date absente (`source_published_at = null` lorsque HTTP/meta ne la fournissent pas).
  - Propagation de `x-onze-attempts`, `x-onze-duration-ms` et `x-onze-source-published-at` dans les captures brutes `RawSnapshot` et dans `SourceCollectionOutcome`.

---

## D. Cadence adaptative, désactivation honnête du live, fraîcheur et alertes

Implémenté dans `scraper/onze_scraper/scheduler.py` :

1. **Cadences adaptatives par périmètre (`DEFAULT_CADENCE_POLICIES`)** :
   - `live_match` : **`enabled = false`**, `supports_live_feed = false`, `mode = "disabled_no_realtime_source"` — désactivé honnêtement car aucune source gratuite n'offre de suivi minute-par-minute fiable pour la Ligue 1 ivoirienne.
   - `calendar` : 6 h hors journée / 1 h en fenêtre de journée (`stale_after = 24 h`).
   - `results` : 4 h hors journée / 15 min les jours de match (`stale_after = 6 h`).
   - `standings` : 6 h hors journée / 30 min après rencontres (`stale_after = 12 h`).
   - `players_stats` : 24 h / 12 h (`stale_after = 48 h`).
2. **Détection de fraîcheur et verrou `STALE_DATA` (`evaluate_record_freshness`, `prevalidation.py`)** :
   - États calculés : `fresh`, `aging`, `stale`, `unknown`. Un enregistrement dépassant `stale_after_seconds` est bloqué avant publication par le motif structuré `STALE_DATA` avec condition de déblocage explicite.
3. **Déduplication par cooldown & alertes d'échecs prolongés (`AdaptiveRefreshScheduler`)** :
   - Cooldown empêchant les exécutions redondantes rapprochées tout en conservant `last_success_at` et `consecutive_failures`. Au-delà du seuil (3 échecs consécutifs par défaut), une alerte `SourceFailureAlert` est émise dans les journaux `ingest_runs.metadata` et résorbée dès le premier succès complet.

---

## E. Réconciliation multi-sources et politique d'autorité explicite

Implémenté dans `scraper/onze_scraper/reconciliation.py` et `scraper/onze_scraper/editorial_decisions.py` :

- **Hiérarchie explicite (jamais « la source la plus récente gagne »)** :
  1. `human_arbitration` (`1.00`) — **l'arbitrage humain reste toujours souverain et irréfragable automatiquement** (`J2` 0–0 `DEC-316B` et décisions `DEC-ADMIN-*`).
  2. `official_club_site` (`0.95` pour fiche club/effectif de son propre club), `afad` (`0.95` pour l'effectif AFAD), `asec` (`0.95` pour l'effectif ASEC).
  3. `10namic` (`0.90` pour matchs/résultats/classement Ligue 1).
  4. `afad` / `asec` (`0.80` sur les données ligue générales).
  5. `fifciv` (`0.00` — hors ligne fail-closed).
- Lors d'un désaccord entre deux sources (ex. `afad` plus récente vs `10namic`), `recommend_authority_source(...)` écrit un avis structuré `authority_advisory` (`rule = "authority_hierarchy_advisory_never_newest_wins"`, `auto_resolved = false`, `requires_human_arbitration = true`) dans `ingest_discrepancies.resolution_notes`, sans jamais auto-valider ni écraser les scores existants.

---

## F. Interface publique et transparence stricte des données

- **Système canonique des 5 statuts (`src/lib/data-status.ts`, `src/components/data-status-notice.tsx`)** :
  1. `official_verified` → **`Donnée officielle vérifiée`**
  2. `external_unconfirmed` → **`Donnée issue d'une source externe non encore confirmée`**
  3. `historical` → **`Donnée historique`**
  4. `demo` → **`Donnée de démonstration`**
  5. `unavailable` → **`Donnée indisponible`**
- **Endpoint public de transparence (`GET /api/public-data-status`)** : lit la gouvernance STAGING sans exposer aucune donnée non validée ni secret et confirme `realPublicationActive: false`.
- **Séparation démonstration / validées sur toutes les vues publiques** (`home-dashboard.tsx`, `matches-view.tsx`, `competition-view.tsx`, `club-profile-view.tsx`, `directory-views.tsx`, `players-hub-view.tsx`, `player-profile-view.tsx`, `players-watchlist-view.tsx`) : bandeau sobre (`DataStatusNotice`, sans `rounded-full` ni `border-l-4`) affichant l'état exact de chaque section et marquant `Donnée indisponible` pour les statistiques gratuites inexistantes (passes décisives, possession, xG) sans aucune estimation fictive.

---

## G. Enrichissement du back-office `/administration` (5 centres)

Tous les centres ont été enrichis dans `src/lib/admin-types.ts`, `src/lib/server/governance/*`, `src/lib/server/python-scraper-bridge.ts`, `src/components/admin/admin-workspace.tsx`, `anomalies-players-sources-audit.tsx` et `arbitration-matches-panel.tsx` :

1. **Collecteurs** : lancement du pipeline gratuit (`--operational --prevalidate`, sans API-Football) avec état par source, tentatives/retries et cadence configurée.
2. **Surveillance des sources** : tableau **CADENCE ADAPTATIVE & FRAÎCHEUR** (affichant explicitement `live_match` désactivé), bannière d'alertes d'échecs prolongés, `lastSuccessAt`, `consecutiveFailures`, `retryCount`, `freshnessStatus` et poids d'autorité.
3. **Prévalidation** : motifs de blocage enrichis d'une **Condition de déblocage** exploitable par l'administrateur pour lever chacun des blocages (alias `sol-fc`, arbitrage humain, rafraîchissement `STALE_DATA`, etc.).
4. **Divergences** : affichage de la recommandation **Politique d'autorité** sur les matchs divergents (source recommandée, poids comparés, rappel qu'aucune résolution automatique n'a été appliquée).
5. **Publication (simulation)** : encart **CENTRE DE PUBLICATION** affichant les entités éligibles vs bloquées, le mode strict `Simulation uniquement` et l'absence totale d'écriture Production.

---

## H. Suite de tests automatisés complète

| Suite | Commande exécutée | Résultat |
| --- | --- | --- |
| Compilation Python | `python3 -m compileall -q scraper/onze_scraper` | **OK** |
| Tests unitaires Python | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p "test_*.py" -v` | **107 / 107 OK** (dont 7 nouveaux tests Phase 3.31 dans `test_phase331_operational_collectors.py`) |
| Tests Node / TypeScript | `node --experimental-strip-types --test scraper/tests/*.mjs` | **49 / 49 OK** (dont 6 nouveaux tests Phase 3.31 dans `test_phase331_governance_and_public.mjs`) |
| Typage & sécurité | `npx tsc --noEmit && node scripts/lint-security-boundaries.mjs` (`lint_applet`) | **0 erreur, 0 violation** |
| Build & compilation applet | `compile_applet` + `npm run build` | **Succès** (Client + SSR + Nitro + PWA SW) |
| Scan des bundles client | Inspection des **20** fichiers `.output/public/assets/*.js` | **0 fuite de secret, 0 JWT/DSN/clé `sb_secret_` réel** |

---

## I. Exécution opérationnelle et vérification STAGING

1. **Collecte opérationnelle gratuite réelle en simulation (`--dry-run --operational --prevalidate --season 2026-2027`)** sur les sources publiques en direct (`10namic`, `afad`, `asec`) :
   - `10namic` : HTTP `200`, `robots_allowed = true`, `112` enregistrements collectés (`112` `verified`), fraîcheur `fresh`, `0` retry.
   - `afad` : HTTP `200`, `robots_allowed = true`, `59` enregistrements (`38` `verified`, `21` joueurs archivés maintenus `conflicting`/`rejected`), fraîcheur `fresh`, `0` retry.
   - `asec` : HTTP `200`, `robots_allowed = true`, `77` enregistrements (`34` classement `verified`, `9` résultats `inferred`, `34` effectif `unknown`), fraîcheur `fresh`, `0` retry.
   - **Total simulation en direct** : **`248`** enregistrements collectés, **`175`** entités canoniques évaluées (`2` éligibles, `173` bloquées dont `142` `NOT_VALIDATED_PENDING`, `21` `REJECTED_STATUS`/`SEASON_CONFLICTING`, `34` `SEASON_UNKNOWN`, `2` `SEASON_INFERRED_UNCONFIRMED`, `10` `OPEN_DISCREPANCY`), **`20`** divergences détectées avec avis d'autorité sans auto-résolution, **`0`** erreur de stockage, `cadence_summary.policies.live_match.enabled = false`, `real_publication_executed = false`.
2. **Contrôle d'écriture directe STAGING CLI (`--write --confirm-isolated-staging`)** :
   - Dans le sous-shell CLI isolé post-compaction, les secrets d'injection `STAGING_SUPABASE_*` ne sont pas exportés vers bash (`os.environ` ne contient aucun secret Supabase) afin de ne pas exposer de clés privilégiées au shell ; aucune écriture directe non authentifiée n'a donc été forcée ni simulée.
   - En revanche, le serveur applicatif actif sur le port `3000` (doté des accès STAGING `rolpapzbszmfdhrfqkfy` en mémoire) confirme en direct l'état intact de STAGING via `GET /api/public-data-status` et `GET /api/players?season=2026-2027` :
     - `environmentMode: "staging_supabase"`, `realPublicationActive: false`.
     - **`21`** clubs canoniques, **`2`** matchs validés (`J2` 0–0 `finished` `validated` et `J1` préservés), **`78`** matchs en attente/bloqués (dont `J5` 1–1 `pending`), **`0`** joueur exposé publiquement (`quarantinedExcluded: true`), **`6`** classements validés en gouvernance.
3. **Vérification des routes HTTP & PWA (port `3000`)** :
   - `/` (`200`, bandeau `Donnée de démonstration` présent), `/matchs` (`200`), `/competition` (`200`), `/clubs` (`200`), `/joueurs` (`200`), `/administration` (`200`), `/api/public-data-status` (`200`), `/api/players?season=2026-2027` (`200`), `/api/admin/governance` sans jeton (`401` fail-closed), `/manifest.webmanifest` (`200`).

---

## J. Statut Git (compte rendu honnête)

- Vérification système (`test -d .git`) : **`NO_GIT_DIR`** — aucun dépôt Git (`.git`) n'est présent dans `/app/applet`.
- Conformément aux règles de transparence, aucune initialisation `git init` ni aucun commit fictif n'ont été créés.

---

## K. Actions humaines restantes dans `/administration`

1. Se connecter sur `/administration` avec le compte administrateur STAGING afin d'arbitrer l'alias proposé `Stars Olympic Football Club d'Abobo` → `sol-fc` (lève les **12** blocages `PENDING_CLUB_ALIAS`).
2. Valider ou rejeter manuellement les rencontres `pending` (dont `J5 SOL FC – ES Agboville`) et les **10** divergences multi-sources ouvertes en s'appuyant sur l'avis `Politique d'autorité`.
3. Décider ultérieurement, dans une phase dédiée de mise en production contrôlée, de l'activation du basculement de publication réelle lorsque le quota d'entités vérifiées sera jugé suffisant.

---

## L. Verdict final

**`OPÉRATIONNEL SUR COLLECTEURS GRATUITS (0 FCFA) — PRÊT POUR ARBITRAGE STAGING, SIMULATION VALIDÉE (0 CONTACT PRODUCTION, 0 API-FOOTBALL)`**
