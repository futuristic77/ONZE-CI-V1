begin;

alter table public.football_sync_runs
  add column if not exists players_upserted integer not null default 0;

create table if not exists public.football_players (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'api-football',
  provider_player_id integer not null,
  provider_league_id integer not null,
  season integer not null,
  provider_team_id integer,
  player_name text not null,
  first_name text,
  last_name text,
  age integer,
  birth_date date,
  birth_place text,
  birth_country text,
  nationality text,
  height text,
  weight text,
  injured boolean,
  photo_url text,
  statistics jsonb not null default '[]'::jsonb,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_league_id, season, provider_player_id)
);

create index if not exists football_players_league_season_team_idx
  on public.football_players (provider_league_id, season, provider_team_id);

alter table public.football_players enable row level security;

drop policy if exists "Public can read football players" on public.football_players;
create policy "Public can read football players"
  on public.football_players for select to anon, authenticated using (true);

grant select on public.football_players to anon, authenticated;
grant select, insert, update on public.football_players to service_role;

commit;
