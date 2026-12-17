# ONZE CI — Phase 3.17 : Normalisation `SOL FC` et sécurisation de l'identité des clubs

- **Projet** : ONZE CI (`futuristic77/ONZE-CI-V1`)
- **Compétition & Saison** : Ligue 1 Ivoirienne Lonaci — Saison `2026-2027`
- **Date d'exécution** : `2026-12-17`
- **Nature de la phase** : Modification locale ciblée du référentiel canonique, tests automatisés et rapport d'audit uniquement (**zéro écriture STAGING, zéro écriture Production, zéro migration SQL, zéro promotion, `sync-ligue1` V6 intact, zéro modification UI, zéro commit/push/déploiement**)
- **Base de référence** : `docs/audits/phase-3.14b-rapport-execution.md`, `docs/audits/phase-3.16a-verification-j2-j5.md`, `docs/audits/phase-3.16b-arbitrage-j2.md`

---

## 1. État avant modification

1. **Référentiel unique de normalisation Python** (`scraper/onze_scraper/canonical.py`) :
   - `CANONICAL_CLUBS["sol-fc"]` définissait déjà le club canonique `{"name": "SOL FC", "short": "SOL FC"}` (ligne `19`).
   - L'ensemble des collecteurs actifs (`tennamic.py`, `afad.py`, `asec.py`, `club_sites.py`, `api_football.py`) s'appuient exclusivement sur `normalize_club_name()` et `CLUB_ALIASES` de `canonical.py`.
   - Dans `src/lib/onze-data.ts`, le club était déjà référencé sous le slug canonique `'sol-fc'` et le nom `'SOL FC'`.
2. **Preuves documentaires des phases 3.14B / 3.16A / 3.16B** :
   - Sur `https://afad.ci/club/sol-fc/` et `https://afad.ci/club/es-dagboville/`, les fiches matchs SportsPress affichent SOL FC sous l'appellation officielle complète **`"Stars Olympic Football Club d'Abobo"`** (observé notamment sur la fiche J5 `23 octobre 2026`).
   - La fonction `strip_accents_and_punct()` (`canonical.py`, lignes `122-127`) normalise les apostrophes droites et typographiques (`'` et `’`) en chaîne vide avant de remplacer le reste de la ponctuation par des espaces :
     `"Stars Olympic Football Club d'Abobo"` → **`"stars olympic football club dabobo"`**.
3. **État STAGING (`rolpapzbszmfdhrfqkfy`) & J5** :
   - J2 `ASEC Mimosas – Stella Club` a été arbitré à `0-0 / finished / validated` lors de la Phase 3.16B.
   - J5 `SOL FC – ES Agboville` (`match:2026-2027:j5:sol-fc-vs-es-agboville`, `id = 94e77a6b-1a55-4f99-a186-88fb1d8038cb`) reste volontairement à `1-1 / finished / pending`.

---

## 2. Absence initiale de l'alias

Avant la Phase 3.17, `CLUB_ALIASES` dans `scraper/onze_scraper/canonical.py` ne contenait pour `sol-fc` que les 3 entrées suivantes (lignes `59-61`) :
- `"sol": "sol-fc"`
- `"sol fc": "sol-fc"`
- `"sol fc abobo": "sol-fc"`

**Les formes `"stars olympic*"` étaient totalement absentes** (`"stars olympic football club dabobo"`, `"stars olympic football club d abobo"`, `"stars olympic football club"`, `"stars olympic fc"`, `"stars olympic"`).

Conséquence constatée lors de la Phase 3.16A : sans cet alias, `normalize_club_name("Stars Olympic Football Club d'Abobo")` retournait le fallback non canonique `("stars-olympic-football-club-dabobo", "Stars Olympic Football Club d'Abobo")`, générant côté `AfadCollector` la clé isolée `match:2026-2027:j5:stars-olympic-football-club-dabobo-vs-es-agboville` au lieu de `match:2026-2027:j5:sol-fc-vs-es-agboville`.

---

## 3. Fichiers modifiés / ajoutés

| Fichier | Type d'opération | Détail exact |
| --- | --- | --- |
| `scraper/onze_scraper/canonical.py` | **Modifié** (`CLUB_ALIASES`, lignes `62-66`) | Ajout déterministe des 5 alias vers `"sol-fc"` sans dupliquer les entrées existantes (`"sol"`, `"sol fc"`, `"sol fc abobo"`) et sans créer ni modifier aucun club dans `CANONICAL_CLUBS` : `"stars olympic"`, `"stars olympic fc"`, `"stars olympic football club"`, `"stars olympic football club dabobo"`, `"stars olympic football club d abobo"`. |
| `scraper/tests/test_phase317_sol_fc_normalization.py` | **Créé** | Suite dédiée de `6` tests unitaires couvrant la normalisation complète, les variantes typographiques/espaces, les collisions, la séparation des saisons et la protection stricte de J5. |
| `docs/audits/phase-3.17-normalisation-sol-fc.md` | **Créé** | Présent rapport d'audit et de vérification Phase 3.17. |

Aucun autre fichier (`src/`, `supabase/`, `editorial_decisions.py`, collecteurs, routes, scripts) n'a été modifié.

---

## 4. Tests ajoutés (`scraper/tests/test_phase317_sol_fc_normalization.py`)

1. `test_sol_fc_and_stars_olympic_variants_resolve_to_canonical_sol_fc` :
   - Vérifie la résolution canonique vers `("sol-fc", "SOL FC")` pour `"SOL"`, `"SOL FC"`, `"SOL FC Abobo"`, `"sol fc"`, `"Stars Olympic"`, `"Stars Olympic FC"`, `"Stars Olympic Football Club"`, `"Stars Olympic Football Club d'Abobo"`, `"Stars Olympic Football Club d’Abobo"`, `"Stars Olympic Football Club Dabobo"`, `"stars olympic football club d-abobo"`, `"Stars Olympic Football Club d Abobo"`, ainsi que les variantes majuscules/espaces multiples (`"  STARS   OLYMPIC   FOOTBALL  CLUB   D'ABOBO  "`).
2. `test_canonical_identity_remains_stable_with_no_duplicate_club` :
   - Garantit que `CANONICAL_CLUBS["sol-fc"]` reste `{"name": "SOL FC", "short": "SOL FC"}`, qu'aucun club `stars-olympic*` n'a été créé et que 100 % des valeurs de `CLUB_ALIASES` ciblent une clé existante de `CANONICAL_CLUBS`.
3. `test_other_canonical_and_numeric_clubs_have_no_regression` :
   - Contrôle de non-régression sur l'ensemble des autres clubs canoniques (`afad-plateau`, `asec-mimosas`, `stella-club`, `stade-abidjan`, `fc-san-pedro`, `soa`, `isca`, `bouake-fc`, `fc-mouna`, `es-agboville`, `ofc-adiake`, `yamoussoukro-fc` + `Yakro FC`, `co-korhogo`, `lys-sassandra`, `rca`, `zoman-fc`, `us-tchologo`, `asi-abengourou`, `es-baffing`, `denguele-odienne`) et clubs numériques (`FC 105`, `AS Abidjan 2`).
4. `test_afad_other_club_guard_handles_stars_olympic_safely_without_false_positives` :
   - Vérifie que `AfadCollector._detect_other_club_mention()` identifie `"sol-fc"` sur un texte mentionnant `"Stars Olympic Football Club d'Abobo"` (empêchant l'import d'un joueur SOL FC sur une page AFAD) et ne déclenche aucun faux positif sur un joueur ou un texte AFAD Plateau.
5. `test_strict_season_separation_for_sol_fc_keys` :
   - Confirme que `"Stars Olympic Football Club d'Abobo"` et `"SOL FC"` produisent les mêmes `dedupe_key` au sein de la saison `2026-2027`, tout en restant strictement distincts des clés `2025-2026` (`make_club_dedupe_key`, `make_standing_dedupe_key`, `make_match_dedupe_key`).
6. `test_j5_remains_protected_pending_or_divergent_even_when_afad_stars_olympic_aligns` :
   - Simule le parsing réel de la fiche AFAD `/club/sol-fc/` contenant `"Stars Olympic Football Club d'Abobo"` vs `"ES d'Agboville"` (`1 - 2`, `Ligue 1 2026-2027`) et vérifie :
     - alignement exact sur `match:2026-2027:j5:sol-fc-vs-es-agboville` (`home_club_slug = "sol-fc"`, `home_club_name = "SOL FC"`) ;
     - maintien en `1-1 / pending / non publiable` en source unique `10namic` ;
     - en réconciliation croisée `10namic (1-1)` + `afad (1-2)` avec `APPROVED_EDITORIAL_DECISIONS`, émission d'une `DiscrepancyRecord` bloquante (`away_score`: `'1'` vs `'2'`), bascule des deux enregistrements en **`DIVERGENT`** et maintien strict de `can_publish_to_production == False`.

---

## 5. Résultats exacts des contrôles exécutés

| Contrôle | Commande | Résultat vérifié |
| --- | --- | --- |
| Suite complète Python (`unittest`) | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` | **PASS — `63/63` tests OK** (`6.460s`, dont `6/6` nouveaux tests `test_phase317_sol_fc_normalization.py`) |
| Compilation bytecode Python | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **PASS — code de sortie `0`** |
| Tests pont serveur Node ↔ Python | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs` | **PASS — `5/5` tests OK** (`807.26ms`) |
| Vérification TypeScript | `npm run typecheck` (`tsc --noEmit`) | **PASS — `0` erreur** |
| Build complet Vite + Nitro + PWA | `npm run build` (`vite build`) / `compile_applet` | **PASS — client + SSR + Nitro + PWA OK** |

*(Remarque technique sur le projet : `package.json` ne déclare pas de script `"lint"`, la vérification statique TypeScript étant portée par `npm run typecheck` / `tsc --noEmit`.)*

---

## 6. Vérification de la protection de J5

- **En base STAGING (`rolpapzbszmfdhrfqkfy`)** : aucune écriture effectuée ; J5 (`94e77a6b-1a55-4f99-a186-88fb1d8038cb`, `match:2026-2027:j5:sol-fc-vs-es-agboville`) demeure strictement à `1-1 / finished / pending`, non promouvable.
- **Dans le registre éditorial (`scraper/onze_scraper/editorial_decisions.py`)** : aucune décision éditoriale n'existe pour J5 ; `APPROVED_EDITORIAL_DECISIONS` et `APPROVED_DISCREPANCY_LOCKS` sont intacts (`9` décisions, `8` verrous).
- **Effet direct de la normalisation sur J5** : en permettant désormais à `AfadCollector` de résoudre `"Stars Olympic Football Club d'Abobo"` vers `sol-fc`, l'appariement de J5 produit automatiquement la même clé canonique `match:2026-2027:j5:sol-fc-vs-es-agboville` que `10namic`. La confrontation `1-1` (`10namic`) vs `1-2` (`afad`) déclenche alors une divergence bloquante explicite (`DIVERGENT`) au lieu d'une fiche orpheline non appariée, sans jamais modifier les scores ni auto-valider le candidat `1-2`.

---

## 7. Risques résiduels éventuels

1. **Autres libellés longs sur fiches `/club/` tierces (`afad.ci` ou autres portails)** : certains clubs peuvent encore apparaître sous une dénomination développée non encore rencontrée dans `CLUB_ALIASES` (par exemple `"Club Omnisports de Korhogo"`, `"Association Sportive..."`, `"Espoir Sportif d'Agboville"` ou `"Olympique Football Club d'Adiaké"`). Aucun changement spéculatif n'a été ajouté pour ces clubs hors périmètre.
2. **Contrôle `lint_applet`** : l'outil `npm run lint` échoue structurellement tant qu'aucun script `"lint"` n'est défini dans `package.json`, sans impact sur `tsc --noEmit` ni sur `vite build`.
3. **J5 en attente de source primaire** : l'arbitrage de J5 (`1-2` vs `1-1`) reste bloqué tant qu'aucune source officielle primaire (feuille de match FIF, communiqué SOL FC ou ES Agboville) n'est confirmée.

---

## 8. Prochaine étape recommandée

1. Préparer un checkpoint Git propre (commit local puis push sur `futuristic77/ONZE-CI-V1` après validation utilisateur) incluant les évolutions locales validées (Phases 3.16B et 3.17).
2. En parallèle, n'envisager une éventuelle Phase d'arbitrage pour J5 `SOL FC – ES Agboville` qu'après obtention d'une source officielle primaire corroborante (ou validation humaine explicite fondée sur l'évidence mathématique unanime des 3 classements).
