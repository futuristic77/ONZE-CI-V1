import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const API_BASE = "https://v3.football.api-sports.io";
const PROVIDER = "api-football";
const EXPECTED_LEAGUE_ID = 386;
const EXPECTED_LEAGUE_NAME = "ligue 1";
const DEFAULT_SEASON = 2026;
const SUPPORTED_SEASONS = new Set([2024, 2026]);
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_API_REQUESTS = 45;
const MAX_PAGES_PER_RESOURCE = 30;
const UPSERT_BATCH_SIZE = 100;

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

function redactSecret(message: string, secret: string): string {
  return secret ? message.split(secret).join("[redacted]") : message;
}

function isObject(value: unknown): value is Json {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asObject(value: unknown): Json {
  return isObject(value) ? value : {};
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function normalizeName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isIvoryCoast(value: unknown): boolean {
  const country = normalizeName(value);
  return country === "ivory coast" || country === "cote d ivoire";
}

const PAGINATED_ENDPOINTS = new Set(["/teams", "/fixtures", "/standings", "/players"]);

type ProviderFailureKind = "provider_restricted" | "provider_error" | "invalid_response";

class ApiProviderError extends Error {
  constructor(
    readonly httpStatus: number | null,
    readonly kind: ProviderFailureKind,
    message: string,
    readonly endpoint: string | null = null,
  ) {
    super(message);
    this.name = "ApiProviderError";
  }
}

function hasFixtureCoverage(value: unknown): boolean {
  if (value === true) return true;
  if (!isObject(value)) return false;
  return Object.values(value).some((indicator) => indicator === true);
}

function coverageStatus(value: unknown): "available" | "incomplete" | "unavailable" | "unknown" {
  if (value === true) return "available";
  if (value === false || value == null) return "unavailable";
  if (!isObject(value)) return "unknown";
  const indicators = Object.values(value).filter((indicator) => typeof indicator === "boolean");
  if (indicators.length === 0) return "unknown";
  const availableCount = indicators.filter(Boolean).length;
  if (availableCount === 0) return "unavailable";
  return availableCount === indicators.length ? "available" : "incomplete";
}

function providerErrorMessages(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (isObject(value)) {
    return Object.values(value).flatMap((item) => {
      if (typeof item === "string" || typeof item === "number") return [String(item)];
      if (Array.isArray(item)) return item.map((entry) => String(entry));
      return [];
    }).filter(Boolean);
  }
  return value ? [String(value)] : [];
}

function classifyProviderFailure(message: string): ProviderFailureKind {
  return /plan|subscription|upgrade|do not have access|not allowed|access to this season/i.test(message)
    ? "provider_restricted"
    : "provider_error";
}

async function apiGet(path: string, apiKey: string): Promise<Json> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers: { "x-apisports-key": apiKey },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiProviderError(null, "provider_error", "Échec réseau ou délai dépassé.", path);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiProviderError(response.status, "invalid_response", "API-Football returned invalid JSON.", path);
  }

  if (!isObject(body)) {
    throw new ApiProviderError(response.status, "invalid_response", "API-Football returned an invalid response.", path);
  }

  const messages = providerErrorMessages(body.errors);
  if (!response.ok || messages.length > 0) {
    const message = redactSecret(messages.join("; ").slice(0, 500) || `HTTP ${response.status}`, apiKey);
    throw new ApiProviderError(response.status, classifyProviderFailure(message), message, path);
  }
  if (!Array.isArray(body.response)) {
    throw new ApiProviderError(response.status, "invalid_response", "API-Football response is missing its data array.", path);
  }

  return { ...body, _httpStatus: response.status };
}

async function apiGetAllPages(
  path: string,
  apiKey: string,
  beforeRequest: () => void,
): Promise<Json[]> {
  const endpoint = path.split("?", 1)[0];
  if (!PAGINATED_ENDPOINTS.has(endpoint)) {
    throw new Error(`Pagination is not supported for ${endpoint}.`);
  }

  const rows: Json[] = [];
  let totalPages = 1;

  for (let page = 1; page <= totalPages; page += 1) {
    if (page > MAX_PAGES_PER_RESOURCE) throw new Error("API-Football page limit exceeded.");

    beforeRequest();
    const separator = path.includes("?") ? "&" : "?";
    const payload = await apiGet(`${path}${separator}page=${page}`, apiKey);
    rows.push(...payload.response.filter(isObject));

    const paging = asObject(payload.paging);
    if (paging.total !== undefined) {
      const reportedTotal = Number(paging.total);
      const currentPage = Number(paging.current ?? page);
      if (!Number.isSafeInteger(reportedTotal) || reportedTotal < 0) {
        throw new ApiProviderError(200, "invalid_response", "API-Football returned invalid pagination metadata.");
      }
      if (!Number.isSafeInteger(currentPage) || currentPage !== page) {
        throw new ApiProviderError(200, "invalid_response", "API-Football returned inconsistent pagination metadata.");
      }
      if (reportedTotal > MAX_PAGES_PER_RESOURCE) {
        throw new ApiProviderError(200, "invalid_response", "API-Football page limit exceeded.");
      }
      totalPages = reportedTotal;
    }
  }

  return rows;
}

function withoutRows<T extends { rows: Json[] }>(report: T) {
  const availability = { ...report };
  delete availability.rows;
  return availability;
}

async function probePagedEndpoint(
  endpoint: string,
  season: number,
  apiKey: string,
  beforeRequest: () => void,
  coverage: unknown,
) {
  const pagedPath = `${endpoint}?league=${EXPECTED_LEAGUE_ID}&season=${season}`;
  try {
    const rows = await apiGetAllPages(pagedPath, apiKey, beforeRequest);
    return {
      endpoint: `GET ${pagedPath}`,
      status: rows.length > 0 ? "available" : "unavailable",
      httpStatus: 200,
      records: rows.length,
      declaredCoverage: coverageStatus(coverage),
      error: rows.length > 0 ? null : "L’API a répondu sans enregistrement pour cette saison.",
      rows,
    };
  } catch (error) {
    const providerError = error instanceof ApiProviderError ? error : null;
    return {
      endpoint: `GET ${pagedPath}`,
      status: providerError?.kind === "provider_restricted" ? "provider_restricted" : "unavailable",
      httpStatus: providerError?.httpStatus ?? null,
      records: 0,
      declaredCoverage: coverageStatus(coverage),
      error: providerError?.message ?? "Échec réseau ou limite de requêtes API-Football.",
      rows: [] as Json[],
    };
  }
}

function parseBirthDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value;
}

function splitIntoBatches<T>(rows: T[], batchSize: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < rows.length; index += batchSize) {
    batches.push(rows.slice(index, index + batchSize));
  }
  return batches;
}

Deno.serve(async (request) => {
  const dryRun = request.headers.get("x-onze-sync-dry-run") !== "false";
  const dryRunFailure = (error: string, stage: string, status: number) =>
    json({ ok: false, dryRun, writesPerformed: false, error, stage }, status);

  if (request.method !== "POST") {
    return dryRunFailure("Méthode POST requise.", "validation de la requête", 405);
  }

  const requestedSeason = Number(request.headers.get("x-onze-sync-season") ?? DEFAULT_SEASON);
  if (!SUPPORTED_SEASONS.has(requestedSeason)) {
    return json({
      ok: false,
      dryRun,
      writesPerformed: false,
      error: "Saison non prise en charge.",
      stage: "validation de la saison",
      supportedSeasons: [...SUPPORTED_SEASONS],
    }, 400);
  }
  const season = requestedSeason;

  let apiKey = "";
  try {
    apiKey = Deno.env.get("API_FOOTBALL_KEY")?.trim() ?? "";
  } catch {
    return dryRunFailure("Secret serveur API_FOOTBALL_KEY manquant ou inaccessible.", "configuration du serveur", 503);
  }
  if (!apiKey) {
    return dryRunFailure("Secret serveur API_FOOTBALL_KEY manquant ou vide.", "configuration du serveur", 503);
  }

  let supabase: ReturnType<typeof createClient>;
  try {
    supabase = createClient(
      requiredEnv("SUPABASE_URL"),
      requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
  } catch {
    return dryRunFailure("La configuration Supabase serveur est incomplète.", "configuration du serveur", 503);
  }

  let runId: string | null = null;
  let requestsMade = 0;
  let teamsUpserted = 0;
  let playersUpserted = 0;
  let fixturesUpserted = 0;
  let standingsUpserted = 0;
  let stage = "création du journal";

  const beforeApiRequest = () => {
    if (requestsMade >= MAX_API_REQUESTS) throw new Error("API request budget exceeded.");
    requestsMade += 1;
  };

  try {
    {
      stage = "validation en lecture seule de la Ligue 1 LONACI";
      beforeApiRequest();
      const leaguePayload = await apiGet(`/leagues?id=${EXPECTED_LEAGUE_ID}`, apiKey);
      const leagueEntries = leaguePayload.response.filter(isObject);
      const leagueEntry = leagueEntries.find((entry) => {
        const league = asObject(entry.league);
        const country = asObject(entry.country);
        return asNumber(league.id) === EXPECTED_LEAGUE_ID
          && normalizeName(league.name) === EXPECTED_LEAGUE_NAME
          && isIvoryCoast(country.name);
      });
      if (!leagueEntry) {
        return json({
          ok: false,
          dryRun: true,
          writesPerformed: false,
          error: "L’API ne confirme pas la Ligue 1 LONACI (ID 386).",
        }, 502);
      }

      const league = asObject(leagueEntry.league);
      const country = asObject(leagueEntry.country);
      const seasons = Array.isArray(leagueEntry.seasons)
        ? leagueEntry.seasons.filter(isObject)
        : [];
      const selectedSeason = seasons.find((item) =>
        item.year === season && (season !== DEFAULT_SEASON || item.current === true)
      );
      if (!selectedSeason) {
        return json({
          ok: false,
          dryRun: true,
          writesPerformed: false,
          error: `La saison ${season} n’apparaît pas dans le catalogue API-Football.`,
        }, 502);
      }

      let seasonProbe: Json | null = null;
      let seasonProbeError: ApiProviderError | null = null;
      beforeApiRequest();
      try {
        seasonProbe = await apiGet(
          `/leagues?id=${EXPECTED_LEAGUE_ID}&season=${season}`,
          apiKey,
        );
      } catch (error) {
        if (!dryRun) throw error;
        seasonProbeError = error instanceof ApiProviderError
          ? error
          : new ApiProviderError(null, "provider_error", "Échec de la requête saison API-Football.");
      }
      const seasonEntries = Array.isArray(seasonProbe?.response)
        ? seasonProbe.response.filter(isObject)
        : [];
      const seasonStatus = seasonProbeError?.kind === "provider_restricted"
        ? "provider_restricted"
        : seasonEntries.length > 0
        ? "available"
        : "unavailable";

      if (dryRun) {
        stage = "sondage API-Football en lecture seule";
        const declaredCoverage = asObject(leagueEntry.coverage);
        const [teamsReport, fixturesReport, standingsReport] = await Promise.all([
          probePagedEndpoint("/teams", season, apiKey, beforeApiRequest, null),
          probePagedEndpoint("/fixtures", season, apiKey, beforeApiRequest, declaredCoverage.fixtures),
          probePagedEndpoint("/standings", season, apiKey, beforeApiRequest, declaredCoverage.standings),
        ]);
        const fixtureRows = fixturesReport.rows;
        const teamIds = teamsReport.rows.map((item) => asNumber(asObject(item.team).id)).filter((id) => id > 0);
        const fixtureIds = fixtureRows.map((item) => asNumber(asObject(item.fixture).id)).filter((id) => id > 0);
        const standingEntries = standingsReport.rows.flatMap((item) => {
          const leagueData = asObject(item.league);
          const groups = Array.isArray(leagueData.standings) ? leagueData.standings : [];
          return groups.flatMap((group) => Array.isArray(group) ? group.filter(isObject) : []);
        });
        const standingIds = standingEntries.map((item) => asNumber(asObject(item.team).id)).filter((id) => id > 0);
        const countDuplicates = (values: number[]) => values.length - new Set(values).size;
        const teamIdSet = new Set(teamIds);
        const missingFixtureTeams = [...new Set(fixtureRows.flatMap((item) => {
          const teams = asObject(item.teams);
          return [asNumber(asObject(teams.home).id), asNumber(asObject(teams.away).id)]
            .filter((id) => id > 0 && !teamIdSet.has(id));
        }))];
        const missingStandingTeams = [...new Set(standingEntries.map((item) => asNumber(asObject(item.team).id))
          .filter((id) => id > 0 && !teamIdSet.has(id)))];
        const malformedTeams = teamsReport.rows.filter((item) => {
          const team = asObject(item.team);
          return asNumber(team.id) < 1 || typeof team.name !== "string" || !team.name.trim();
        }).length;
        const malformedFixtures = fixtureRows.filter((item) => {
          const fixture = asObject(item.fixture);
          const leagueData = asObject(item.league);
          const teams = asObject(item.teams);
          return asNumber(fixture.id) < 1
            || asNumber(leagueData.id) !== EXPECTED_LEAGUE_ID
            || asNumber(leagueData.season) !== season
            || asNumber(asObject(teams.home).id) < 1
            || asNumber(asObject(teams.away).id) < 1
            || typeof asObject(fixture.status).short !== "string";
        }).length;
        const malformedStandings = standingEntries.filter((item) => {
          const team = asObject(item.team);
          return asNumber(team.id) < 1 || typeof team.name !== "string" || !team.name.trim()
            || asNumber(item.rank) < 1;
        }).length;
        stage = "contrôle d'intégrité Supabase en lecture seule";
        const [existingCompetition, existingTeams, existingFixtures, existingStandings] = await Promise.all([
          supabase.from("football_competitions").select("id", { count: "exact", head: true })
            .eq("provider", PROVIDER).eq("provider_league_id", EXPECTED_LEAGUE_ID).eq("season", season),
          teamIds.length ? supabase.from("football_teams").select("provider_team_id")
            .eq("provider", PROVIDER).in("provider_team_id", [...new Set(teamIds)])
            : Promise.resolve({ data: [], error: null }),
          fixtureIds.length ? supabase.from("football_fixtures").select("provider_fixture_id")
            .eq("provider", PROVIDER).in("provider_fixture_id", [...new Set(fixtureIds)])
            : Promise.resolve({ data: [], error: null }),
          standingIds.length ? supabase.from("football_standings").select("group_name,team_api_id")
            .eq("provider", PROVIDER).eq("provider_league_id", EXPECTED_LEAGUE_ID).eq("season", season)
            .in("team_api_id", [...new Set(standingIds)])
            : Promise.resolve({ data: [], error: null }),
        ]);
        const existingReadError = existingCompetition.error ?? existingTeams.error
          ?? existingFixtures.error ?? existingStandings.error;
        if (existingReadError) throw new Error("Impossible de vérifier l’état Supabase en lecture seule.");
        stage = "synthèse du Dry-run en lecture seule";
        const completedResults = fixtureRows.filter((item) => {
          const goals = asObject(item.goals);
          const status = asObject(asObject(item.fixture).status);
          return goals.home !== null && goals.home !== undefined
            && goals.away !== null && goals.away !== undefined
            && typeof status.short === "string"
            && ["FT", "AET", "PEN"].includes(status.short);
        }).length;
        const integrity = {
          duplicates: {
            teams: countDuplicates(teamIds),
            fixtures: countDuplicates(fixtureIds),
            standings: countDuplicates(standingIds),
          },
          missingRelations: { fixtureTeamIds: missingFixtureTeams, standingTeamIds: missingStandingTeams },
          malformedRows: { teams: malformedTeams, fixtures: malformedFixtures, standings: malformedStandings },
          existing: {
            competition: existingCompetition.count ?? 0,
            teamsMatchingProviderIds: existingTeams.data?.length ?? 0,
            fixturesMatchingProviderIds: existingFixtures.data?.length ?? 0,
            standingsMatchingTeamIds: existingStandings.data?.length ?? 0,
          },
          planned: {
            competition: existingCompetition.count ? 0 : 1,
            teams: Math.max(0, new Set(teamIds).size - (existingTeams.data?.length ?? 0)),
            fixtures: Math.max(0, new Set(fixtureIds).size - (existingFixtures.data?.length ?? 0)),
            standings: Math.max(0, standingEntries.length - (existingStandings.data?.length ?? 0)),
          },
        };
        const integrityOk = Object.values(integrity.duplicates).every((count) => count === 0)
          && missingFixtureTeams.length === 0 && missingStandingTeams.length === 0
          && malformedTeams === 0 && malformedFixtures === 0 && malformedStandings === 0;
        const teamsAvailability = { ...withoutRows(teamsReport), databaseMatches: integrity.existing.teamsMatchingProviderIds };
        const fixturesAvailability = { ...withoutRows(fixturesReport), databaseMatches: integrity.existing.fixturesMatchingProviderIds };
        const standingsAvailability = { ...withoutRows(standingsReport), databaseMatches: integrity.existing.standingsMatchingTeamIds };
        const resultsReport = {
          endpoint: `Dérivé de ${fixturesReport.endpoint}`,
          status: fixturesReport.status === "provider_restricted"
            ? "provider_restricted"
            : completedResults > 0
            ? "available"
            : fixturesReport.records > 0
            ? "incomplete"
            : "unavailable",
          httpStatus: fixturesReport.httpStatus,
          records: completedResults,
          declaredCoverage: fixturesReport.declaredCoverage,
          error: completedResults > 0 ? null : "Aucun résultat final avec scores n’a été retourné.",
        };
        const reports = {
          season: {
            endpoint: `GET /leagues?id=${EXPECTED_LEAGUE_ID}&season=${season}`,
            status: seasonStatus,
            httpStatus: seasonProbeError?.httpStatus ?? asNumber(seasonProbe?._httpStatus, 200),
            records: seasonEntries.length,
            error: seasonProbeError?.message ?? (seasonEntries.length ? null : "Aucune entrée retournée pour la saison."),
          },
          teams: teamsAvailability,
          fixtures: fixturesAvailability,
          results: resultsReport,
          standings: standingsAvailability,
        };
        const restrictions = Object.entries(reports)
          .filter(([, report]) => report.status === "provider_restricted")
          .map(([name, report]) => ({ dataset: name, endpoint: report.endpoint, season: season, error: report.error }));
        const unavailable = Object.values(reports).some((report) =>
          report.status === "unavailable" || report.status === "incomplete"
        );
        const outcome = restrictions.length > 0
          ? "provider_restricted"
          : unavailable || seasonStatus !== "available" || !integrityOk
          ? "incomplete"
          : "ready";
        const responseStatus = restrictions.length > 0
          ? 503
          : !integrityOk
          ? 422
          : outcome === "ready"
          ? 200
          : 502;
        const error = outcome === "ready"
          ? undefined
          : restrictions.length > 0
          ? "API-Football a restreint l’accès à une ou plusieurs ressources."
          : !integrityOk
          ? "Les contrôles d’intégrité ont détecté des anomalies dans les données reçues."
          : "Le Dry-run n’a pas obtenu toutes les données attendues.";

        return json({
          ok: outcome === "ready",
          dryRun: true,
          writesPerformed: false,
          ...(error ? { error } : {}),
          stage,
          outcome,
          competition: {
            name: String(league.name),
            country: String(country.name),
            leagueId: EXPECTED_LEAGUE_ID,
          },
          season: season,
          seasonListedInCatalog: true,
          availability: reports,
          integrity,
          integrityOk,
          restrictions,
          requestsMade,
        }, responseStatus);
      }

      const seasonDataAccessible = seasonStatus === "available";
      if (!seasonDataAccessible) {
        return json({
          ok: false,
          dryRun: false,
          writesPerformed: false,
          outcome: seasonStatus,
          error: seasonProbeError?.message ?? `La saison ${season} n’est pas accessible via API-Football.`,
          endpoint: `/leagues?id=${EXPECTED_LEAGUE_ID}&season=${season}`,
          season: season,
          httpStatus: seasonProbeError?.httpStatus ?? asNumber(seasonProbe?._httpStatus, 200),
          requestsMade,
        }, 503);
      }
    }

    if (dryRun) {
      return dryRunFailure(
        "Le Dry-run a été arrêté par la garde avant toute opération d’écriture.",
        "garde de sécurité avant écriture",
        500,
      );
    }

    const { data: run, error: runError } = await supabase
      .from("football_sync_runs")
      .insert({ status: "running", provider: PROVIDER })
      .select("id")
      .single();
    if (runError) throw runError;
    runId = run.id;

    stage = "vérification de la compétition Ivory Coast – Ligue 1";
    beforeApiRequest();
    const productionLeaguePayload = await apiGet(`/leagues?id=${EXPECTED_LEAGUE_ID}`, apiKey);
    const leagueEntries = productionLeaguePayload.response.filter(isObject);
    const leagueEntry = leagueEntries.find((entry) => {
      const league = asObject(entry.league);
      const country = asObject(entry.country);
      return asNumber(league.id) === EXPECTED_LEAGUE_ID
        && normalizeName(league.name) === EXPECTED_LEAGUE_NAME
        && isIvoryCoast(country.name);
    });

    if (!leagueEntry) {
      throw new Error("L’ID 386 ne correspond pas à Ivory Coast – Ligue 1 dans le catalogue API-Football.");
    }

    const league = asObject(leagueEntry.league);
    const country = asObject(leagueEntry.country);
    const seasons = Array.isArray(leagueEntry.seasons)
      ? leagueEntry.seasons.filter(isObject)
      : [];
    const selectedSeason = seasons.find((item) =>
        item.year === season && (season !== DEFAULT_SEASON || item.current === true)
      );
    if (!selectedSeason || !Number.isSafeInteger(selectedSeason.year)) {
      throw new Error(`La saison ${season} de la Ligue 1 (ID 386) n’est pas confirmée par l’API.`);
    }

    const leagueId = asNumber(league.id);
    if (leagueId !== EXPECTED_LEAGUE_ID) throw new Error("Identifiant de compétition inattendu.");

    const coverage = asObject(leagueEntry.coverage);
    const fixturesCovered = hasFixtureCoverage(coverage.fixtures);
    const standingsCovered = coverage.standings === true;
    const playersCovered = season !== 2024 && coverage.players === true;

    stage = "récupération des équipes et des données couvertes";
    const teamsPayload = await apiGetAllPages(
      `/teams?league=${leagueId}&season=${season}`,
      apiKey,
      beforeApiRequest,
    );
    const fixturesPayload = fixturesCovered
      ? await apiGetAllPages(
        `/fixtures?league=${leagueId}&season=${season}`,
        apiKey,
        beforeApiRequest,
      )
      : [];
    const standingsPayload = standingsCovered
      ? await apiGetAllPages(
        `/standings?league=${leagueId}&season=${season}`,
        apiKey,
        beforeApiRequest,
      )
      : [];
    const playersPayload = playersCovered
      ? await apiGetAllPages(
        `/players?league=${leagueId}&season=${season}`,
        apiKey,
        beforeApiRequest,
      )
      : [];

    const now = new Date().toISOString();
    const competitionRow = {
      provider: PROVIDER,
      provider_league_id: leagueId,
      name: String(league.name),
      country: String(country.name),
      season,
      logo_url: asNullableString(league.logo),
      is_current: season === DEFAULT_SEASON && selectedSeason.current === true,
      coverage,
      last_synced_at: now,
      updated_at: now,
    };

    if (season === DEFAULT_SEASON) {
      stage = "mise à jour de la saison courante";
      const { error: previousSeasonError } = await supabase
        .from("football_competitions")
        .update({ is_current: false, updated_at: now })
        .eq("provider", PROVIDER)
        .eq("provider_league_id", EXPECTED_LEAGUE_ID)
        .neq("season", season);
      if (previousSeasonError) throw previousSeasonError;
    }

    stage = "enregistrement de la compétition";
    const { error: competitionError } = await supabase
      .from("football_competitions")
      .upsert(competitionRow, { onConflict: "provider,provider_league_id,season" });
    if (competitionError) throw competitionError;

    const teamRows = teamsPayload.map((item) => {
      const team = asObject(item.team);
      const venue = asObject(item.venue);
      return {
        provider: PROVIDER,
        provider_team_id: asNumber(team.id),
        name: String(team.name ?? ""),
        code: asNullableString(team.code),
        country: asNullableString(team.country),
        founded: Number.isSafeInteger(team.founded) ? team.founded : null,
        national: team.national === true,
        logo_url: asNullableString(team.logo),
        venue,
        last_synced_at: now,
        updated_at: now,
      };
    }).filter((row) => row.provider_team_id > 0 && row.name.length > 0);

    if (teamRows.length) {
      stage = "enregistrement des équipes";
      const { error, count } = await supabase.from("football_teams")
        .upsert(teamRows, {
          onConflict: "provider,provider_team_id",
          count: "exact",
          ...(season === 2024 ? { ignoreDuplicates: true } : {}),
        });
      if (error) throw error;
      teamsUpserted = count ?? teamRows.length;
    }

    const fixtureRows = fixturesPayload.flatMap((item) => {
      const fixture = asObject(item.fixture);
      const leagueData = asObject(item.league);
      if (asNumber(leagueData.id) !== leagueId || asNumber(leagueData.season) !== season) return [];
      const teams = asObject(item.teams);
      const home = asObject(teams.home);
      const away = asObject(teams.away);
      const goals = asObject(item.goals);
      const score = asObject(item.score);
      const status = asObject(fixture.status);
      const venue = asObject(fixture.venue);
      const fixtureId = asNumber(fixture.id);
      if (fixtureId < 1 || asNumber(home.id) < 1 || asNumber(away.id) < 1) return [];

      return [{
        provider: PROVIDER,
        provider_fixture_id: fixtureId,
        provider_league_id: leagueId,
        season,
        round: asNullableString(leagueData.round),
        kickoff_at: asNullableString(fixture.date),
        timestamp_seconds: Number.isSafeInteger(fixture.timestamp) ? fixture.timestamp : null,
        timezone: asNullableString(fixture.timezone),
        status_short: String(status.short ?? ""),
        status_long: String(status.long ?? ""),
        elapsed: Number.isSafeInteger(status.elapsed) ? status.elapsed : null,
        home_team_api_id: asNumber(home.id),
        away_team_api_id: asNumber(away.id),
        home_team_name: String(home.name ?? ""),
        away_team_name: String(away.name ?? ""),
        home_team_logo: asNullableString(home.logo),
        away_team_logo: asNullableString(away.logo),
        goals_home: Number.isSafeInteger(goals.home) ? goals.home : null,
        goals_away: Number.isSafeInteger(goals.away) ? goals.away : null,
        score,
        venue,
        last_synced_at: now,
        updated_at: now,
      }];
    });

    if (fixtureRows.length) {
      stage = "enregistrement des rencontres et résultats";
      const { error } = await supabase.from("football_fixtures")
        .upsert(fixtureRows, { onConflict: "provider,provider_fixture_id" });
      if (error) throw error;
      fixturesUpserted = fixtureRows.length;
    }

    const standingsRoot = asObject(standingsPayload[0]);
    const leagueBlock = asObject(standingsRoot.league);
    const standingGroups = Array.isArray(leagueBlock.standings)
      ? leagueBlock.standings.filter(Array.isArray) as Json[][]
      : [];
    const standingsMatch = asNumber(leagueBlock.id) === leagueId
      && asNumber(leagueBlock.season) === season;
    const standingRows = standingsMatch
      ? standingGroups.flatMap((group) => group.filter(isObject).map((item) => {
        const team = asObject(item.team);
        const all = asObject(item.all);
        const goals = asObject(all.goals);
        return {
          provider: PROVIDER,
          provider_league_id: leagueId,
          season,
          group_name: String(item.group ?? ""),
          rank: asNumber(item.rank),
          team_api_id: asNumber(team.id),
          team_name: String(team.name ?? ""),
          team_logo: asNullableString(team.logo),
          points: asNumber(item.points),
          goals_diff: asNumber(item.goalsDiff),
          form: asNullableString(item.form),
          played: asNumber(all.played),
          wins: asNumber(all.win),
          draws: asNumber(all.draw),
          losses: asNumber(all.lose),
          goals_for: asNumber(goals.for),
          goals_against: asNumber(goals.against),
          description: asNullableString(item.description),
          last_synced_at: now,
          updated_at: now,
        };
      }).filter((row) => row.team_api_id > 0 && row.team_name.length > 0))
      : [];

    if (standingRows.length) {
      stage = "enregistrement du classement";
      const { error } = await supabase.from("football_standings")
        .upsert(standingRows, {
          onConflict: "provider,provider_league_id,season,group_name,team_api_id",
        });
      if (error) throw error;
      standingsUpserted = standingRows.length;
    }

    const playerRowsById = new Map<number, Json>();
    if (playersCovered) {
      for (const item of playersPayload) {
        const player = asObject(item.player);
        const playerId = asNumber(player.id);
        const playerName = asNullableString(player.name);
        const statistics = Array.isArray(item.statistics)
          ? item.statistics.filter(isObject).filter((stat) => {
            const leagueData = asObject(stat.league);
            return asNumber(leagueData.id) === leagueId && asNumber(leagueData.season) === season;
          })
          : [];
        if (playerId < 1 || !playerName || statistics.length === 0) continue;

        const firstStatistic = asObject(statistics[0]);
        const team = asObject(firstStatistic.team);
        const birth = asObject(player.birth);
        playerRowsById.set(playerId, {
          provider: PROVIDER,
          provider_player_id: playerId,
          provider_league_id: leagueId,
          season,
          provider_team_id: asNumber(team.id) > 0 ? asNumber(team.id) : null,
          player_name: playerName,
          first_name: asNullableString(player.firstname),
          last_name: asNullableString(player.lastname),
          age: Number.isSafeInteger(player.age) ? player.age : null,
          birth_date: parseBirthDate(birth.date),
          birth_place: asNullableString(birth.place),
          birth_country: asNullableString(birth.country),
          nationality: asNullableString(player.nationality),
          height: asNullableString(player.height),
          weight: asNullableString(player.weight),
          injured: typeof player.injured === "boolean" ? player.injured : null,
          photo_url: asNullableString(player.photo),
          statistics,
          last_synced_at: now,
          updated_at: now,
        });
      }
    }

    const playerRows = [...playerRowsById.values()];
    if (playerRows.length) {
      stage = "enregistrement des joueurs disponibles";
      for (const batch of splitIntoBatches(playerRows, UPSERT_BATCH_SIZE)) {
        const { error } = await supabase.from("football_players")
          .upsert(batch, {
            onConflict: "provider,provider_league_id,season,provider_player_id",
          });
        if (error) throw error;
      }
      playersUpserted = playerRows.length;
    }

    const resultsAvailable = fixturesCovered;
    const completedResults = fixtureRows.filter((row) =>
      row.goals_home !== null && row.goals_away !== null
    ).length;
    const availability = {
      teams: { queried: true, records: teamsUpserted },
      fixtures: { covered: fixturesCovered, records: fixturesUpserted },
      results: { covered: resultsAvailable, records: completedResults },
      standings: { covered: standingsCovered, records: standingsUpserted },
      players: { covered: playersCovered, records: playersUpserted },
    };
    const isPartial = !fixturesCovered || !standingsCovered || (season === DEFAULT_SEASON && !playersCovered);
    const finalStatus = isPartial ? "partial" : "success";
    const result = {
      competition: competitionRow.name,
      country: competitionRow.country,
      leagueId,
      season,
      coverage,
      availability,
      teams: teamsUpserted,
      players: playersUpserted,
      fixtures: fixturesUpserted,
      standings: standingsUpserted,
      requestsMade,
    };

    stage = "finalisation du journal";
    const { error: finishError } = await supabase.from("football_sync_runs")
      .update({
        competition_name: competitionRow.name,
        season,
        status: finalStatus,
        requests_made: requestsMade,
        teams_upserted: teamsUpserted,
        players_upserted: playersUpserted,
        fixtures_upserted: fixturesUpserted,
        standings_upserted: standingsUpserted,
        coverage,
        message: isPartial
          ? "Synchronisation partielle : certaines données ne sont pas couvertes par API-Football pour cette saison."
          : "Synchronisation réussie.",
        finished_at: now,
      }).eq("id", runId);
    if (finishError) throw finishError;

    return json({ ok: true, status: finalStatus, ...result });
  } catch (error) {
    const providerError = error instanceof ApiProviderError ? error : null;
    const restricted = providerError?.kind === "provider_restricted";
    const safeProviderMessage = providerError
      ? redactSecret(providerError.message, apiKey)
      : "";
    const message = restricted
      ? `API-Football refuse l’accès au endpoint ${providerError.endpoint ?? stage} pour la saison ${season}: ${safeProviderMessage}`
      : `Échec pendant ${stage}.`;
    if (runId) {
      await supabase.from("football_sync_runs").update({
        status: "error",
        requests_made: requestsMade,
        teams_upserted: teamsUpserted,
        players_upserted: playersUpserted,
        fixtures_upserted: fixturesUpserted,
        standings_upserted: standingsUpserted,
        message,
        finished_at: new Date().toISOString(),
      }).eq("id", runId);
    }
    const errorMessage = providerError
      ? `API-Football a échoué pendant ${stage}: ${safeProviderMessage}`
      : `Erreur imprévue pendant ${stage}.`;
    const status = providerError
      ? restricted ? 503 : 502
      : 500;
    return json({
      ok: false,
      ...(dryRun ? { dryRun: true, writesPerformed: false } : {}),
      error: errorMessage,
      stage,
      ...(providerError ? {
        endpoint: providerError.endpoint,
        season,
        httpStatus: providerError.httpStatus,
      } : {}),
      requestsMade,
    }, status);
  }
});
