# PHASE 3.27 — AUDIT FONCTIONNEL COMPLET DU BACK-OFFICE ONZE CI

**Date** : 21 décembre 2026  
**Dépôt** : `futuristic77/ONZE-CI-V1`  
**Environnement cible** : Supabase STAGING uniquement (`rolpapzbszmfdhrfqkfy`)  
**Environnement exclu** : Production (`nbstkcvovldxjqddvrvn`) — zéro lecture, zéro écriture, zéro repli  
**Route back-office** : `/administration` (`http://127.0.0.1:3000`)

---

## 1. Synthèse exécutive & périmètre audité

L'audit fonctionnel complet du centre d'administration autonome ONZE CI (`/administration`) a examiné de bout en bout l'interface React 19 / TanStack Start, les routes serveur `/api/admin/governance` et `/api/internal/approved-aliases`, les repositories (`SandboxGovernanceRepository` et `StagingSupabaseGovernanceRepository`), les cinq RPC atomiques PostgreSQL 17 (`admin_rpc_*`), les politiques RLS et la chaîne Python de détection d'anomalies (`onze_scraper.anomalies`).

L'inspection a relevé sept écarts fonctionnels, de cohérence de données et d'ergonomie (flash visuel au rechargement F5, absence d'édition des métadonnées club, désactivation des décisions d'arbitrage remplacées dans `admin_editorial_decisions`, absence de recherche/filtrage dans la file des 80 matchs d'arbitrage, justification non réinitialisée au changement de match, gravité et action `Écarter` absentes de l'interface anomalies, absence de confirmations avant actions sensibles et accents `border-l-4` / statuts anglais bruts). Chaque écart a été corrigé sans modifier le schéma Production ni le nombre de tables/RPC STAGING.

**Verdict final** : `TERMINÉ — BACK-OFFICE FONCTIONNEL ET VALIDÉ`

---

## 2. Authentification, sessions & contrôle d'accès

- **Persistance F5 sans flash** (`src/components/admin/admin-workspace.tsx`) : `loadGovernanceState(token)` est désormais attendu (`await`) avant la levée de `authChecking`, avec une tentative unique de `refreshSession()` en cas de jeton expiré et un indicateur de chargement dédié.
- **Protection contre les doubles soumissions** : verrous synchrones `signInFlightRef` et `actionFlightRef` bloquant toute requête concurrente lors de clics rapides ou soumissions répétées.
- **Expiration & rafraîchissement transparent** : chaque mutation récupère la session courante et tente un `refreshSession()` unique sur HTTP `401` ; en cas d'échec ou de révocation (`AUTH_FAILURE_CODES`), déconnexion locale propre et affichage d'un message explicite de reconnexion.
- **Déconnexion propre** : `handleSignOut` vide `emailInput`, `passwordInput`, `accessToken`, `actorEmail`, `governanceState`, `lastStagingReport` et réinitialise la navigation sur `overview`.
- **Contrôle serveur & rejet Production** (`src/lib/server/admin-auth.ts`) : vérification stricte de `app_metadata.role = 'admin'` via `/auth/v1/user` STAGING ; refus HTTP `401` sans Bearer ou JWT expiré (`JWT_EXPIRED`), refus HTTP `403` pour jeton Production (`PRODUCTION_JWT_REFUSED`), `service_role` (`SERVICE_ROLE_TOKEN_FORBIDDEN`) ou utilisateur non-admin (`ADMIN_ROLE_REQUIRED`).
- **Zéro secret navigateur** : aucun secret serveur (`STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_PG_DSN`, `STAGING_ADMIN_PASSWORD`, `ONZE_INTERNAL_COLLECTOR_TOKEN`) dans les 16 bundles JS `.output/public/assets/*.js`.

---

## 3. Gestion des clubs canoniques & alias dynamiques

- **Édition autorisée des informations club (`update_club_identity`)** : implémentée dans `governance-service.ts`, `repository.ts`, `sandbox-repository.ts`, `staging-repository.ts` et `ClubsAliasesPanel`. Permet de modifier `officialName`, `shortName`, `city` et `stadium` tout en gardant `canonicalSlug` strictement immuable, avec contrôle de collision (HTTP `409` si chevauchement d'un autre club), justification obligatoire (`≥ 4` caractères) et trace `beforeState`/`afterState` dans `admin_audit_logs`.
- **Gestion & validation humaine des alias** : `Stars Olympic Football Club d'Abobo → sol-fc` (`stars olympic football club dabobo`) reste à l'état `proposed` jusqu'à action humaine explicite (`validate_alias`). Aucune création automatique de club canonique et aucune fusion automatique (`merge_clubs` retourne HTTP `400`).
- **Détection de collision & prévention des doublons** : normalisation canonique alignée TypeScript/Python + contrainte SQL `uq_admin_club_aliases_active_normalized` (HTTP `409` vérifié en direct).
- **Confirmations non bloquantes & historique par club** : confirmations en ligne avant `reject_alias`, `deactivate_alias` et `delete_alias` (sans `window.confirm`), affichage des métadonnées de décision (`decidedBy`, `decidedAt`) et liste filtrée de l'historique des modifications par club.

---

## 4. Centre d'arbitrage des matchs

- **Recherche & filtrage sur les 80 matchs** (`src/components/admin/arbitration-matches-panel.tsx`) : barre de recherche (clubs, journée `J*`, stade, `dedupeKey`) et filtres (`Tous`, `À arbitrer`, `Validés`, `Protégés`) disponibles dans **les deux vues** (`Matchs et résultats` et `Arbitrages`), avec tri déterministe par `matchday` croissant dans `staging-repository.ts`.
- **Sélection exacte & pré-chargement propre** : correspondance sur `m.id === selectedMatchId || m.dedupeKey === selectedMatchId` (`DEFAULT_MATCH_KEY = 'match:2026-2027:j8:co-korhogo-vs-rca'`), réinitialisation systématique des champs score/statut, de `justification` et de toute confirmation en attente lors du changement de rencontre.
- **Supersession propre des décisions éditoriales** (`staging-repository.ts`) : lorsqu'une décision humaine remplace une décision `DEC-ADMIN-*` précédente (`supersedesDecisionId`), les décisions actives antérieures du même match sont passées à `is_active = false`, garantissant la cohérence de `get_admin_governance_counts()` tout en préservant l'historique complet dans `versionHistory` et `priorDecisions`.
- **Confirmations avant envoi & protection J2 / J5** : panneau de récapitulatif et confirmation en ligne avant toute soumission ; J2 (`0–0`, `finished`, `validated`) et J5 (`1–1`, `finished`, `pending`) verrouillés côté interface, API (`403`) et RPC SQL (`PROTECTED_PHASE317_MATCH`, SQLSTATE `42501`).

---

## 5. Détection & traitement des 9 catégories d'anomalies

- **Couverture complète des 9 catégories** (`scraper/onze_scraper/anomalies.py` & test automatisé Phase 3.27) : `unknown_club`, `unknown_player`, `probable_alias`, `potential_duplicate`, `divergent_score`, `inconsistent_standing`, `unreliable_match_status`, `stale_season_data`, `source_inaccessible`. Toutes émises avec `editorial_validated = false` et `requires_human_validation = true`.
- **Gravité, file de traitement & décision humaine** (`src/components/admin/anomalies-players-sources-audit.tsx`) : calcul et affichage explicite de la gravité (`Critique`, `Élevée`, `Modérée`) avec icône dédiée, filtres par catégorie et statut (`À examiner` / `Traitées` / `Toutes`), boutons `Accepter`, `Rejeter` et `Écarter` (`dismiss`) avec justification obligatoire (`≥ 4` caractères) et confirmation en ligne avant exécution.
- **Déduplication & historique** : déduplication sémantique lors du scan Python et affichage horodaté des décisions humaines antérieures.

---

## 6. Journal d'audit administratif

- **Contenu complet & lisibilité** : acteur (`actorEmail ?? actorId`, rôle), type d'opération, cible (`targetType:targetId`), horodatage `fr-FR`, résultat (`· Enregistré`), états avant/après JSON et justification obligatoire.
- **Filtrage & recherche** : recherche plein texte et filtre par entité (`Clubs & alias`, `Matchs & arbitrages`, `Anomalies & scanner`, `Système & invariants`) dans `AuditHistoryPanel`.
- **Immuabilité vérifiée par transaction SQL annulée** : les triggers `trg_admin_audit_logs_immutable` et `trg_admin_club_alias_history_immutable` rejettent tout `UPDATE` et `DELETE` (`public.admin_audit_logs is append-only and immutable`).

---

## 7. Interface, expérience administrateur & design ONZE CI

- **Identité ONZE CI respectée** : palette `#F5F7F6`, `#0EA652`, `#F27D16`, typographies `Montserrat` et `Inter`, surface Liquid Glass discrète sur l'écran de connexion et hiérarchie claire sans surcharge décorative.
- **Ergonomie desktop & mobile** : suppression des bordures `border-l-4` et des badges pilules encombrants au profit d'indicateurs typographiques français nets (`· Approuvé`, `· Proposé`, `· Validé`, `· À examiner`, `· Opérationnel`), cibles tactiles rehaussées (`min-h-[38px]`–`min-h-[44px]`), prévention des débordements horizontaux (`min-w-0`, `break-all` sur les clés techniques) et zéro boîte modale bloquante (`window.alert`/`confirm`/`open`).

---

## 8. Corrections apportées

| Fichier | Modification |
|---|---|
| `src/lib/server/governance/repository.ts` | Ajout de `updateClubIdentity` à `GovernanceRepository`. |
| `src/lib/server/governance/sandbox-repository.ts` | Implémentation de `updateClubIdentity` avec trace d'audit. |
| `src/lib/server/governance/staging-repository.ts` | Tri par journée des matchs, `updateClubIdentity` via `PATCH admin_club_identities` + audit, et désactivation (`is_active = false`) des décisions remplacées. |
| `src/lib/server/governance/governance-service.ts` | Action `update_club_identity` (contrôle de collision `409`, `canonicalSlug` immuable, audit complet). |
| `src/components/admin/admin-workspace.tsx` | Correction du flash F5 (`await loadGovernanceState`), verrous `useRef`, reprise `refreshSession()` sur `401`, réinitialisation complète à la déconnexion, indicateur de synchronisation et navigation tactile mobile. |
| `src/components/admin/clubs-aliases-panel.tsx` | Édition autorisée des fiches clubs, historique par club, confirmations en ligne avant rejet/désactivation/suppression, suppression de `border-l-4` et libellés français. |
| `src/components/admin/arbitration-matches-panel.tsx` | Recherche/filtrage sur les deux vues, réinitialisation de justification au changement de match, confirmation en ligne avant arbitrage, sélection exacte par `id || dedupeKey`. |
| `src/components/admin/anomalies-players-sources-audit.tsx` | Gravité (`Critique` / `Élevée` / `Modérée`), bouton `Écarter` (`dismiss`), filtre de statut, confirmations en ligne et recherche/filtrage du journal d'audit. |
| `scraper/tests/test_phase327_functional_audit.mjs` | Suite de tests fonctionnels, sécurité auth/J2/J5, 9 catégories Python, édition club et audit UI. |

---

## 9. Tests, vérifications & sécurité

| Vérification | Résultat |
|---|---|
| `python3 -m compileall -q scraper` | OK |
| `PYTHONPATH=scraper python3 -m unittest discover -s scraper/tests -p 'test_*.py'` | **80 / 80** réussis |
| `node --test scraper/tests/*.mjs` | **30 / 30** réussis (dont 5 nouveaux tests Phase 3.27) |
| `tsc --noEmit` & `scripts/lint-security-boundaries.mjs` | **0 violation** |
| `vite build` (`compile_applet`) | Build réussi (16 bundles JS client, **0 secret serveur exposé**) |
| Tests live STAGING (`/api/admin/governance`) | `401` sans session, `403` JWT Prod, `403` J2 & J5, `400` `merge_clubs`, `409` collision club/alias, aller-retour réversible `update_club_identity` restauré à l'identique, aller-retour réversible `add_alias` / `delete_alias` nettoyé, `check_staging_readonly` OK, `200` `/api/internal/approved-aliases` avec jeton collecteur (`401` sans jeton) |

---

## 10. Intégrité des données STAGING (vérifiée après audit)

Contrôle SQL en lecture seule et transactions annulées sur `rolpapzbszmfdhrfqkfy` :
- **Tables `admin_*`** : **6** tables, RLS actif sur toutes.
- **Tables `ingest_*`** : **8** tables, RLS actif sur toutes.
- **Droits `PUBLIC` / `anon`** : **0** privilège sur les 14 tables et 5 RPC.
- **RPC atomiques `admin_rpc_*`** : **5** fonctions présentes et inchangées.
- **Matchs saison `2026-2027`** : **80** matchs actifs (**171** versions), inchangés.
- **Invariants protégés** : J2 ASEC Mimosas – Stella Club = `0–0`, `finished`, `validated` ; J5 SOL FC – ES Agboville = `1–1`, `finished`, `pending` (refus RPC `PROTECTED_PHASE317_MATCH` vérifié).
- **Clubs & alias** : **21** clubs canoniques (`sol-fc` restauré à son état exact d'origine) ; **1** proposition d'alias active (`Stars Olympic Football Club d'Abobo` / `stars olympic football club dabobo` → `sol-fc`, `validation_status = 'proposed'`), **0** alias auto-approuvé.
- **Utilisateurs Auth STAGING** : `auth_users = 1`, `admin_users = 1` (`app_metadata.role = 'admin'`).
- **Immuabilité SQL audit** : `UPDATE` et `DELETE` sur `admin_audit_logs` bloqués par trigger (`append-only and immutable`).

---

**Verdict final** : `TERMINÉ — BACK-OFFICE FONCTIONNEL ET VALIDÉ`
