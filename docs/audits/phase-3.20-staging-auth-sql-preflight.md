# ONZE CI — Phase 3.20 : Authentification navigateur STAGING, pré-audit SQL et préparation des transactions de gouvernance

Date : 2026-12-19  
Périmètre autorisé : STAGING `rolpapzbszmfdhrfqkfy` (aucune écriture distante réalisée)  
Périmètre strictement interdit : Production `nbstkcvovldxjqddvrvn` (zéro accès, zéro fallback, zéro migration)

---

## 1. Résumé exécutif

La Phase 3.20 complète localement la séparation stricte entre l'authentification navigateur de `/administration` et le client public, renforce la validation JWT côté serveur avant tout appel à `/auth/v1/user`, prépare 5 RPC PostgreSQL transactionnelles atomiques (`security invoker`, `service_role` uniquement) avec script de rollback dédié, câble ces RPC derrière le drapeau opt-in `ONZE_ADMIN_USE_ATOMIC_RPCS=1` sans aucun fallback silencieux, introduit un linter de frontières de sécurité sans dépendance npm et valide l'ensemble via **78 tests Python**, **15 tests Node**, `tsc --noEmit`, `npm run lint` et `vite build`.

**Aucune opération distante (ni lecture SQL sur STAGING, ni migration, ni écriture) n'a été exécutée** car les 4 variables serveur `STAGING_*` et les 2 variables navigateur `NEXT_PUBLIC_STAGING_SUPABASE_*` ne sont pas injectées dans cet environnement.

## 2. Références et continuité

Rapports de référence lus et respectés :
- `docs/audits/phase-3.18-integration-supabase-admin.md`
- `docs/audits/phase-3.19-integration-staging.md`

Principes maintenus sans régression :
- Back-office `/administration` en architecture TanStack Start + React 19 + Vite 8 + TypeScript + Python (aucun Next.js).
- Client public (`src/lib/supabase/client.ts`, `isSupabaseConfigured()` dans `src/lib/onze-data.ts`, `src/components/views/directory-views.tsx`) **non modifié**.
- `sync-ligue1` V6 **non modifié**.
- Matchs protégés J2 (`match:2026-2027:j2:asec-mimosas-vs-stella-club`, `0–0, finished, validated`) et J5 (`match:2026-2027:j5:sol-fc-vs-es-agboville`, `1–1, pending`) **verrouillés** côté TS, service et SQL.

## 3. Audit de l'environnement et présence des variables (valeurs non affichées)

Vérification effectuée exclusivement par présence booléenne (aucune valeur affichée ou journalisée) :

| Variable | Présente |
|---|---|
| `STAGING_PG_DSN` | `False` |
| `STAGING_SUPABASE_URL` | `False` |
| `STAGING_SUPABASE_SERVICE_ROLE_KEY` | `False` |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | `False` |
| `NEXT_PUBLIC_STAGING_SUPABASE_URL` | `False` |
| `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` | `False` |
| `VITE_STAGING_SUPABASE_URL` | `False` |
| `VITE_STAGING_SUPABASE_PUBLISHABLE_KEY` | `False` |
| `SUPABASE_URL` | `False` |
| `SUPABASE_SERVICE_ROLE_KEY` | `False` |
| `NEXT_PUBLIC_SUPABASE_URL` | `False` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `False` |
| `ONZE_ADMIN_STORAGE_MODE` | `False` |
| `ONZE_APPROVED_ALIASES_URL` | `False` |
| `ONZE_INTERNAL_COLLECTOR_TOKEN` | `False` |

*Note build Vite :* lors de la compilation frontend, la plateforme injecte `import.meta.env.NEXT_PUBLIC_SUPABASE_*` pour le client public en lecture seule. Le nouveau client STAGING d'administration lit exclusivement `NEXT_PUBLIC_STAGING_SUPABASE_*`, qui valent `undefined` (`void 0` dans le bundle), et reste donc **fail-closed**.

## 4. Authentification navigateur STAGING isolée

Fichier créé : `src/lib/supabase/staging-admin-client.ts`  
Fichiers mis à jour : `src/vite-env.d.ts`, `.env.example`, `src/components/admin/admin-workspace.tsx`

Garanties mises en place :
- Validation pure `resolveStagingAdminBrowserConfig(env)` lisant exclusivement `NEXT_PUBLIC_STAGING_SUPABASE_URL` et `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY` (**zéro fallback** vers `NEXT_PUBLIC_SUPABASE_*`).
- Vérification HTTPS obligatoire, référence projet exacte `rolpapzbszmfdhrfqkfy`, refus explicite de `nbstkcvovldxjqddvrvn` (`productionViolation: true`).
- Contrôle anti-collision URL/clé contre les variables publiques (passées uniquement pour détection d'erreur de configuration, jamais comme secours).
- Rejet des clés `sb_secret_*`, des JWT avec `role === 'service_role'` et des JWT référençant un autre projet.
- Session navigateur isolée via `storageKey: 'onze-ci-admin-staging-auth'`, `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false`.
- `AdminWorkspace` écoute `onAuthStateChange` (`SIGNED_OUT`, `TOKEN_REFRESHED`, `SIGNED_IN`), purge le jeton local sur `401`/`403`, se déconnecte avec `{ scope: 'local' }` et affiche une bannière claire d'environnement (`Supabase STAGING · rolpapzbszmfdhrfqkfy` vs `Sandbox local isolé`).

## 5. Durcissement JWT côté serveur (`admin-auth.ts`)

Fichier modifié : `src/lib/server/admin-auth.ts`

Ajout de `precheckBearerJwtForStaging(accessToken, expectedSupabaseUrl, options)` exécuté **avant** l'appel autoritatif à `${STAGING_SUPABASE_URL}/auth/v1/user` :
- `401 MALFORMED_JWT` : jeton non structuré en 3 segments (hors mode mock local explicite).
- `403 SERVICE_ROLE_TOKEN_FORBIDDEN` : jeton portant `role === 'service_role'`.
- `403 PRODUCTION_JWT_REFUSED` : `iss` ou `ref` contenant `nbstkcvovldxjqddvrvn`.
- `403 JWT_ISSUER_MISMATCH` / `403 JWT_ISSUER_MISSING` : émetteur `iss` différent de `${STAGING_SUPABASE_URL}/auth/v1` ou absent.
- `403 JWT_PROJECT_REF_MISMATCH` : `ref` différent de `rolpapzbszmfdhrfqkfy`.
- `401 JWT_EXPIRED` : `exp` dépassé.
- L'autorisation finale continue de reposer exclusivement sur `/auth/v1/user` et `app_metadata.role` / `app_metadata.roles` (jamais `user_metadata`).

## 6. Pré-audit SQL STAGING en lecture seule

- **Statut distant : BLOQUÉ / NON EXÉCUTÉ.**
- Raison : les variables `STAGING_PG_DSN`, `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_PUBLISHABLE_KEY` sont absentes de l'environnement d'exécution.
- Aucune simulation n'a été présentée comme une connexion réelle.
- Le script `supabase/proposals/20261217000000_admin_governance_pre_audit.sql` est prêt à être exécuté en lecture seule dès l'injection des variables STAGING.

## 7. Inventaire des scripts SQL dans `supabase/proposals/`

15 fichiers présents :
- `20261215000000_ligue1_staging_hardening_proposed.sql`
- `20261215000001_ligue1_staging_hardening_post_verify.sql`
- `20261215000001_ligue1_staging_hardening_pre_audit.sql`
- `20261215000001_ligue1_staging_hardening_rollback.sql`
- `20261215000001_ligue1_staging_hardening_v2_proposed.sql`
- `20261215000002_ligue1_staging_hardening_pre_audit_v2.sql`
- `20261217000000_admin_governance_autonome_proposed.sql`
- `20261217000000_admin_governance_post_verify.sql`
- `20261217000000_admin_governance_pre_audit.sql`
- `20261217000000_admin_governance_rollback.sql`
- `20261217000001_admin_governance_v2_hardening_proposed.sql`
- `20261217000002_admin_governance_seed_clubs_proposed.sql`
- `20261217000003_admin_governance_atomic_rpcs_proposed.sql` *(nouveau — Phase 3.20)*
- `20261217000003_admin_governance_atomic_rpcs_rollback.sql` *(nouveau — Phase 3.20)*
- `MIGRATION_V2_RECOVERY_STRATEGY.md`

**Aucun de ces scripts n'a été appliqué à STAGING ou à Production.**

## 8. RPC transactionnelles atomiques de gouvernance

Fichier créé : `supabase/proposals/20261217000003_admin_governance_atomic_rpcs_proposed.sql`  
Fichier de retour arrière : `supabase/proposals/20261217000003_admin_governance_atomic_rpcs_rollback.sql`

Cinq fonctions PL/pgSQL transactionnelles (`begin ... commit`, `create or replace function`, `security invoker`, `set search_path = public`, `revoke all ... from public, anon, authenticated; grant execute ... to service_role;`) :
1. `public.admin_rpc_upsert_club_alias(p_payload jsonb)` — insert/update alias + acceptation optionnelle des anomalies liées + historique + log d'audit dans une seule transaction.
2. `public.admin_rpc_delete_draft_alias(p_payload jsonb)` — verrouille la ligne (`for update`), interdit la suppression si `approved` ou `canonical_baseline`, écrit l'historique et l'audit avant/avec la suppression.
3. `public.admin_rpc_review_anomaly(p_payload jsonb)` — met à jour la proposition, approuve optionnellement l'alias `proposed` lié + historique + audit.
4. `public.admin_rpc_record_match_arbitration(p_payload jsonb)` — verrouille au niveau SQL J2 et J5 (`PROTECTED_PHASE317_MATCH`), interdit `set_validated = true` si `derived_from_standings_only = true`, exige une justification >= 8 caractères, insère la décision et l'audit.
5. `public.admin_rpc_upsert_anomalies(p_payload jsonb)` — force `proposal_status = 'pending_review'` et `editorial_validated = false` à l'insertion + audit.

Le script de rollback supprime uniquement ces 5 fonctions (`drop function if exists ...`) sans toucher aux tables ni aux données.

## 9. Intégration au repository STAGING (`staging-repository.ts`)

Fichier modifié : `src/lib/server/governance/staging-repository.ts`

- Nouvelle option `useAtomicRpcs?: boolean`, activée via `ONZE_ADMIN_USE_ATOMIC_RPCS=1` (valeur par défaut documentée dans `.env.example` : `0` tant que la migration `20261217000003` n'est pas appliquée sur STAGING).
- Lorsque activée, `insertAlias`, `updateAlias`, `deleteDraftAlias`, `upsertAnomalies`, `updateAnomalyReview` et `recordMatchArbitration` passent par un unique appel HTTP `rpc/admin_rpc_*`.
- En cas d'échec RPC (`403`, `409`, `404`/`503`, réseau), l'erreur `GovernanceError` est propagée directement (**zéro fallback** vers PostgREST multi-appels ou vers la sandbox).
- Les verrous J2/J5 restent vérifiés localement en amont (rejet `403` sans aucun appel HTTP).

## 10. Audit du linting et des frontières de sécurité

Fichier créé : `scripts/lint-security-boundaries.mjs`  
Fichier modifié : `package.json` (`"lint": "tsc --noEmit && node scripts/lint-security-boundaries.mjs"`)

Règles vérifiées sans nouvelle dépendance npm :
- Aucune lecture de `process.env.`, `STAGING_PG_DSN`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` ou `ONZE_INTERNAL_COLLECTOR_TOKEN` dans `src/components/**` et `src/lib/supabase/**`.
- Aucune référence `service_role` non autorisée côté navigateur (seuls sont admis : le garde de rejet explicite dans `staging-admin-client.ts` et la mention documentaire « jamais exposée dans le navigateur » dans `anomalies-players-sources-audit.tsx:555`).
- Aucune clé codée en dur au format `sb_secret_*` dans `src/`.
- `src/lib/server/admin-auth.ts` n'utilise jamais `user_metadata` pour autoriser et conserve `app_metadata?.role` + `precheckBearerJwtForStaging`.
- `src/lib/supabase/staging-admin-client.ts` maintient `onze-ci-admin-staging-auth`, `detectSessionInUrl: false` et zéro fallback vers `NEXT_PUBLIC_SUPABASE_*`.
- `AdminWorkspace` importe `staging-admin-client` et jamais le client public `supabase/client`.

Résultat : `Security boundary lint OK (0 violations).`

## 11. Scan du bundle client compilé (`.output/public/assets/*.js`)

Analyse réalisée sur **16 fichiers JS (2 129 932 octets)** après `vite build` :
- `sb_secret_*` présent : `False`
- `STAGING_PG_DSN` présent : `False`
- `STAGING_SUPABASE_SERVICE_ROLE_KEY` présent : `False`
- `SUPABASE_SERVICE_ROLE_KEY` présent : `False`
- Clé d'isolation `onze-ci-admin-staging-auth` présente : `True`
- Identifiant `rolpapzbszmfdhrfqkfy` présent (constante d'autorisation) : `True`
- Nom de variable `NEXT_PUBLIC_STAGING_SUPABASE_URL` présent : `True`
- Constante `nbstkcvovldxjqddvrvn` dans le chunk admin `administration-D_0U4TiJ.js` : `True` (provient de la blocklist `FORBIDDEN_PRODUCTION_PROJECT_REF` et de l'injection build `import.meta.env.NEXT_PUBLIC_SUPABASE_URL` passée uniquement au contrôle anti-collision ; aucune URL STAGING codée en dur, aucun fallback).

## 12. Résultats des tests (séparation stricte local / mocké / distant)

### Tests locaux et mockés exécutés réellement

| Suite | Commande | Résultat exact |
|---|---|---|
| Python (unitaires + SQL + résilience alias) | `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests` | **78/78 OK** (`6.345s`) |
| Compilation bytecode Python | `python3 -m compileall -q scraper/onze_scraper scraper/tests` | **exit 0** |
| Node (bridge, permissions, Phase 3.19, Phase 3.20) | `node --test --experimental-strip-types scraper/tests/test_node_python_bridge.mjs scraper/tests/test_admin_permissions_and_governance.mjs scraper/tests/test_phase319_staging_integration.mjs scraper/tests/test_phase320_auth_isolation_and_rpcs.mjs` | **15/15 OK** (`2.823s`) |
| TypeScript | `npm run typecheck` | **exit 0** |
| Lint + frontières sécurité | `npm run lint` (`lint_applet`) | **exit 0** (0 violation) |
| Build production Vite | `compile_applet` (`vite build`) | **Build succeeded** |

### Tests distants STAGING (non exécutés)

- Pré-audit SQL en lecture seule contre `rolpapzbszmfdhrfqkfy` : **BLOQUÉ** (variables `STAGING_*` absentes).
- Connexion Auth navigateur réelle contre `rolpapzbszmfdhrfqkfy` : **BLOQUÉ** (variables `NEXT_PUBLIC_STAGING_SUPABASE_*` absentes).
- Test d'exécution réelle des 5 RPC `admin_rpc_*` sur PostgreSQL STAGING : **BLOQUÉ** (migration non appliquée, aucune écriture distante autorisée).

## 13. Synchronisation et résilience des alias

- Registres canoniques TypeScript (`BASELINE_CLUB_ALIASES`) et Python (`CLUB_ALIASES`) alignés bit à bit (vérifié par `test_phase319_staging_integration.mjs`).
- `stars olympic football club dabobo` est présent dans la baseline et normalisé identiquement des deux côtés.
- Un nouvel alias `proposed` non présent dans la baseline est exclu de `DynamicAliasRegistry.resolve(...)` (`matched=False`).
- Toute collision d'alias approuvés pointant vers deux clubs distincts lève `AliasCollisionError`.
- Dans `pipeline.main()`, un `--alias-file` **absent** ou **corrompu (JSON invalide)** ne fait pas planter le pipeline : il journalise `alias_load_warning` avec `dynamic_aliases_loaded == 0` et retourne `0`.

## 14. Protection des invariants J2 et J5

- Verrouillés dans la couche service/repository TS (`403`), dans l'UI, et désormais dans la fonction SQL `public.admin_rpc_record_match_arbitration` (`42501 / PROTECTED_PHASE317_MATCH`).
- Aucune modification apportée aux résultats ou statuts de J2 (`0–0, finished, validated`) et J5 (`1–1, pending`).

## 15. État Git

Le répertoire de travail `/app/applet` n'est pas un dépôt Git (`fatal: not a git repository`). Aucun commit ni push n'a donc été effectué.

## 16. Corrections effectuées pendant la vérification Phase 3.20

1. **`test_phase319_staging_integration.mjs`** : remplacement du jeton opaque `'Bearer reader-token'` par un JWT STAGING mocké bien formé afin de tester le rejet non-admin `403` au-delà du nouveau précontrôle `precheckBearerJwtForStaging`.
2. **`scripts/lint-security-boundaries.mjs`** : tolérance strictement ciblée sur la ligne documentaire `anomalies-players-sources-audit.tsx:555` (« jamais exposée dans le navigateur »).
3. **`test_phase320_rpc_and_alias_resilience.py`** : comptage `security invoker` / `set search_path = public` sur les lignes SQL exécutables (hors commentaires `--`), validation via `DynamicAliasRegistry.resolve(...)` avec un alias proposé non-baseline.

## 17. Risques résiduels

- Les RPC `20261217000003_*` n'ont été vérifiées que statiquement et par mocks HTTP : leur exécution réelle sur PostgreSQL STAGING (types `uuid`/`jsonb`, contraintes FK/RLS, codes d'erreur PostgREST) reste à valider après autorisation d'application.
- En absence de dépôt Git local, la traçabilité des diffs repose sur les fichiers et rapports d'audit.
- Tant que `NEXT_PUBLIC_SUPABASE_*` est injecté dans l'environnement de build de la plateforme, sa présence est bornée au client public et au contrôle anti-collision de `getStagingAdminBrowserEnv()`.

## 18. Séquence de déploiement STAGING recommandée (après autorisation explicite)

1. Injecter les 4 variables serveur `STAGING_*` et les 2 variables navigateur `NEXT_PUBLIC_STAGING_SUPABASE_*` (publishable uniquement).
2. Exécuter `20261217000000_admin_governance_pre_audit.sql` en lecture seule sur `rolpapzbszmfdhrfqkfy` et valider le schéma réel.
3. Appliquer `20261217000000_admin_governance_autonome_proposed.sql` puis `20261217000001_admin_governance_v2_hardening_proposed.sql` puis `20261217000002_admin_governance_seed_clubs_proposed.sql`.
4. Appliquer `20261217000003_admin_governance_atomic_rpcs_proposed.sql`.
5. Exécuter `20261217000000_admin_governance_post_verify.sql` en lecture seule.
6. Activer `ONZE_ADMIN_STORAGE_MODE=staging` et `ONZE_ADMIN_USE_ATOMIC_RPCS=1`, puis tester la connexion admin réelle sur `/administration` et un rollback simulé sur alias de test.

## 19. Procédure de rollback

- Pour retirer uniquement les 5 RPC atomiques : exécuter `supabase/proposals/20261217000003_admin_governance_atomic_rpcs_rollback.sql` et repasser `ONZE_ADMIN_USE_ATOMIC_RPCS=0`.
- Pour retirer l'ensemble du schéma de gouvernance : utiliser `supabase/proposals/20261217000000_admin_governance_rollback.sql` (selon les règles de conservation d'historique).

## 20. Statut global de la Phase 3.20

**Terminé localement et vérifié (zéro écriture distante, zéro contact Production).**  
Prêt pour le pré-audit SQL réel dès la mise à disposition des variables d'environnement STAGING `rolpapzbszmfdhrfqkfy`.
