# ONZE CI — Phase 3.33 : Activation persistante du back-office, des médias et de la publication sur Supabase STAGING

- **Date d'exécution** : 2026-12-23
- **Dépôt** : `futuristic77/ONZE-CI-V1` (aucun répertoire `.git` présent dans le workspace)
- **Environnement cible exclusif** : Supabase STAGING (`rolpapzbszmfdhrfqkfy`)
- **Environnement strictement interdit** : Supabase Production (`nbstkcvovldxjqddvrvn`) — aucune connexion, aucune requête, aucune migration, aucun fallback
- **Verdict final** : **`TERMINÉ — MÉDIAS ET PUBLICATION PERSISTANTS SUR STAGING`**

---

## 1. État initial STAGING vérifié (lecture seule)

Avant les tests d'intégration distants, le contrôle PostgreSQL en mode `BEGIN READ ONLY` sur `rolpapzbszmfdhrfqkfy` a confirmé l'intégrité complète des phases antérieures :
- **Tables publiques existantes + Phase 3.33** : 20 tables dans le schéma `public`, toutes avec **RLS activée (`rowsecurity = true`)**.
- **Invariants de données conservés** :
  - `ingest_staging_matches` (`is_current = true`) : **80** matchs actifs.
  - `admin_club_identities` : **21** clubs canoniques.
  - `admin_club_aliases` : **1** alias actif.
  - Matchs invariants `J2` (`0-0`, `finished`, `validated`) et `J5` (`1-1`, `finished`, `pending`) : **intacts** (`j2_ok >= 1`, `j5_ok >= 2`).
  - `auth.users` : **1** utilisateur ; `app_metadata.role = 'admin'` : **1** administrateur.
- **Verrous de sûreté maintenus** : `live_match.enabled = false`, `auto_publish.enabled = false`, `sofascore.auto_collect = false`, `api_football` exclu.

---

## 2. Migrations additives & objets créés sur STAGING (`rolpapzbszmfdhrfqkfy`)

- **Migration additive** : `supabase/migrations/20261223000000_phase333_editorial_media_publication_staging.sql` (exécutée en transaction sur STAGING uniquement, avec script rollback associé dans `supabase/proposals/20261223000000_phase333_editorial_media_publication_rollback.sql`).
- **Tables créées (6 tables RLS-activées)** :
  1. `public.admin_media_assets` (métadonnées médias, chemin Storage, `visibility` `draft`/`public`, `publication_status`, chaîne de remplacement `replaces_asset_id`, `archived`, SHA-256, recadrage).
  2. `public.admin_publication_batches` (historique des lots publiés, statuts, tags invalidés, référence rollback).
  3. `public.admin_source_registry` (registre multi-sources avec contraintes alignées sur `html_scraper`, `manual_reference`, `api_control`, `club_site`, `authorized_robots`, `pending_authorization`, `blocked_fail_closed`, `excluded`).
  4. `public.admin_editorial_settings` (paramètres persistés + colonnes de verrouillage sécurité).
  5. `public.admin_editorial_state` (état éditorial de travail : brouillons clubs, joueurs, matchs, classements, stats, audit).
  6. `public.public_published_snapshot` (projection dédiée contenant **uniquement** les entités et médias explicitement publiés).
- **Bucket Storage créé** : `onze-ci-media` (`public: false`, limite `5242880` octets / 5 Mo, MIME autorisés `image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`).

---

## 3. Politiques RLS & sécurité Storage

- **31 politiques RLS vérifiées** sur les tables `admin_*`, `public_published_snapshot` et `storage.objects` (`onze-ci-media`).
- **Contrôle d'accès administrateur** : exclusivement via `public.is_onze_admin()` lisant `app_metadata.role = 'admin'` côté serveur (jamais via un indicateur client).
- **Isolation stricte brouillons vs publiés** :
  - `anon` / `authenticated` non-admin : aucun droit de lecture ni d'écriture sur `admin_editorial_state`, `admin_editorial_settings`, `admin_publication_batches`, `admin_source_registry` ni sur les brouillons de `admin_media_assets`.
  - Lecture publique (`/api/published-content`) : interroge exclusivement `public_published_snapshot` avec `STAGING_SUPABASE_PUBLISHABLE_KEY`.
  - Storage privé `onze-ci-media` : préfixe `draft/...` inaccessible en lecture anonyme ou via clé publique ; promotion par copie vers `public/...` uniquement lors de la publication explicite ; rétrogradation (`public/...` -> `draft/...`) lors d'un archivage ou d'un rollback.

---

## 4. API & authentification serveur

- **Routes activées sur STAGING via `resolveActivatedStagingRuntimeEnv()` et `src/lib/server/staging-editorial-adapter.ts`** :
  - `GET / POST /api/admin/governance`
  - `POST / DELETE /api/admin/media`
  - `GET /api/media/$assetId`
  - `GET /api/published-content`
- **Tests d'authentification exécutés contre le serveur en direct (`http://127.0.0.1:3000`)** :
  - `GET /api/admin/governance` sans jeton : **HTTP 401**.
  - `GET /api/admin/governance` avec jeton forgé : **HTTP 401**.
  - `POST /api/admin/media` sans jeton : **HTTP 401**.
  - `DELETE /api/admin/media` sans jeton : **HTTP 401**.
  - `GET /api/admin/governance` avec jeton STAGING Admin réel (`app_metadata.role = 'admin'`) : **HTTP 200**, `environmentMode = "staging_supabase"`, 80 matchs, 21 clubs, registre multi-sources complet.

---

## 5. Tests réels des médias sur STAGING Storage (`onze-ci-media`)

Tous les scénarios ont été exécutés en conditions réelles sur `rolpapzbszmfdhrfqkfy` :
1. **Rejet MIME / octets magiques** : fichier `.png` contenant du HTML (`<html><script>...</script></html>`) rejeté (**HTTP 400**).
2. **Assainissement SVG** : SVG contenant `<script>alert(1)</script>` rejeté (**HTTP 400**).
3. **Upload PNG valide en brouillon (`draft`)** : accepté (**HTTP 201**), stocké sous `draft/club/asec-mimosas/...png` dans le bucket `onze-ci-media`.
4. **Upload SVG propre en brouillon (`draft`)** : accepté (**HTTP 201**), stocké sous `draft/club/asec-mimosas/...svg`.
5. **Isolation des brouillons** :
   - `GET /api/media/<pngId>` sans session : **HTTP 403**.
   - `GET /api/media/<pngId>` avec jeton admin : **HTTP 200**, octets PNG valides, en-tête `x-content-type-options: nosniff`.
   - `GET /api/published-content` : n'expose aucun brouillon avant publication.
   - Accès direct REST Storage (`authenticated/onze-ci-media/draft/...`) et PostgREST (`admin_media_assets`) avec `STAGING_SUPABASE_PUBLISHABLE_KEY` : bloqués / 0 ligne exposée.
6. **Persistance après rechargement** : `GET /api/admin/governance` retrouve bien les médias enregistrés dans PostgreSQL STAGING (`admin_media_assets`).

---

## 6. Tests de publication, cache, `ETag` / `304`, archivage et rollback

1. **Modification éditoriale en attente** : mise à jour club (`upsert_club` sur `asec-mimosas` en `ready_to_publish`) persistée dans `admin_editorial_state`.
2. **Simulation prépublication** : `simulate_publication` réussit avec les **10 contrôles de la checklist** validés (`canPublish = true`).
3. **Confirmation explicite requise** : `publish_to_onze_ci` avec `confirmed: false` rejeté (**HTTP 400**).
4. **Publication STAGING (`confirmed: true`)** : **HTTP 200**, création du lot dans `admin_publication_batches`, promotion des objets Storage `draft/...` -> `public/...`, mise à jour de `public_published_snapshot`.
5. **Cache & `ETag` / `304`** :
   - `GET /api/published-content` retourne **HTTP 200** avec `ETag: "onze-pub-v2"` et les médias/données publiés.
   - `GET /api/published-content` avec `If-None-Match: "onze-pub-v2"` retourne **HTTP 304 Not Modified**.
   - `GET /api/media/<pngId>?v=1` anonyme retourne **HTTP 200** (`x-content-type-options: nosniff`).
   - `GET /api/media/<svgId>?v=1` anonyme retourne **HTTP 200** (`x-content-type-options: nosniff`, `Content-Security-Policy` avec directive `sandbox`).
6. **Archivage & nettoyage des références obsolètes** : `DELETE /api/admin/media` archive le SVG (`archived: true`), renvoie **HTTP 404** sur `/api/media/<svgId>`, et retire automatiquement la référence de `public_published_snapshot`.
7. **Rollback** : `rollback_publication` (`confirmed: true`) rétablit l'état précédent et rétrograde l'objet Storage vers `draft/...` (`GET /api/media/<pngId>` anonyme repasse à **HTTP 403**).

---

## 7. Propagation globale PWA & suites de tests automatisés

- **Couverture PWA** : `src/lib/published-merge.ts`, `PublishedOverlayProvider`, `ClubCrestBadge`, `PlayerPortraitWithRating`, `ClubSquadList`, `HomeDashboard`, `ClubProfileView`, `PlayerProfileView`, `PlayersHubView`, `PlayersWatchlistView`, `MatchesView`, `CompetitionView`, `DirectoryViews`, et stratégie Workbox `NetworkFirst` (`/api/published-content`, `/api/media/*`) dans `vite.config.ts`.
- **Console médias (`/administration`)** : prévisualisation sécurisée des brouillons via `AuthorizedDraftPreview` (requête authentifiée -> `blob:` URL), onglets `Actifs` / `Historique archivé`, et confirmation explicite en 2 étapes pour la publication.
- **Vérifications exécutées après corrections finales** :
  - `tsc --noEmit && node scripts/lint-security-boundaries.mjs` : **0 erreur, 0 violation**.
  - Tests unitaires Node (`node --experimental-strip-types --test scraper/tests/*.mjs`) : **58 / 58 réussis** (`test_phase333_staging_persistence.mjs`, `test_phase332_media_and_publication.mjs`, et suites antérieures).
  - Tests unitaires Python (`PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p 'test_*.py'`) : **113 / 113 réussis**.
  - Routes SSR publiques et manifests (`/`, `/clubs`, `/clubs/asec-mimosas`, `/joueurs`, `/matchs`, `/competition`, `/administration`, `/manifest.webmanifest`) : **toutes HTTP 200**.

---

## 8. Contrôles de non-fuite de secrets

- **`npm run build`** exécuté avec succès (`.output/public` et `.output/server` générés).
- **Scan complet des artefacts générés (69 fichiers dans `.output/`)** : **0 occurrence** de `STAGING_PG_DSN`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_ADMIN_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY` ou `ONZE_INTERNAL_COLLECTOR_TOKEN`.
- **Routes SSR & API** : 0 fuite de clé secrète, mot de passe ou chaîne de connexion PostgreSQL dans les réponses HTML ou JSON.

---

## 9. Nettoyage des données de test & vérification finale post-nettoyage

Seuls les artefacts temporaires créés durant les tests E2E Phase 3.33 ont été supprimés de STAGING (`onze-ci-media` objets de test, `admin_media_assets`, `admin_publication_batches`, `admin_source_registry` temporaire, remise à l'état baseline des lignes `default` de `admin_editorial_state` et `public_published_snapshot`), en conservant intactes toutes les structures, politiques RLS et données antérieures :

- `ingest_staging_matches` (`is_current = true`) : **80**
- `admin_club_identities` : **21**
- `admin_club_aliases` : **1**
- `auth.users` : **1** (`admin` : **1**)
- Invariants `J2` (`0-0`, `finished`, `validated`) et `J5` (`1-1`, `finished`, `pending`) : **préservés**
- Tables publiques avec RLS désactivée : **0**
- `admin_media_assets` : **0** · `admin_publication_batches` : **0** · Objets Storage `onze-ci-media` : **0**

---

## 10. Verdict final

**`TERMINÉ — MÉDIAS ET PUBLICATION PERSISTANTS SUR STAGING`**
