# ONZE CI — PHASE 3.30
## Gouvernance du cycle de vie des données et préparation à la publication

- **Date** : 2026-12-22
- **Périmètre autorisé** : Supabase STAGING isolé (`rolpapzbszmfdhrfqkfy`) + simulation locale (`--dry-run --prevalidate`)
- **Production** : `nbstkcvovldxjqddvrvn` — **strictement exclue (zéro contact, zéro lecture, zéro écriture)**
- **API-Football** : **totalement hors périmètre (aucune inspection, configuration ou exécution)**
- **Publication réelle** : **non exécutée (`real_publication_executed: false`)**

---

## 1. Audit du cycle de vie et écarts corrigés

### Chaîne auditée
`Collecte → Normalisation → Réconciliation → Validation → Arbitrage éditorial → Préparation à la publication`

### États en place
- **Validation des enregistrements** (`ValidationStatus`) : `pending`, `validated`, `divergent`, `rejected`, `promoted`.
- **Gouvernance saisonnière (4 états stricts)** : `verified`, `inferred`, `unknown`, `conflicting`.
- **Origine de gouvernance** (`governance_origin`) : `normalized`, `verified`, `editorial_arbitrated`, `quarantined`, `unverified`.
- **Anomalies & divergences** : `pending_review | accepted | rejected | dismissed` et `open | accepted_primary | accepted_secondary | ignored | resolved`.

### Écarts identifiés et corrigés lors de la Phase 3.30
1. **Absence de graphe de transitions explicite** : ajouté dans `scraper/onze_scraper/prevalidation.py` (`LIFECYCLE_STAGES`, `ALLOWED_LIFECYCLE_TRANSITIONS`, `validate_lifecycle_transition`, `LifecycleTransitionError`), bloquant les sauts illégaux (`normalized → publish_eligible`, `rejected_quarantined → validated/publish_eligible`, `inferred/unknown/conflicting → validated`, validation par arithmétique de classement seule).
2. **Moteur de prévalidation fragmenté (`bool` sans causes explicites)** : `evaluate_record_publication_readiness` et `evaluate_bundle_prevalidation` produisent désormais une décision structurée (`PrevalidationDecision`) par entité avec provenance, état de saison, divergences ouvertes, décision éditoriale, éligibilité booléenne et motifs de blocage normalisés (`BlockingReason`). `can_publish_to_production` délègue vers ce moteur unique tout en conservant sa compatibilité ascendante.
3. **Protection multi-sources des arbitrages humains `DEC-ADMIN-*`** : `governance-service.ts` enregistre désormais `provenance_notes.source_observations`, `editorial_decisions.py` gère `source_expected_values` par source et synchronise `season_status = "verified"` uniquement sur confirmation humaine explicite, et `reconciliation.py` empêche qu'une observation secondaire non arbitrée déclasse une décision éditoriale validée tout en conservant l'historique des divergences ouvertes (`EditorialArbitrationProtected`).
4. **Visibilité du cycle de vie dans `/administration`** : `admin-types.ts`, `staging-repository.ts`, `governance-service.ts`, `anomalies-players-sources-audit.tsx` et `arbitration-matches-panel.tsx` affichent l'entonnoir de gouvernance, les motifs de blocage agrégés et le statut d'éligibilité par match et par joueur (sans aucune écriture Production).

---

## 2. Règles strictes de prévalidation (Simulation)

Aucune donnée n'est considérée comme éligible à la publication (`publish_eligible=True`) si au moins une des conditions suivantes s'applique :
- `REJECTED_STATUS` / `QUARANTINED_RECORD` : statut `rejected` ou `quarantine_reason` présent.
- `SEASON_CONFLICTING` / `SEASON_INFERRED_UNCONFIRMED` / `SEASON_UNKNOWN` : `season_verified=False` ou `season_status != "verified"` (les 4 états restent distincts).
- `OPEN_DISCREPANCY` / `IGNORED_BLOCKING_DISCREPANCY` / `DIVERGENT_UNARBITRATED` : divergence multi-sources ouverte ou marquée `ignored` sans arbitrage.
- `NOT_VALIDATED_PENDING` : validation éditoriale humaine manquante (`pending`).
- `PENDING_CLUB_ALIAS` : alias proposé non approuvé (ex. `Stars Olympic Football Club d'Abobo` → `sol-fc` resté `proposed`).
- `PLAYER_OWNERSHIP_UNVERIFIED` / `PLAYER_CROSS_CLUB_CONFLICT` : appartenance club non prouvée ou conflit multi-clubs sur le même joueur.
- `MATCH_AMBIGUOUS_IDENTITY` / `MATCH_CONSISTENCY_INVALID` / `STANDING_MATH_INVALID` : incohérence mathématique, statut incohérent ou journée manquante ambiguë.
- `OPEN_BLOCKING_ANOMALY` : anomalie `pending_review` ciblant la clé canonique.

---

## 3. Résultats du manifeste reproductible STAGING (lecture seule)

Manifestes générés et vérifiés (empreinte déterministe SHA-256 identique sur deux lectures consécutives) :
- `docs/manifests/prepublication-staging-2026-2027.json`
- `docs/manifests/prepublication-staging-2026-2027.md`
- Commande CLI ajoutée : `python3 -m onze_scraper.prepublication --season 2026-2027 --staging-readonly` et `python3 -m onze_scraper.pipeline --dry-run --prevalidate --season 2026-2027`.

### Chiffres réels relevés sur STAGING (`2026-2027`, lecture seule)
- **Checksum déterministe** : `e9bd0d34d35d860d1edafa0c1a7087d910b4ec3d11e4c6bef7b0723918eb8670`
- **Observations actives** : `159` (`80` matchs, `27` joueurs, `26` classements, `26` fiches clubs) → **`139` entités canoniques évaluées**.
- **Normalisées** : `118` | **Validées** : `5` | **En attente** : `113` | **Rejetées / quarantaine** : `21` (`season_status="conflicting"`, fiches joueurs `2024-2025` / `2025-2026`).
- **Éligibles à la publication (simulation)** : **`5`** | **Bloquées** : **`134`**.
- **Principaux motifs de blocage** :
  - `NOT_VALIDATED_PENDING` : `113` (`club`, `match`, `player`, `standing`)
  - `REJECTED_STATUS` / `QUARANTINED_RECORD` / `SEASON_CONFLICTING` : `21` (`player`)
  - `PENDING_CLUB_ALIAS` : `12` (`club`, `match`, `standing` liés à `sol-fc`)
- **Simulation `--dry-run --prevalidate`** : `159` collectées, `138` normalisées, `21` rejetées, `6` observations divergentes, `2` éligibles, `137` bloquées, `0` erreur de stockage, `real_publication_executed: false`.

---

## 4. Invariants et contrôles de sécurité vérifiés

| Contrôle / Invariant | Résultat avant | Résultat après |
| --- | --- | --- |
| Clubs canoniques (`admin_club_identities`) | `21` | `21` |
| Alias SOL FC (`Stars Olympic Football Club d'Abobo`) | `proposed` | `proposed` |
| Matchs actifs (`ingest_staging_matches`, `is_current=true`) | `80` (`2` validated, `78` pending) | `80` (`2` validated, `78` pending) |
| J2 (`ASEC Mimosas – Stella Club`) | `0–0`, `finished`, `validated` | `0–0`, `finished`, `validated` |
| J5 (`SOL FC – ES Agboville`) | `1–1`, `finished`, `pending` | `1–1`, `finished`, `pending` |
| Joueurs actifs / Classements actifs | `27` / `26` | `27` / `26` |
| Contact Production (`nbstkcvovldxjqddvrvn`) | Aucun | Aucun |
| API-Football | Exclu | Exclu |

---

## 5. Tests, build et vérification runtime

- `python3 -m compileall -q scraper/onze_scraper` : **OK**
- `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p 'test_*.py'` : **100 / 100 tests réussis** (dont 5 nouveaux tests Phase 3.30 dans `scraper/tests/test_phase330_lifecycle_prevalidation.py`)
- `node --test scraper/tests/*.mjs` : **43 / 43 tests réussis** (dont 3 nouveaux tests Phase 3.30 dans `scraper/tests/test_phase330_lifecycle_governance_ui.mjs`)
- `npx tsc --noEmit` et `npm run build` : **réussis**
- Scan des 20 bundles JS client `.output/public/assets/*.js` : **0 fuite de secret, 0 fuite de clé de service ou DSN**
- Vérification HTTP port 3000 : `/` (`200`), `/administration` (`200`), `/api/players?season=2026-2027` (`200`), `/api/admin/governance` sans jeton (`401` fail-closed).

---

## 12. Verdict final

**`TERMINÉ — CYCLE DE VIE ET PRÉVALIDATION FIABILISÉS`**
