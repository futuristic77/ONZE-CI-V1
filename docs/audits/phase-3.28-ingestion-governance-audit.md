# ONZE CI — PHASE 3.28
# AUDIT GLOBAL, FIABILISATION ET VALIDATION DE LA CHAÎNE DE COLLECTE, NORMALISATION ET GOUVERNANCE DES DONNÉES

Date d'exécution : 2026-12-21  
Dépôt cible : `futuristic77/ONZE-CI-V1`  
Projet Supabase STAGING autorisé : `rolpapzbszmfdhrfqkfy`  
Projet Supabase Production interdit : `nbstkcvovldxjqddvrvn`

---

## 1. Périmètre, environnement et règles d'isolation vérifiées

L'intervention Phase 3.28 a porté sur l'ensemble de la chaîne d'ingestion Python (`scraper/onze_scraper/`), les mécanismes de normalisation canonique et de réconciliation, la préservation des décisions éditoriales, la télémétrie et l'observabilité du back-office `/administration` (`src/lib/server/governance/`, `src/components/admin/`), ainsi que les tests automatisés et la compilation complète.

Contrôles d'isolation respectés sur toute la session :

- **Zéro contact avec la Production (`nbstkcvovldxjqddvrvn`)** : aucune requête HTTP, DSN ou clé Production n'a été utilisée ; `lint-security-boundaries.mjs` et les tests Node confirment le refus immédiat (`403`) de tout JWT ou URL Production.
- **Aucune modification de l'Edge Function `sync-ligue1` V6** ni des tables publiques de Production.
- **Aucune migration SQL ajoutée** : toutes les améliorations côté back-office exploitent exclusivement les tables `ingest_*` et `admin_*` déjà déployées en STAGING.
- **Secrets préservés** : aucune valeur sensible (DSN, clé `service_role`, mot de passe administrateur ou jeton interne collecteur) n'a été affichée, écrite sur disque ni embarquée dans les bundles navigateurs.

---

## 2. Architecture réelle de la chaîne de collecte, normalisation et gouvernance

Cartographie vérifiée des modules principaux :

| Couche | Modules inspectés et/ou durcis | Rôle principal |
| --- | --- | --- |
| Contrats & HTTP | `scraper/onze_scraper/contracts.py`, `http_client.py` | Contrats typés, `SourceCollectionOutcome`, `RobotsPolicyChecker` fail-closed, limitation de débit et décodage multi-encodages |
| Collecteurs Ligue 1 | `collectors/tennamic.py`, `afad.py`, `asec.py`, `api_football.py`, `club_sites.py` | Extraction HTML/JSON, garde-fous d'appartenance club, vérification de saison et détection de dérive DOM |
| Normalisation & Qualité | `canonical.py`, `validation.py`, `anomalies.py` | Identités canoniques (21 clubs), alias dynamiques sans auto-fusion, contrôles arithmétiques et 9 catégories d'anomalies |
| Réconciliation & Décisions | `reconciliation.py`, `editorial_decisions.py` | Déduplication, comparaisons multi-critères, verrous anti-réouverture et chargement dynamique PostgREST |
| Orchestration & Staging | `pipeline.py`, `storage/supabase_staging.py`, `verify_staging_rest_e2e.py` | Isolation par collecteur, verrou local `fcntl`, rotation `is_current` par `ingest_stage_record` et journal `ingest_runs.metadata` |
| Back-Office & API | `src/lib/admin-types.ts`, `src/lib/server/governance/{repository,staging-repository,governance-service}.ts`, `src/components/admin/{admin-workspace,anomalies-players-sources-audit}.tsx`, `src/routes/api.players.ts`, `src/routes/api.admin.governance.ts` | Supervision STAGING réelle, quarantaine joueurs publique, authentification `app_metadata.role = 'admin'` |

---

## 3. État initial exact de Supabase STAGING (lecture seule avant intervention)

Mesures relevées en lecture seule sur `rolpapzbszmfdhrfqkfy` avant toute exécution :

- `ingest_runs` : **4** exécutions (`835d2749` `editorial_arbitration:3.16b` `completed`, `627d43cd` `editorial_arbitration:3.14b` `completed`, `de1e98d1` `10namic,afad` `completed_with_warnings`, `d577133b` `10namic,afad` `completed_with_warnings`)
- `ingest_raw_snapshots` : **6** captures brutes
- `ingest_staging_clubs` : **27** lignes
- `ingest_staging_players` : **61** versions au total (**27** actives `is_current = true` sur `2026-2027`)
- `ingest_staging_matches` : **171** versions au total (**80** actives `is_current = true` sur `2026-2027`)
- `ingest_staging_standings` : **33** versions au total (**26** actives `is_current = true` sur `2026-2027`)
- `ingest_discrepancies` : **4** enregistrements au total, **0** ouvert (`resolution_status = open`)
- `ingest_error_logs` : **20** entrées historisées
- `admin_club_identities` : **21** clubs canoniques
- `admin_club_aliases` : **1** alias dynamique (`6fc68d3e...`, `Stars Olympic Football Club d'Abobo` → `sol-fc`, `validation_status = "proposed"`)
- `admin_editorial_decisions` : **0** ligne dynamique
- `admin_anomaly_proposals` : **0** ligne
- `admin_audit_logs` : **6** entrées
- `admin_club_alias_history` : **4** entrées
- Invariants protégés :
  - `J2` (`match:2026-2027:j2:asec-mimosas-vs-stella-club`) : ligne active `10namic` à `0–0`, `finished`, `validated`
  - `J5` (`match:2026-2027:j5:sol-fc-vs-es-agboville`) : ligne active `10namic` à `1–1`, `finished`, `pending`

---

## 4. Audit live des sources externes (mesures Étape B)

Contrôles directs exécutés de manière polie (respect strict de `robots.txt` et délais entre requêtes) :

| Source | Endpoint(s) vérifié(s) | HTTP / Robots | Latence & Volume | Données extraites & statut saison | Diagnostic |
| --- | --- | --- | --- | --- | --- |
| `10namic` | `https://10namic.ci/competitions/ligue-1` | HTTP `200`, robots autorisé | `502.1 ms`, `243 028 B` | `16` classements, `16` clubs, `80` matchs (`77` terminés), `detected_season = "2026-2027"`, `season_verification_status = "verified"`, `0` erreur | **OPÉRATIONNELLE** |
| `afad` | `https://afad.ci/classement/classement-ligue1/` + `https://afad.ci/equipe/` | HTTP `200`, robots autorisé | `1982.7 ms`, `147 799 B` + `222 261 B` | `16` classements, `16` clubs, `27` joueurs (`27` appartenance AFAD vérifiée, **`6` `season_verified = True`** et **`21` sans étiquette saison explicite**) | **OPÉRATIONNELLE AVEC LIMITES** |
| `asec` | `/season/ranking`, `/season/results`, `/season/team` | HTTP `200`, robots autorisé | `3628.4 ms`, `80 878 B` / `132 419 B` / `94 504 B` | `16` classements (`season_verified = True`), `10` matchs Ligue 1 (`SeasonUnverified`), `34` joueurs (`34` appartenance vérifiée, **`0` `season_verified`**) | **OPÉRATIONNELLE AVEC LIMITES** |
| `fifciv` | `https://www.fifciv.com/robots.txt` | HTTP `500` (`RobotsHTTP500`) | Quarantaine fail-closed | `0` enregistrement collecté, jamais contourné | **INDISPONIBLE** |
| `api_football` | `https://v3.football.api-sports.io` | Non appelée (`ApiKeyNotConfigured`) | — | Clé `APIFOOTBALL_API_KEY` absente de l'environnement | **NON TESTÉE** |
| `fc-san-pedro` / `sol-fc` | `ClubSitesCollector` | Aucune URL officielle configurée | — | Aucun site officiel configuré dans l'environnement | **NON TESTÉE** |

---

## 5. Diagnostic HTTP, encodage, robots.txt et isolation par source

Améliorations implémentées dans `http_client.py` et `pipeline.py` :

1. **Décodage HTTP sensible au charset (`decode_response_bytes`)** :
   - Inspecte d'abord le paramètre `charset=...` de l'en-tête HTTP `Content-Type`, puis les balises HTML `<meta charset=...>` / `<meta http-equiv="Content-Type" content="...charset=...">`, puis tente UTF-8 strict et bascule en dernier recours sur `cp1252` (couvrant Windows-1252 / ISO-8859-1 pour les accents français ivoiriens) sans caractère de corruption silencieux.
   - Branché aussi bien sur `PoliteHttpClient._default_transport` que sur `RobotsPolicyChecker._fetch_robots_txt`.
2. **Isolation stricte par collecteur (`Ligue1IngestionPipeline._collect_isolated`)** :
   - Chaque provider s'exécute désormais dans un bloc `try/except` isolé avec chronométrage réel.
   - Une exception DOM ou réseau inattendue sur un collecteur génère un `CollectionBundle` de repli contenant un `ErrorLogRecord(stage="collect", error_type="Collector<Exception>")` sans interrompre les autres sources.

---

## 6. Diagnostic des parsers HTML et dérive structurelle

Des erreurs de parse explicites sont désormais émises en cas de disparition de conteneurs DOM attendus (au lieu d'un retour silencieux vide) :

- `collectors/tennamic.py` : émet `MatchesSectionMissing` si aucune `<section>` de journée n'est présente sur la page compétition.
- `collectors/afad.py` :
  - émet `EventBlocksMissing` dans `parse_club_matches_html` lorsque la structure SportsPress des rencontres est absente ;
  - émet `SquadMarkupMissing` dans `parse_squad_html` lorsque ni les cartes `sc_blogger_item` ni le tableau `sp-player-list` ne sont trouvés.
- `collectors/asec.py` : émet `ResultsCardsMissing` dans `parse_results_html` lorsqu'aucun bloc `div.card` n'est détecté.

---

## 7. Garde-fous d'appartenance club (`AFAD`), staff et faux positifs `sp-player-list`

Vérifications et durcissements sur `collectors/afad.py` :

- Confirmation du blocage fail-closed `NonAfadClubUrlRejected` sur toute URL `/club/<autre-club>/` qui n'est pas `afad-plateau` / `afad`, ainsi que `ForeignClubPageRejected` et `OtherClubPlayerRejected`.
- Confirmation du filtrage des membres du staff technique (`_is_staff_role`, ex. entraîneur) hors des effectifs joueurs.
- **Correction de faux positif dans `sp-player-list`** : la détection `_detect_other_club_mention(...)` sur le tableau SportsPress est désormais ciblée uniquement sur l'attribut `data-club` et la colonne club (`club_idx`) ou les colonnes hors nom de joueur (`i != name_idx`), évitant qu'un joueur AFAD légitime portant un nom ou prénom contenant une ville adverse (ex. *Korhogo*, *Bouaké*, *Abobo*) ne soit rejeté à tort.

---

## 8. Normalisation canonique, gestion des alias et non-auto-fusion

Contrôles vérifiés dans `canonical.py` et `canonical-aliases.ts` :

- Alignement strict des **21 clubs canoniques** entre Python et TypeScript.
- Normalisation confirmée de `Stars Olympic Football Club d'Abobo` (`stars olympic football club dabobo`) vers `sol-fc` et de `Yakro FC` vers `yamoussoukro-fc` sans aucune fusion automatique de clubs distincts.
- Maintien de l'alias STAGING `Stars Olympic Football Club d'Abobo → sol-fc` à l'état `proposed` en attente d'action humaine dans le back-office.
- Vérification de `DynamicAliasRegistry.detect_collision` refusant toute réattribution silencieuse d'un alias déjà actif sur un autre club canonique.

---

## 9. Garde-fous de saison, `None` vs `0` et barrière de publication

- `parse_optional_int` garantit que la chaîne `"0"` retourne bien l'entier `0`, tandis que `""`, `"-"`, `"—"`, `"N/A"` ou `None` retournent `None` (aucun `0` inventé).
- `apply_page_season_verification` applique un contrôle conservateur : les fiches sans mention explicite `2026-2027` restent marquées `season_verified = False` (observé en réel sur `21/27` fiches joueurs AFAD et `34/34` fiches joueurs ASEC ainsi que `10/10` résultats ASEC).
- `can_publish_to_production` refuse catégoriquement toute publication automatique si `validation_status != VALIDATED`, si `quarantine_reason` est renseigné, si `season_verified` est faux, si `club_ownership_verified` est faux, ou s'il subsiste un écart bloquant ouvert / illégalement ignoré.

---

## 10. Réconciliation multi-sources et garde-fou d'identité ambiguë

Durcissements ajoutés dans `scraper/onze_scraper/reconciliation.py` :

- Extension de `_extract_comparable_field` pour comparer également `matchday` (sévérité `blocking`) et la date du coup d'envoi `kickoff_date` (`YYYY-MM-DD`, sévérité `warning`) en plus de `status`, `home_score` et `away_score`.
- **Garde-fou `MatchAmbiguousIdentity`** : lorsqu'une rencontre sans numéro de journée (`matchday is None`) entre en collision multi-sources pour le même `(season, home_club_slug, away_club_slug)` ou présente un écart de date/statut, l'auto-validation et l'auto-fusion sont bloquées (`MatchAmbiguousIdentity` émis dans les logs du bundle et `validation_status` maintenu hors `validated`).

---

## 11. Préservation des décisions éditoriales humaines

Durcissements implémentés dans `scraper/onze_scraper/editorial_decisions.py` et `pipeline.py` :

- Ajout de `load_active_editorial_decisions_from_postgrest(...)` chargé automatiquement lors d'un `pipeline.py --write` contre STAGING.
- **Correction d'interopérabilité TypeScript ↔ Python** : les décisions enregistrées par `/administration` stockent `expected_raw_values` en camelCase (`homeScore`, `awayScore`, `status`, `validationStatus`). Le chargeur Python normalise désormais `homeScore → home_score`, `awayScore → away_score`, ignore `validationStatus` pour la comparaison de précondition brute, et fusionne via `merge_editorial_decisions(..., protect_phase317_invariants=True)`.
- Les verrous `APPROVED_DISCREPANCY_LOCKS` empêchent la réouverture automatique des divergences déjà arbitrées en Phases 3.14B et 3.16B, tout en refusant par `ValueError` toute tentative de modification des invariants protégés **J2** (`0–0 validated`) et **J5** (`1–1 pending`).

---

## 12. Télémétrie structurée (`SourceCollectionOutcome`) et `ingest_runs.metadata`

- `contracts.py` définit `SourceCollectionOutcome` (`source`, `provider_mode`, `status` parmi `success|partial|inaccessible|unknown_structure|parse_error|rejected|skipped|empty`, `duration_ms`, `http_status`, `robots_allowed`, `urls_attempted`, `snapshots_count`, `records_count`, `rejected_count`, `unverified_count`, `errors_count`, `error_types`, `season_verification_status`).
- `pipeline.py` produit `report.source_outcomes` et l'inclut dans le JSON de sortie CLI ainsi que dans le résumé dry-run.
- `storage/supabase_staging.py` persiste `source_outcomes` dans `ingest_runs.metadata` en STAGING et dans `summary.source_outcomes` en local.

---

## 13. Évolution du back-office `/administration` (Étape J)

Le chargement STAGING et l'interface d'administration exploitent désormais les vraies tables d'ingestion sans aucune donnée simulée ni modification de schéma SQL :

- `src/lib/admin-types.ts` et `src/lib/server/governance/repository.ts` : ajout de `IngestRunSummaryItem`, enrichissement de `AdminSourceHealthItem` (`observationsCount`, `errorsCount`, `discrepanciesCount`, `lastDurationMs`, `lastRunStatus`, `lastSnapshotUrl`, `lastErrorAt`, `lastErrorMessage`) et `recentRuns` sur `AdminGovernanceState`.
- `src/lib/server/governance/staging-repository.ts` : `loadStore()` interroge en parallèle `ingest_runs` (15 dernières), `ingest_raw_snapshots` (50 dernières, sans télécharger `raw_html`/`raw_json`, uniquement `id,source,url,season,http_status,collected_at`) et `ingest_staging_standings` actifs (`2026-2027`). Les compteurs par source agrègent exactement matchs + joueurs + classements, divergences ouvertes (primaire ou secondaire) et erreurs opérationnelles récentes (en excluant le marqueur informatif `EditorialArbitrationApplied`).
- `src/components/admin/anomalies-players-sources-audit.tsx` et `admin-workspace.tsx` : chaque carte source affiche HTTP, robots, observations actives, écarts ouverts, erreurs récentes, durée (ou `—` si absente) et dernière trace horodatée ; un nouveau tableau **"Journal des exécutions récentes (`ingest_runs`)"** expose les runs réels sans badges pilules ni bordures `border-l-4`.

---

## 14. Sécurité des frontières serveur / navigateur et API publiques

Vérifications exécutées après modifications :

- **Routes live sur port 3000** :
  - `GET /administration` → HTTP `200` (`15 943 B`)
  - `GET /api/admin/governance` sans Bearer JWT → HTTP `401` (fail-closed)
  - `GET /api/players` → HTTP `200` (`ok: true`, `mode: "staging_supabase"`, `validatedCount: 0` confirmant que les 27 joueurs non validés / en quarantaine sur STAGING restent exclus de l'API publique)
- **Lint & frontières de sécurité** : `tsc --noEmit` et `node scripts/lint-security-boundaries.mjs` retournent **0 violation**.
- **Scan des 20 bundles JS générés dans `.output/public/assets/*.js`** : **0 fuite** de `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_PG_DSN`, `STAGING_ADMIN_PASSWORD`, `ONZE_INTERNAL_COLLECTOR_TOKEN`, `sb_secret_*` ou JWT (`nbstkcvovldxjqddvrvn` n'apparaît que dans la constante de blocage défensif `FORBIDDEN_PRODUCTION_PROJECT_REF` de `staging-admin-client.ts`).

---

## 15. Nouvelles suites de tests automatisés ajoutées (Étape K)

Deux nouvelles suites couvrent l'ensemble des durcissements Phase 3.28 :

1. **`scraper/tests/test_phase328_collection_and_pipeline.py`** (7 nouveaux tests unitaires Python) :
   - décodage HTTP multi-encodages (`windows-1252`, `<meta charset="iso-8859-1">`, UTF-8) ;
   - détection explicite des dérives DOM (`MatchesSectionMissing`, `EventBlocksMissing`, `SquadMarkupMissing`, `ResultsCardsMissing`) ;
   - garde-fous AFAD (`NonAfadClubUrlRejected`, `_is_staff_role`, non-rejet d'un joueur AFAD nommé *Mamadou Korhogo* dans `sp-player-list` avec mise en quarantaine d'un joueur `CO Korhogo`) ;
   - alias SOL FC / Yakro FC, collisions d'alias, `parse_optional_int("0") == 0` vs `None`, blocage `can_publish_to_production` ;
   - réconciliation multi-critères (`kickoff_date`, `status` bloquant, `MatchAmbiguousIdentity` sans `matchday`) ;
   - isolation d'exception dans `Ligue1IngestionPipeline` et génération de `source_outcomes` ;
   - chargement PostgREST des décisions éditoriales avec normalisation camelCase → snake_case et rejet `ValueError` sur toute altération des invariants J2/J5.
2. **`scraper/tests/test_phase328_supervision_and_governance.mjs`** (3 nouveaux tests Node) :
   - mappage réel dans `StagingSupabaseGovernanceRepository.loadStore()` de `ingest_runs`, `ingest_raw_snapshots`, `ingest_staging_standings`, exclusion de `EditorialArbitrationApplied` et absence de métriques inventées ;
   - conformité UI du panneau `SourcesAndAnomaliesPanel` (absence de `border-l-4` et `window.alert/confirm/prompt/open`) ;
   - contrôle fail-closed `401` sur `handleAdminGovernanceGet` et filtrage strict des joueurs en quarantaine sur `handlePublicPlayersGet`.

---

## 16. Collecte `--dry-run` réelle 2026-2027 et différentiel face au STAGING actif

Une collecte live complète en mode `--dry-run` (`2026-2027`, sans écriture distante) a été exécutée et comparée en lecture seule à l'état STAGING courant :

- **Résultat `--dry-run`** :
  - `run_status` : `completed_with_warnings`
  - `snapshots_saved` : **3** (`1` sur `10namic`, `2` sur `afad`)
  - `staging_records_saved` : **159** (`112` pour `10namic` en `466.3 ms` HTTP `200`, `47` pour `afad` en `7446.5 ms` HTTP `200` dont `21` joueurs en quarantaine `rejected`/`unverified`)
  - `discrepancies_detected` : **4** (`standing:2026-2027:isca` rang `7` vs `9` et buts pour `12` vs `10`, `stade-abidjan` rang `8` vs `7`, `bouake-fc` rang `9` vs `8`)
  - `anomalies_detected` : **3** ; `errors_logged` : **5** (`2` `EditorialArbitrationApplied`, `3` `StandingMatchArithmeticDiagnostic`)
  - `J2` en dry-run : `(0, 0, 'validated')` ; `J5` en dry-run : `(1, 1, 'pending')`
- **Différentiel lecture seule par rapport au STAGING actif** :
  - `ingest_staging_clubs` : `26` actifs distants vs `26` en dry-run (`24` identiques, `1` modifié, `1` nouveau)
  - `ingest_staging_players` : `27` actifs distants vs `27` en dry-run (`27` hashes modifiés depuis la capture précédente)
  - `ingest_staging_matches` : `80` actifs distants vs `80` en dry-run (`62` identiques, `18` matchs mis à jour)
  - `ingest_staging_standings` : `26` actifs distants vs `26` en dry-run (`25` modifiés, `1` nouveau)

Le répertoire temporaire `/tmp/onze-p328-dryrun` a ensuite été supprimé.

---

## 17. Décision d'exécution STAGING et contrôle lecture seule `verify_staging_rest_e2e`

- **Abstention volontaire d'écriture `--write` sur `2026-2027`** : le différentiel ci-dessus prouvant que les sites sources `10namic.ci` et `afad.ci` ont avancé dans le championnat depuis le gel Phase 3.16B/3.24 (`18` matchs mis à jour, `25` classements modifiés et `4` nouveaux écarts ouverts entre `10namic` et `afad`), une écriture directe en `2026-2027` modifierait les compteurs de référence validés (`171` versions matchs, `0` divergence ouverte, `4` exécutions) sans arbitrage éditorial préalable. L'exécution contrôlée reste donc réalisée intégralement en `--dry-run` local et en lecture seule STAGING.
- **Contrôle `verify_staging_rest_e2e.run_staging_rest_e2e(execute_writes=False)`** : `connection_ok = true`, `blocking_reason = null`, accès STAGING vérifié sur l'ensemble des tables sans écriture.

---

## 18. Vérification complète de non-régression sur STAGING

Relevé exact en fin d'audit sur `rolpapzbszmfdhrfqkfy` :

- `ingest_runs` : **4**
- `ingest_raw_snapshots` : **6**
- `ingest_staging_clubs` : **27**
- `ingest_staging_players` : **61** (**27** actifs `2026-2027`)
- `ingest_staging_matches` : **171** (**80** actifs `2026-2027`)
- `ingest_staging_standings` : **33** (**26** actifs `2026-2027`)
- `ingest_discrepancies` ouvertes : **0**
- `ingest_error_logs` : **20**
- `admin_club_identities` : **21** ; `admin_club_aliases` : **1** (`SOL FC` toujours `proposed`)
- `admin_editorial_decisions` : **0** ; `admin_anomaly_proposals` : **0** ; `admin_audit_logs` : **6** ; `admin_club_alias_history` : **4**
- `J2` (`match:2026-2027:j2:asec-mimosas-vs-stella-club`) : **`0–0`, `finished`, `validated`**
- `J5` (`match:2026-2027:j5:sol-fc-vs-es-agboville`) : **`1–1`, `finished`, `pending`**

Tous les invariants critiques des Phases 3.16B à 3.27 sont strictement préservés.

---

## 19. Synthèse des exécutions de validation

| Contrôle | Commande / Outil | Résultat observé |
| --- | --- | --- |
| Bytecode Python | `python3 -m compileall -q scraper/onze_scraper` | Succès (exit `0`) |
| Tests Python | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p "test_*.py"` | **89 / 89** réussis (`OK`) |
| Tests Node / TypeScript | `node --test scraper/tests/*.mjs` | **38 / 38** réussis (`pass 38, fail 0`) |
| Typage & Frontières sécurité | `npm run lint` (`tsc --noEmit && node scripts/lint-security-boundaries.mjs`) + `lint_applet` | Succès (**0 violation**) |
| Compilation complète applet | `compile_applet` (`npm run build`) | Succès (`Build succeeded`, 20 bundles JS client sans fuite secrète) |
| Serveur live port 3000 | `GET /administration`, `GET /api/admin/governance`, `GET /api/players` | `200`, `401` (unauth fail-closed), `200` (`staging_supabase`, `0` fuite quarantaine) |

---

## 20. Risques résiduels et actions recommandées côté sources externes

1. **`fifciv.com` bloqué (`RobotsHTTP500`)** : la source fédérale reste indisponible et placée en quarantaine fail-closed. Maintenir le refus automatique jusqu'à rétablissement d'un `robots.txt` valide (`HTTP 200`/`404`).
2. **Métadonnées de saison incomplètes sur `afad.ci/equipe/` et `asec.ci`** : `21/27` joueurs AFAD, `34/34` joueurs ASEC et `10/10` résultats ASEC n'exposent pas d'étiquette explicite `2026-2027`. Conserver impérativement `season_verified = False` et la quarantaine en attendant validation humaine dans `/administration` ou évolution des pages sources.
3. **Sources secondaires optionnelles non activées** : `APIFOOTBALL_API_KEY` est absente de l'environnement et `ClubSitesCollector` ne dispose pas d'URLs configurées pour `fc-san-pedro` / `sol-fc`.
4. **Synchronisation éditoriale des journées récentes** : lorsqu'une mise à jour STAGING de `2026-2027` sera souhaitée, exécuter `--write --confirm-isolated-staging` suivi d'un arbitrage humain dans `/administration` sur les `4` divergences de classement détectées (`isca`, `stade-abidjan`, `bouake-fc`).

---

## 21. Verdict final

`TERMINÉ AVEC RÉSERVES — SOURCES EXTERNES LIMITÉES`
