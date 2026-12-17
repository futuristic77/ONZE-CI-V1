-- =============================================================================
-- ONZE CI — PROPOSITION ADDITIVE SQL (NON APPLIQUÉE AUTOMATIQUEMENT)
-- Objet : Statistiques individuelles de saison, notes générales ONZE CI (/100)
--         et historique audité des évaluations joueurs (champ vs gardiens).
-- Environnement cible : Supabase STAGING uniquement (jamais Production).
-- =============================================================================

create table if not exists public.player_season_stats (
  id uuid primary key default gen_random_uuid(),
  player_dedupe_key text not null,
  season text not null check (season ~ '^20\d{2}-20\d{2}$'),
  club_slug text not null,
  appearances integer check (appearances is null or appearances >= 0),
  starts integer check (starts is null or starts >= 0),
  minutes_played integer check (minutes_played is null or minutes_played >= 0),
  goals integer check (goals is null or goals >= 0),
  assists integer check (assists is null or assists >= 0),
  assists_verified boolean not null default false,
  yellow_cards integer check (yellow_cards is null or yellow_cards >= 0),
  red_cards integer check (red_cards is null or red_cards >= 0),
  -- Indicateurs spécifiques aux gardiens
  gk_saves integer check (gk_saves is null or gk_saves >= 0),
  gk_goals_conceded integer check (gk_goals_conceded is null or gk_goals_conceded >= 0),
  gk_clean_sheets integer check (gk_clean_sheets is null or gk_clean_sheets >= 0),
  gk_shots_on_target_faced integer check (gk_shots_on_target_faced is null or gk_shots_on_target_faced >= 0),
  source_provenance text not null,
  validation_status text not null default 'pending' check (validation_status in ('validated', 'pending', 'divergent', 'rejected')),
  updated_at timestamptz not null default now(),
  updated_by text,
  unique (player_dedupe_key, season)
);

create table if not exists public.player_evaluations (
  id uuid primary key default gen_random_uuid(),
  player_dedupe_key text not null,
  season text not null check (season ~ '^20\d{2}-20\d{2}$'),
  position_group text not null check (position_group in ('Gardiens', 'Défenseurs', 'Milieux', 'Attaquants')),
  attribute_set text not null check (attribute_set in ('outfield', 'goalkeeper')),
  overall_rating integer check (overall_rating is null or (overall_rating between 40 and 99)),
  evaluation_status text not null default 'unavailable' check (evaluation_status in ('unavailable', 'calculated', 'manual_validated')),
  attributes_json jsonb not null default '{}'::jsonb,
  weights_json jsonb not null default '{}'::jsonb,
  calculation_method text not null,
  justification text,
  validated_by text,
  validated_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (player_dedupe_key, season),
  constraint chk_gk_uses_gk_attributes check (
    (attribute_set = 'goalkeeper' and position_group = 'Gardiens')
    or (attribute_set = 'outfield' and position_group <> 'Gardiens')
  )
);

create table if not exists public.player_evaluation_history (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.player_evaluations(id) on delete cascade,
  player_dedupe_key text not null,
  season text not null,
  overall_rating integer check (overall_rating is null or (overall_rating between 40 and 99)),
  evaluation_status text not null check (evaluation_status in ('unavailable', 'calculated', 'manual_validated')),
  attributes_json jsonb not null default '{}'::jsonb,
  method text not null,
  actor text not null,
  note text not null,
  recorded_at timestamptz not null default now()
);

-- RLS & Garde-fous immuables alignés sur le socle de gouvernance ONZE CI
alter table public.player_season_stats enable row level security;
alter table public.player_evaluations enable row level security;
alter table public.player_evaluation_history enable row level security;

revoke all on table public.player_season_stats from anon, authenticated;
revoke all on table public.player_evaluations from anon, authenticated;
revoke all on table public.player_evaluation_history from anon, authenticated;

-- Lecture publique uniquement pour les données validées (jamais quarantaine / rejeté)
create policy "public_read_validated_player_stats"
  on public.player_season_stats for select
  to anon, authenticated
  using (validation_status = 'validated');

create policy "public_read_validated_player_evaluations"
  on public.player_evaluations for select
  to anon, authenticated
  using (evaluation_status in ('calculated', 'manual_validated'));
