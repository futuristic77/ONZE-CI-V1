import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const API_BASE = "https://v3.football.api-sports.io";
const PROVIDER = "api-football";
const COUNTRY = "Ivory-Coast";
const COMPETITION_NAME = "Ligue 1";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_API_REQUESTS = 20;
const MAX_PAGES_PER_RESOURCE = 10;
const MIN_SYNC_TOKEN_LENGTH = 64;
const MAX_SYNC_TOKEN_LENGTH = 512;

type Json = Record<string, unknown>;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required secret: ${name}`);
  return value;
}

function constantTimeEqual(expected: string, actual: string): boolean {
  if (expected.length > MAX_SYNC_TOKEN_LENGTH || actual.length > MAX_SYNC_TOKEN_LENGTH) return false;

  const encoder = new TextEncoder();
  const expectedBytes = encoder.encode(expected);
  const actualBytes = encoder.encode(actual);
  if (expectedBytes.length > MAX_SYNC_TOKEN_LENGTH || actualBytes.length > MAX_SYNC_TOKEN_LENGTH) return false;
  let difference = expectedBytes.length ^ actualBytes.length;

  for (let index = 0; index < MAX_SYNC_TOKEN_LENGTH; index += 1) {
    difference |= (expectedBytes[index] ?? 0) ^ (actualBytes[index] ?? 0);
  }

  return difference === 0;
}

async function apiGet(path: string, apiKey: string): Promise<Json> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "x-apisports-key": apiKey },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("API-Football returned invalid JSON.");
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("API-Football returned an invalid response.");
  }

  const payload = body as Json;
  const apiErrors = payload.errors;
  const hasApiErrors = Array.isArray(apiErrors)
    ? apiErrors.length > 0
    : apiErrors !== null && typeof apiErrors === "object"
    ? Object.keys(apiErrors).length > 0
    : Boolean(apiErrors);

  if (!response.ok || hasApiErrors) {
    throw new Error(`API-Football request failed (HTTP ${response.status}).`);
  }
  if (!Array.isArray(payload.response)) {
    throw new Error("API-Football response is missing its data array.");
  }

  return payload;
}

async function apiGetAllPages(
  path: string,
  apiKey: string,
  beforeRequest: () => void,
): Promise<Json[]> {
  const rows: Json[] = [];
  let totalPages = 1;

  for (let page = 1; page <= totalPages; page += 1) {
    if (page > MAX_PAGES_PER_RESOURCE) {
      throw new Error("API-Football page limit exceeded.");
    }

    beforeRequest();
    const separator = path.includes("?") ? "&" : "?";
    const payload = await apiGet(`${path}${separator}page=${page}`, apiKey);
    rows.push(...payload.response as Json[]);

    const paging = payload.paging as Json | undefined;
    if (paging?.total !== undefined) {
      const reportedTotal = Number(paging.total);
      if (!Number.isSafeInteger(reportedTotal) || reportedTotal < 1) {
        throw new Error("API-Football returned invalid pagination metadata.");
      }
      if (reportedTotal > MAX_PAGES_PER_RESOURCE) {
        throw new Error("API-Football page limit exceeded.");
      }
      totalPages = reportedTotal;
    }
  }

  return rows;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Méthode POST requise." }, 405);

  let expectedToken: string;
  try {
    expectedToken = requiredEnv("ONZE_SYNC_TOKEN");
    if (
      expectedToken.length < MIN_SYNC_TOKEN_LENGTH
      || expectedToken.length > MAX_SYNC_TOKEN_LENGTH
      || !/^[A-Za-z0-9_-]+$/.test(expectedToken)
    ) {
      return json({ error: "La synchronisation n’est pas configurée." }, 503);
    }
  } catch {
    return json({ error: "La synchronisation n’est pas configurée." }, 503);
  }

  const providedToken = request.headers.get("x-onze-sync-token") ?? "";
  if (!constantTimeEqual(expectedToken, providedToken)) {
    return json({ error: "Non autorisé." }, 401);
  }

  let supabase: ReturnType<typeof createClient>;
  let apiKey: string;
  try {
    supabase = createClient(
      requiredEnv("SUPABASE_URL"),
      requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    apiKey = requiredEnv("API_FOOTBALL_KEY");
  } catch {
    return json({ error: "La synchronisation n’est pas configurée." }, 503);
  }

  let runId: string | null = null;
  let requestsMade = 0;
  let teamsUpserted = 0;
  let fixturesUpserted = 0;
  let standingsUpserted = 0;
  let stage = "création du journal";

  try {
    const { data: run, error: runError } = await supabase
      .from("football_sync_runs")
      .insert({ status: "running", provider: PROVIDER })
      .select("id")
      .single();
    if (runError) throw runError;
    runId = run.id;

    stage = "recherche de la Ligue 1";
    const candidates = await apiGetAllPages(
      `/leagues?country=${encodeURIComponent(COUNTRY)}`,
      apiKey,
      () => {
        if (requestsMade >= MAX_API_REQUESTS) throw new Error("API request budget exceeded.");
        requestsMade += 1;
      },
    );
    const leagueEntry = candidates.find((entry) => {
      const league = entry.league as Json | undefined;
      const country = entry.country as Json | undefined;
      return String(league?.name ?? "").toLowerCase() === "ligue 1"
        && String(country?.name ?? "").toLowerCase().includes("ivory");
    });

    if (!leagueEntry) {
      throw new Error("Ligue 1 de Côte d’Ivoire introuvable dans le catalogue API-Football.");
    }

    const league = leagueEntry.league as Json;
    const country = leagueEntry.country as Json;
    const seasons = (leagueEntry.seasons ?? []) as Json[];
    const selectedSeason =
      seasons.find((item) => item.current === true) ??
      seasons.sort((left, right) => asNumber(right.year) - asNumber(left.year))[0];

    if (!selectedSeason || typeof selectedSeason.year !== "number") {
      throw new Error("Aucune saison exploitable n’est disponible pour la Ligue 1 ivoirienne.");
    }

    const leagueId = asNumber(league.id);
    const season = asNumber(selectedSeason.year);
    if (leagueId < 1) throw new Error("Identifiant Ligue 1 invalide.");
    const coverage = leagueEntry.coverage ?? {};
    stage = "récupération des équipes, rencontres et classements";
    const beforeApiRequest = () => {
      if (requestsMade >= MAX_API_REQUESTS) throw new Error("API request budget exceeded.");
      requestsMade += 1;
    };
    const teamsPayload = await apiGetAllPages(
      `/teams?league=${leagueId}&season=${season}`,
      apiKey,
      beforeApiRequest,
    );
    const fixturesPayload = await apiGetAllPages(
      `/fixtures?league=${leagueId}&season=${season}`,
      apiKey,
      beforeApiRequest,
    );
    const standingsPayload = await apiGetAllPages(
      `/standings?league=${leagueId}&season=${season}`,
      apiKey,
      beforeApiRequest,
    );

    const now = new Date().toISOString();
    const competitionRow = {
      provider: PROVIDER,
      provider_league_id: leagueId,
      name: String(league.name ?? COMPETITION_NAME),
      country: String(country?.name ?? COUNTRY),
      season,
      logo_url: typeof league.logo === "string" ? league.logo : null,
      is_current: selectedSeason.current === true,
      coverage,
      last_synced_at: now,
      updated_at: now,
    };

    stage = "mise à jour de la saison courante";
    const { error: previousSeasonError } = await supabase
      .from("football_competitions")
      .update({ is_current: false, updated_at: now })
      .eq("provider", PROVIDER)
      .eq("provider_league_id", leagueId)
      .neq("season", season);
    if (previousSeasonError) throw previousSeasonError;

    stage = "enregistrement de la compétition";
    const { error: competitionError } = await supabase
      .from("football_competitions")
      .upsert(competitionRow, { onConflict: "provider,provider_league_id,season" });
    if (competitionError) throw competitionError;

    const teamRows = teamsPayload.map((item) => {
      const team = (item.team ?? {}) as Json;
      const venue = (item.venue ?? {}) as Json;
      return {
        provider: PROVIDER,
        provider_team_id: asNumber(team.id),
        name: String(team.name ?? "Équipe inconnue"),
        code: typeof team.code === "string" ? team.code : null,
        country: typeof team.country === "string" ? team.country : null,
        founded: typeof team.founded === "number" ? team.founded : null,
        national: team.national === true,
        logo_url: typeof team.logo === "string" ? team.logo : null,
        venue,
        last_synced_at: now,
        updated_at: now,
      };
    }).filter((row) => row.provider_team_id > 0);

    if (teamRows.length) {
      stage = "enregistrement des équipes";
      const { error } = await supabase.from("football_teams")
        .upsert(teamRows, { onConflict: "provider,provider_team_id" });
      if (error) throw error;
      teamsUpserted = teamRows.length;
    }

    const fixtureRows = fixturesPayload.map((item) => {
      const fixture = (item.fixture ?? {}) as Json;
      const leagueData = (item.league ?? {}) as Json;
      const teams = (item.teams ?? {}) as Json;
      const home = (teams.home ?? {}) as Json;
      const away = (teams.away ?? {}) as Json;
      const goals = (item.goals ?? {}) as Json;
      const score = (item.score ?? {}) as Json;
      const venue = (fixture.venue ?? {}) as Json;
      const status = (fixture.status ?? {}) as Json;
      return {
        provider: PROVIDER,
        provider_fixture_id: asNumber(fixture.id),
        provider_league_id: leagueId,
        season,
        round: typeof leagueData.round === "string" ? leagueData.round : null,
        kickoff_at: typeof fixture.date === "string" ? fixture.date : null,
        timestamp_seconds: typeof fixture.timestamp === "number" ? fixture.timestamp : null,
        timezone: typeof fixture.timezone === "string" ? fixture.timezone : null,
        status_short: String(status.short ?? "NS"),
        status_long: String(status.long ?? "Not Started"),
        elapsed: typeof status.elapsed === "number" ? status.elapsed : null,
        home_team_api_id: asNumber(home.id),
        away_team_api_id: asNumber(away.id),
        home_team_name: String(home.name ?? "Équipe inconnue"),
        away_team_name: String(away.name ?? "Équipe inconnue"),
        home_team_logo: typeof home.logo === "string" ? home.logo : null,
        away_team_logo: typeof away.logo === "string" ? away.logo : null,
        goals_home: typeof goals.home === "number" ? goals.home : null,
        goals_away: typeof goals.away === "number" ? goals.away : null,
        score,
        venue,
        last_synced_at: now,
        updated_at: now,
      };
    }).filter((row) => row.provider_fixture_id > 0);

    if (fixtureRows.length) {
      stage = "enregistrement des rencontres";
      const { error } = await supabase.from("football_fixtures")
        .upsert(fixtureRows, { onConflict: "provider,provider_fixture_id" });
      if (error) throw error;
      fixturesUpserted = fixtureRows.length;
    }

    const standingsRoot = (standingsPayload[0] ?? {}) as Json;
    const leagueBlock = (standingsRoot.league ?? {}) as Json;
    const groups = (leagueBlock.standings ?? []) as Json[][];
    const standingRows = groups.flatMap((group) => group.map((item) => {
      const team = (item.team ?? {}) as Json;
      const all = (item.all ?? {}) as Json;
      const goals = (all.goals ?? {}) as Json;
      return {
        provider: PROVIDER,
        provider_league_id: leagueId,
        season,
        group_name: String(item.group ?? ""),
        rank: asNumber(item.rank),
        team_api_id: asNumber(team.id),
        team_name: String(team.name ?? "Équipe inconnue"),
        team_logo: typeof team.logo === "string" ? team.logo : null,
        points: asNumber(item.points),
        goals_diff: asNumber(item.goalsDiff),
        form: typeof item.form === "string" ? item.form : null,
        played: asNumber(all.played),
        wins: asNumber(all.win),
        draws: asNumber(all.draw),
        losses: asNumber(all.lose),
        goals_for: asNumber(goals.for),
        goals_against: asNumber(goals.against),
        description: typeof item.description === "string" ? item.description : null,
        last_synced_at: now,
        updated_at: now,
      };
    })).filter((row) => row.team_api_id > 0);

    if (standingRows.length) {
      stage = "enregistrement du classement";
      const { error } = await supabase.from("football_standings")
        .upsert(standingRows, {
          onConflict: "provider,provider_league_id,season,group_name,team_api_id",
        });
      if (error) throw error;
      standingsUpserted = standingRows.length;
    }

    const result = {
      competition: competitionRow.name,
      country: competitionRow.country,
      season,
      coverage,
      teams: teamsUpserted,
      fixtures: fixturesUpserted,
      standings: standingsUpserted,
      requestsMade,
    };

    stage = "finalisation du journal";
    const { error: finishError } = await supabase.from("football_sync_runs")
      .update({
        competition_name: competitionRow.name,
        season,
        status: "success",
        requests_made: requestsMade,
        teams_upserted: teamsUpserted,
        fixtures_upserted: fixturesUpserted,
        standings_upserted: standingsUpserted,
        coverage,
        message: "Synchronisation réussie.",
        finished_at: now,
      }).eq("id", runId);
    if (finishError) throw finishError;

    return json({ ok: true, ...result });
  } catch {
    const message = `Échec pendant ${stage}.`;
    if (runId) {
      await supabase.from("football_sync_runs").update({
        status: "error",
        requests_made: requestsMade,
        teams_upserted: teamsUpserted,
        fixtures_upserted: fixturesUpserted,
        standings_upserted: standingsUpserted,
        message,
        finished_at: new Date().toISOString(),
      }).eq("id", runId);
    }
    return json({
      ok: false,
      error: "Synchronisation échouée. Consultez le journal administrateur.",
      requestsMade,
    }, 500);
  }
});
