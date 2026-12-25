-- Rollback for Phase 3.34 additive STAGING migration (STAGING rolpapzbszmfdhrfqkfy only)
begin;

delete from public.admin_anomaly_proposals
where anomaly_type in ('divergent_date', 'contradictory_player_stat', 'html_structure_changed', 'missing_data');

alter table public.admin_anomaly_proposals
  drop constraint if exists admin_anomaly_proposals_anomaly_type_check;

alter table public.admin_anomaly_proposals
  add constraint admin_anomaly_proposals_anomaly_type_check
  check (
    anomaly_type = any (
      array[
        'unknown_club'::text,
        'unknown_player'::text,
        'probable_alias'::text,
        'potential_duplicate'::text,
        'divergent_score'::text,
        'inconsistent_standing'::text,
        'unreliable_match_status'::text,
        'stale_season_data'::text,
        'source_inaccessible'::text
      ]
    )
  );

delete from public.admin_editorial_decisions
where entity_type in ('player', 'club');

alter table public.admin_editorial_decisions
  drop constraint if exists admin_editorial_decisions_entity_type_check;

alter table public.admin_editorial_decisions
  add constraint admin_editorial_decisions_entity_type_check
  check (entity_type = any (array['match'::text, 'standing'::text]));

commit;
