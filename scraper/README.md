# ONZE CI — Socle d'ingestion & scraping Ligue 1 Ivoirienne

Socle Python modulaire et découplé dédié exclusivement à la **Ligue 1 LONACI (Côte d'Ivoire)** avec zone de staging Supabase avant toute publication en production.

## Architecture & Sources

Chaque source possède son collecteur indépendant implémentant l'interface abstraite `SportsDataProvider` (`onze_scraper/contracts.py`), ce qui permettra de remplacer ultérieurement les collecteurs par une API sportive professionnelle sans refactoriser la normalisation, la détection de divergences ni le stockage staging.

1. **`TennamicCollector`** (`https://10namic.ci/competitions/ligue-1`) : résultats, calendrier par journée et classement général (HTML SSR Next.js, pas de Playwright requis).
2. **`AfadCollector`** (`https://afad.ci/` & `https://afad.ci/equipe/`) : classement SportsPress et effectif **AFAD Plateau uniquement**.
   - **Garde-fou strict** : refuse d'importer tout effectif ou joueur issu d'une page `/club/<autre-club>/` ou portant la mention d'un autre club sur `afad.ci`.
3. **`ClubSitesCollector`** : adaptateur configurable par club officiel pour collecter exclusivement l'effectif et le profil du club concerné.
4. **`ApiFootballControlCollector`** : source secondaire **non prioritaire** (`SourcePriority.SECONDARY_CONTROL_API`) servant uniquement de contrôle croisé via `APIFOOTBALL_API_KEY`.

## Règles de fiabilité & Staging Supabase

- Les données brutes sont enregistrées **avant** normalisation dans `ingest_raw_snapshots` (`source`, `url`, `collected_at`, `season`, `content_hash`).
- Les entités normalisées vont uniquement dans les tables `ingest_staging_*` (`validation_status` : `pending`, `validated`, `divergent`, `rejected`, `promoted`).
- **Aucune invention** : les valeurs absentes ou `-` restent `null` (`None`).
- **Dédoublonnage & historique** : `dedupe_key` + `payload_hash` permettent d'ignorer les doublons identiques et d'archiver l'historique (`previous_version_id`, `is_current=false`, `superseded_at`) lors d'une mise à jour.
- **Divergences inter-sources** : toute contradiction détectée alimente `ingest_discrepancies` (`blocks_publication=true`) et passe les lignes concernées en statut `divergent`. `can_publish_to_production()` interdit toute auto-publication.
- **Respect des sites** : vérification `robots.txt`, limitation de fréquence par domaine (`ONZE_SCRAPER_MIN_DELAY_SECONDS`), retries exponentiels sur `429`/`5xx`, aucun contournement de protection.
- **Périmètre protégé** : ne modifie ni `"sync-ligue1"` V6 ni l'interface/DA ONZE CI.

## Exécution locale & tests

```bash
# Installer les dépendances complètes (BeautifulSoup4, Scrapy, httpx, pydantic, supabase)
pip install -r scraper/requirements.txt

# Lancer les tests HTML (doublons, garde-fou AFAD, divergences, retries)
PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -v

# Exécuter un dry-run complet sans toucher à Supabase
PYTHONPATH=scraper python3 -m onze_scraper.pipeline --season 2025-2026 --dry-run
```
