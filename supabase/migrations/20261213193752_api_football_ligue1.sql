begin;
create extension if not exists pgcrypto;

create table if not exists public.football_competitions (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'api-football',
  provider_league_id integer not null,
  name text not null,
  country text not null,
  season integer not null,
  logo_url text,
  is_current boolean not null default false,
  coverage jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_league_id, season)
);

create table if not exists public.football_teams (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'api-football',
  provider_team_id integer not null,
  name text not null,
  code text,
  country text,
  founded integer,
  national boolean not null default false,
  logo_url text,
  venue jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_team_id)
);

create table if not exists public.football_fixtures (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'api-football',
  provider_fixture_id integer not null,
  provider_league_id integer not null,
  season integer not null,
  round text,
  kickoff_at timestamptz,
  timestamp_seconds bigint,
  timezone text,
  status_short text,
  status_long text,
  elapsed integer,
  home_team_api_id integer not null,
  away_team_api_id integer not null,
  home_team_name text not null,
  away_team_name text not null,
  home_team_logo text,
  away_team_logo text,
  goals_home integer,
  goals_away integer,
  score jsonb not null default '{}'::jsonb,
  venue jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_fixture_id)
);

create index if not exists football_fixtures_league_kickoff_idx
  on public.football_fixtures (provider_league_id, season, kickoff_at);

create table if not exists public.football_standings (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'api-football',
  provider_league_id integer not null,
  season integer not null,
  group_name text not null default '',
  rank integer not null,
  team_api_id integer not null,
  team_name text not null,
  team_logo text,
  points integer not null default 0,
  goals_diff integer not null default 0,
  form text,
  played integer not null default 0,
  wins integer not null default 0,
  draws integer not null default 0,
  losses integer not null default 0,
  goals_for integer not null default 0,
  goals_against integer not null default 0,
  description text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_league_id, season, group_name, team_api_id)
);

create table if not exists public.football_sync_runs (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'api-football',
  competition_name text,
  season integer,
  status text not null check (status in ('running', 'success', 'partial', 'error')),
  requests_made integer not null default 0,
  teams_upserted integer not null default 0,
  fixtures_upserted integer not null default 0,
  standings_upserted integer not null default 0,
  coverage jsonb not null default '{}'::jsonb,
  message text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

alter table public.football_competitions enable row level security;
alter table public.football_teams enable row level security;
alter table public.football_fixtures enable row level security;
alter table public.football_standings enable row level security;
alter table public.football_sync_runs enable row level security;

drop policy if exists "Public can read football competitions" on public.football_competitions;
create policy "Public can read football competitions"
  on public.football_competitions for select to anon, authenticated using (true);

drop policy if exists "Public can read football teams" on public.football_teams;
create policy "Public can read football teams"
  on public.football_teams for select to anon, authenticated using (true);

drop policy if exists "Public can read football fixtures" on public.football_fixtures;
create policy "Public can read football fixtures"
  on public.football_fixtures for select to anon, authenticated using (true);

drop policy if exists "Public can read football standings" on public.football_standings;
create policy "Public can read football standings"
  on public.football_standings for select to anon, authenticated using (true);

drop policy if exists "Admins can read football sync runs" on public.football_sync_runs;
create policy "Admins can read football sync runs"
  on public.football_sync_runs for select to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

grant select on public.football_competitions, public.football_teams,
  public.football_fixtures, public.football_standings to anon, authenticated;
grant select on public.football_sync_runs to authenticated;
grant select, insert, update on public.football_competitions,
  public.football_teams, public.football_fixtures, public.football_standings,
  public.football_sync_runs to service_role;
commit;
