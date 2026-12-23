# ONZE CI — Phase 3.19 : Intégration Supabase STAGING, persistance du back-office et synchronisation des alias

- **Date** : 2026-12-19
- **Rapport de référence** : `docs/audits/phase-3.18-integration-supabase-admin.md`
- **Projet STAGING attendu** : `rolpapzbszmfdhrfqkfy`
- **Projet Production protégé (hors périmètre)** : `nbstkcvovldxjqddvrvn`
- **Statut de connexion réelle STAGING** : **Non connecté** — les quatre variables `STAGING_*` sont absentes de l'environnement courant.
- **Écritures distantes / migrations appliquées** : **Aucune (0)** sur STAGING comme sur Production.

---

## 1. Résumé exécutif

La Phase 3.19 prépare et implémente techniquement le raccordement du back-office `/administration` à Supabase STAGING tout en garantissant une isolation stricte vis-à-vis de la Production :

- `admin-auth.ts` utilise désormais **exclusivement** `STAGING_PG_DSN`, `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY` et `STAGING_SUPABASE_PUBLISHABLE_KEY`, vérifie la référence projet `rolpapzbszmfdhrfqkfy`, bloque toute collision avec `nbstkcvovldxjqddvrvn` et échoue fermé sans aucun fallback Production.
- `admin-governance.ts` a été découpé en une architecture découplée (`src/lib/server/governance/`) : contrat `GovernanceRepository`, dépôt sandbox local (`SandboxGovernanceRepository`), dépôt PostgREST STAGING réel (`StagingSupabaseGovernanceRepository`) et service métier indépendant du stockage (`governance-service.ts`). Aucun fallback silencieux de STAGING vers la sandbox n'est autorisé.
- Le registre d'alias canoniques a été unifié entre TypeScript (`src/lib/server/governance/canonical-aliases.ts`) et Python (`scraper/onze_scraper/canonical.py`) avec vérification automatique bit-à-bit, propagation transparente dans les collecteurs via `active_alias_registry` (`ContextVar`), et signalement explicite `alias_load_warning` dans `pipeline.py`.
- Une proposition SQL additive et idempotente de seed des 21 clubs canoniques (`supabase/proposals/20261217000002_admin_governance_seed_clubs_proposed.sql`) a été préparée localement (`PROPOSITION LOCALE — NON APPLIQUÉE`), en conservant `stars olympic football club dabobo → sol-fc` strictement au statut `'proposed'`.
- Tous les invariants Phase 3.17 sont conservés : J2 ASEC Mimosas – Stella Club (`0–0, finished, validated`) et J5 SOL FC – ES Agboville (`1–1, pending`) restent verrouillés contre toute mutation.

---

## 2. Étape A — Matrice d'audit préalable

| Fonctionnalité | État initial (Phase 3.18) | Dépendance Supabase | État d'intégration Phase 3.19 | Risque | Correction appliquée |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Authentification admin serveur (`admin-auth.ts`) | Lisait `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_PUBLISHABLE_KEY`, `STAGING_PG_DSN` | Durci STAGING-only, échec fermé, testé via mocks | Critique (fallback/cible Production) | Réécriture complète de `resolveStrictStagingAuthConfig` + refus `403` si ref Production |
| Route `/api/internal/staging-status` | Utilisait le wrapper booléen (`401` générique) | Auth STAGING + vérificateur Python lecture seule | Codes explicites `401` / `403` + `503` si STAGING inaccessible | Moyen (masquage `403`) | Basculé vers `authenticateSupabaseAdminRequest` |
| Stockage gouvernance (`admin-governance.ts`) | Monolithe 1 564 lignes couplé au fichier JSON sandbox | Tables `admin_*` + `ingest_*` + RPC `get_approved_club_aliases` | Découpé en `repository.ts`, `sandbox-repository.ts`, `staging-repository.ts`, `governance-service.ts` | Élevé (absence d'adaptateur PostgREST) | Adaptateur PostgREST STAGING réel ajouté, sans fallback silencieux vers sandbox |
| Synchronisation des alias TS ↔ Python | Listes dupliquées ; `pipeline.py` ignorait les erreurs de fetch et ne passait pas le registre aux collecteurs | RPC `get_approved_club_aliases` / `--alias-file` | Unifié, parité vérifiée par test, `active_alias_registry` actif dans `pipeline.py`, `--alias-file` câblé côté Node | Moyen (dérive alias & erreurs avalées) | Création de `canonical-aliases.ts`, `ContextVar` dans `canonical.py`, `alias_load_warning` |
| Contrôle lecture seule `check_staging_readonly` | Écrivait inutilement le store sandbox ; l'UI affichait un objet statique | Vérificateur Python lecture seule | Strictement lecture seule ; l'UI affiche le vrai `extra.stagingStatus` | Faible | Court-circuit avant écriture disque + propagation état dans `admin-workspace.tsx` |
| Liens source d'arbitrage & message client Supabase | Pas de validation de schéma URL sur `src.url` ; message `VITE_SUPABASE_*` erroné | Navigateur Supabase public | Liens limités à `http:/https:` ; message aligné sur `NEXT_PUBLIC_SUPABASE_*` | Faible | Gardes ajoutés dans `arbitration-matches-panel.tsx` et `client.ts` |
| Seed SQL des 21 clubs canoniques | Absent des propositions locales | `admin_club_identities`, `admin_club_aliases` | Proposition locale idempotente créée (non appliquée) | Faible | `20261217000002_admin_governance_seed_clubs_proposed.sql` |

---

## 3. Étape B — Isolation Supabase STAGING

Contrôle de présence des variables dans le runtime courant (noms uniquement, zéro valeur affichée) :

| Variable | Présente |
| :--- | :---: |
| `STAGING_PG_DSN` | `false` |
| `STAGING_SUPABASE_URL` | `false` |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | `false` |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | `false` |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `NEXT_PUBLIC_SUPABASE_*` (shell) | `false` |
| `ONZE_ADMIN_STORAGE_MODE` / `ONZE_APPROVED_ALIASES_URL` / `ONZE_INTERNAL_COLLECTOR_TOKEN` | `false` |

Règles actives dans `src/lib/server/admin-auth.ts` :
- Lecture exclusive des quatre variables `STAGING_*`.
- Vérification stricte de `STAGING_SUPABASE_URL` : HTTPS obligatoire et référence projet égale à `rolpapzbszmfdhrfqkfy` pour toute URL `*.supabase.co`.
- Interdiction absolue de `nbstkcvovldxjqddvrvn` (code `403`, `PRODUCTION_TARGET_REFUSED`) et de toute égalité d'URL ou de clé avec les variables Production.
- Validation `STAGING_PG_DSN` : schéma `postgres(ql)://`, refus des modes SSL faibles (`disable`, `allow`, `prefer`, `no-verify`), refus des crochets non encodés `[` `]`, cohérence de la référence projet STAGING.
- Serveurs locaux de test (`http://127.0.0.1:<port>`) refusés sauf opt-in explicite (`ONZE_ALLOW_LOCAL_MOCK_AUTH=1` ou option interne `allowLocalMockOrigin: true`).
- Vérification du rôle administrateur exclusivement depuis `app_metadata` (`role === 'admin'` ou `roles.includes('admin')`), jamais `user_metadata`.

---

## 4. Étape C — Architecture de persistance découplée

Fichiers créés sous `src/lib/server/governance/` :
1. **`repository.ts`** : contrat `GovernanceRepository`, `GovernanceStore`, `ApprovedAliasRow`, `GovernanceError`.
2. **`sandbox-repository.ts`** : persistance JSON locale non destructive (utilisée par défaut lorsque `ONZE_ADMIN_STORAGE_MODE` n'est pas `staging`). Sauvegarde `.corrupt.<timestamp>.bak` en cas de JSON corrompu au lieu d'écraser silencieusement.
3. **`staging-repository.ts`** : client PostgREST STAGING ciblant uniquement les tables et RPC existantes vérifiées :
   - Lecture : `admin_club_identities`, `admin_club_aliases`, `admin_anomaly_proposals`, `admin_editorial_decisions`, `admin_audit_logs`, `ingest_staging_matches`, `ingest_staging_players`, `ingest_discrepancies`, `ingest_error_logs`.
   - RPC : `get_approved_club_aliases`.
   - Écriture : `admin_club_aliases`, `admin_club_alias_history` (`environment`/immuabilité), `admin_anomaly_proposals`, `admin_editorial_decisions`, `admin_audit_logs` (`environment: 'staging'`).
   - Gestion explicite des erreurs : `409` (collision/unicité), `401/403` (RLS/permissions), `404` (migration absente → `503`), erreur réseau (`503`). **Aucun fallback silencieux** vers la sandbox ou la Production.
4. **`governance-service.ts`** : règles métier indépendantes du stockage (anti-collision, anti-fusion `400`, séparation `proposed` vs `approved`, justification obligatoire, anti-auto-validation depuis classements, verrous J2/J5 `403`, audit systématique).
5. **`src/lib/server/admin-governance.ts`** : façade rétrocompatible.

---

## 5. Étape D — Unification et synchronisation des alias TS ↔ Python

- `src/lib/server/governance/canonical-aliases.ts` aligne les 21 clubs canoniques, la table `BASELINE_CLUB_ALIASES`, `normalizeAliasKey` et `slugifyClubName` sur `scraper/onze_scraper/canonical.py`.
- Les variantes `"Stars Olympic Football Club d'Abobo"`, apostrophe typographique `’`, espaces multiples et tirets se normalisent toutes en `stars olympic football club dabobo` (`sol-fc`).
- Un alias `proposed` n'est **jamais** promu automatiquement en `approved` ni exposé par `get_approved_club_aliases`.
- `scraper/onze_scraper/canonical.py` introduit `active_alias_registry(reg)` (`ContextVar`) consulté par `normalize_club_name()` lorsque aucun registre explicite n'est passé, sans modifier les signatures des collecteurs existants.
- `scraper/onze_scraper/pipeline.py` active ce contexte pendant `pipeline.run(args.season)` et remonte explicitement `alias_load_warning` au lieu d'ignorer silencieusement une erreur HTTP ou fichier manquant.
- `src/lib/server/python-scraper-bridge.ts` accepte et transmet désormais `--alias-file`.

---

## 6. Étape E — Propositions SQL locales (non appliquées)

Aucune migration n'a été appliquée à distance. Inventaire complet sous `supabase/proposals/` :

| Fichier | Statut | Rôle |
| :--- | :--- | :--- |
| `20261217000000_admin_governance_pre_audit.sql` | Non appliqué | Pré-audit lecture seule |
| `20261217000000_admin_governance_autonome_proposed.sql` | Non appliqué | Tables `admin_*`, RLS stricte, `is_onze_admin()`, `get_approved_club_aliases()` |
| `20261217000001_admin_governance_v2_hardening_proposed.sql` | Non appliqué | Immuabilité `admin_club_alias_history`, garde-fous métier, `get_admin_governance_counts()` |
| `20261217000002_admin_governance_seed_clubs_proposed.sql` | **Nouveau — Non appliqué** | Seed additif idempotent (`ON CONFLICT DO NOTHING`) des 21 clubs canoniques et de `stars olympic football club dabobo` en `'proposed'` |
| `20261217000000_admin_governance_rollback.sql` | Non appliqué | Retour arrière limité aux objets `admin_*` (ne touche jamais `ingest_*`) |
| `20261217000000_admin_governance_post_verify.sql` | Non appliqué | Contrôle lecture seule post-application |

---

## 7. Étape F — Résultats exacts de vérification locale

| Suite / Commande | Résultat exact |
| :--- | :--- |
| `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` | **74 / 74 PASS** (`6.874s`) |
| `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **Exit 0** |
| `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs scraper/tests/test_admin_permissions_and_governance.mjs scraper/tests/test_phase319_staging_integration.mjs` | **12 / 12 PASS** (`1775.93ms`) |
| `npx tsc --noEmit` | **Exit 0** |
| `compile_applet` (build complet Vite/Nitro) | **Build succeeded** |
| `lint_applet` | Exit 1 (`error: Script not found "lint"` — aucun script `lint` défini dans `package.json`) |

Scan du bundle client `.output/public/assets/` :
- **Aucune clé `service_role` ni aucun secret STAGING** présent dans le bundle client.
- Les occurrences `STAGING_PG_DSN` et `STAGING_SUPABASE_SERVICE_ROLE_KEY` dans `.output/public/assets/administration-*.js` sont des libellés JSX de documentation (`<code>...</code>`), et `process.env.SUPABASE_SECRET_KEY` provient d'un commentaire JSDoc interne au SDK `@supabase/supabase-js`.
- **Constat important d'audit** : `getSupabaseBrowserClient()` (`src/lib/supabase/client.ts`) lit `import.meta.env.NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, qui dans l'environnement de build de cette plateforme ont injecté l'URL publique du projet `nbstkcvovldxjqddvrvn` et sa clé *publishable* (publique navigateur, jamais `service_role`). Cela signifie que **la connexion navigateur de `/administration` ne pourra pas émettre de JWT STAGING (`rolpapzbszmfdhrfqkfy`)** tant qu'une configuration navigateur dédiée STAGING (ex. `NEXT_PUBLIC_STAGING_SUPABASE_URL` + `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY`) n'aura pas été introduite avant l'activation STAGING.

---

## 8. État réel de la connexion STAGING

**Non établie.** Les quatre variables `STAGING_PG_DSN`, `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY` et `STAGING_SUPABASE_PUBLISHABLE_KEY` étant absentes de l'environnement courant, aucune requête réseau n'a été envoyée vers `rolpapzbszmfdhrfqkfy` ni vers `nbstkcvovldxjqddvrvn`. Aucune connexion simulée n'est présentée comme réelle.

---

## 9. Protocole d'activation STAGING (lorsque les 4 variables seront fournies)

1. Injecter dans l'environnement serveur isolé les 4 variables `STAGING_*` du projet `rolpapzbszmfdhrfqkfy` (sans jamais exposer `STAGING_SUPABASE_SERVICE_ROLE_KEY` ni `STAGING_PG_DSN` au navigateur).
2. Configurer une source de session Auth STAGING côté navigateur distincte du client public Production (point de blocage identifié au §7).
3. Exécuter en lecture seule `20261217000000_admin_governance_pre_audit.sql` sur STAGING et vérifier la sortie.
4. Sur autorisation humaine explicite uniquement, appliquer dans l'ordre :
   - `20261217000000_admin_governance_autonome_proposed.sql`
   - `20261217000001_admin_governance_v2_hardening_proposed.sql`
   - `20261217000002_admin_governance_seed_clubs_proposed.sql`
5. Exécuter en lecture seule `20261217000000_admin_governance_post_verify.sql`.
6. Basculer `ONZE_ADMIN_STORAGE_MODE=staging` et valider manuellement `/api/internal/staging-status` + `/administration` avec un JWT `app_metadata.role = 'admin'` émis par `rolpapzbszmfdhrfqkfy`.

---

## 10. Invariants et garde-fous confirmés

- **J2 ASEC Mimosas – Stella Club** : `0–0`, `finished`, `validated`, verrouillé (`403`) en sandbox comme dans `StagingSupabaseGovernanceRepository`.
- **J5 SOL FC – ES Agboville** : `1–1`, `pending`, verrouillé (`403`) en sandbox comme dans `StagingSupabaseGovernanceRepository`.
- **`sync-ligue1` V6** : non modifié.
- **Production (`nbstkcvovldxjqddvrvn`)** : zéro lecture, zéro écriture, zéro fallback.
- **Aucun commit, push ni déploiement** effectué.

---

## 11. Risques résiduels

1. **Client Auth navigateur `/administration` vs serveur STAGING** : `getSupabaseBrowserClient()` pointe actuellement sur les variables publiques `NEXT_PUBLIC_SUPABASE_*` (Production dans ce build), ce qui bloquera le login admin STAGING tant qu'un client Auth STAGING dédié n'est pas configuré.
2. **Atomicité multi-requêtes PostgREST** : en mode `staging`, `insertAlias` / `updateAlias` / `recordMatchArbitration` enchaînent des appels PostgREST (`admin_club_aliases` → `admin_club_alias_history` → `admin_audit_logs`) plutôt qu'une transaction SQL unique côté serveur. Une RPC transactionnelle dédiée pourra renforcer l'atomicité après activation STAGING.
3. **Absence de script `lint`** dans `package.json` (`lint_applet` ne peut pas s'exécuter).
4. **Absence d'environnement STAGING réel** : la validation de bout en bout sur `rolpapzbszmfdhrfqkfy` reste à effectuer après injection des secrets.

---

## 12. Prochaine étape recommandée

Fournir dans un environnement serveur sécurisé les 4 variables `STAGING_*` du projet `rolpapzbszmfdhrfqkfy`, ajouter une configuration navigateur Auth STAGING dédiée pour `/administration` (distincte des clés publiques `NEXT_PUBLIC_SUPABASE_*` de Production), puis exécuter le pré-audit lecture seule avant toute autorisation d'application des migrations additives.
