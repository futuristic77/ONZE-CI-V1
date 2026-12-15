# Stratégie de migration, récupération et rollback — Hardening V2 (`20261215000001`)

## 1. Ordre impératif d'exécution (sur STAGING uniquement, après feu vert explicite)
1. Exécuter en lecture seule `supabase/proposals/20261215000001_ligue1_staging_hardening_pre_audit.sql`.
2. Si le pré-audit signale :
   - des divergences `open` en double : inspection humaine (résolution/fermeture explicite, **jamais** de suppression automatique) ;
   - des runs bloqués en `status = 'running'` : vérifier l'absence de worker actif puis utiliser `recover_abandoned_ingest_run` (ou clôturer manuellement après preuve d'abandon, **jamais** sur simple critère d'âge) ;
   - des lignes déjà en `validated` / `promoted` antérieures au suivi `season_verified` : re-stager ou valider humainement avant application.
3. Appliquer `supabase/proposals/20261215000001_ligue1_staging_hardening_v2_proposed.sql` (entièrement dans `BEGIN; ... COMMIT;`).
4. Vérifier avec `supabase/proposals/20261215000001_ligue1_staging_hardening_post_verify.sql` (exécuté en `BEGIN; ... ROLLBACK;`).

## 2. Gestion des pénalités administratives officielles (FTF)
- Les classements collectés par défaut ont `points_adjustment = 0` : tout écart avec `3 * won + drawn` met la ligne en quarantaine (`REJECTED`).
- En cas de retrait ou d'ajout de points officiel prononcé par la FTF (ex. `-3` points), le champ `points_adjustment` peut être renseigné avec une justification obligatoire non vide dans `points_adjustment_reason`.
- La contrainte SQL `chk_standing_validated_math` et `validate_standing_records()` vérifient alors `points = (3 * won) + drawn + points_adjustment`.

## 3. Récupération des runs abandonnés (pas de déverrouillage aveugle)
- `uq_ingest_runs_active_run_lock` empêche deux runs actifs simultanés pour le même `(competition_slug, season, source)` (les sources sont triées canoniquement en Python dans `persist_report()`).
- En cas d'échec ou d'interruption Python, `_finalize_failed_run()` tente de passer le run à `status = 'failed'` en conservant l'erreur initiale.
- En cas d'arrêt brutal du conteneur (`SIGKILL` / perte réseau totale), utiliser exclusivement la RPC auditée `public.recover_abandoned_ingest_run(p_run_id, p_operator, p_reason)` après confirmation qu'aucun processus ne tourne plus.

## 4. Retour arrière (Rollback)
- Exécuter `supabase/proposals/20261215000001_ligue1_staging_hardening_rollback.sql`.
- Aucune donnée métier collectée n'est supprimée : le script restaure exactement les définitions V1 de `ingest_stage_record()` et `can_promote_staging_record()` puis retire uniquement les index, contraintes, triggers et colonnes ajoutés par V2.
