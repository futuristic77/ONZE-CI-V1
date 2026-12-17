import fs from 'node:fs'
import crypto from 'node:crypto'
import { createFileRoute } from '@tanstack/react-router'
import { createStagingPgClient } from '@/lib/server/staging-pg'
import { inspectStagingEnvBridge, redactSecrets } from '@/lib/server/python-scraper-bridge'

const TOKEN_PATH = '/tmp/onze_token_314b'

function checkToken(request: Request): boolean {
  try {
    const expected = fs.readFileSync(TOKEN_PATH, 'utf-8').trim()
    const auth = request.headers.get('authorization') || ''
    const m = auth.match(/^Bearer\s+(.+)$/i)
    if (!m || !expected) return false
    const a = Buffer.from(m[1].trim(), 'utf-8')
    const b = Buffer.from(expected, 'utf-8')
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export const Route = createFileRoute('/api/internal/preflight-314b')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!checkToken(request)) {
          return new Response(JSON.stringify({ error: 'Unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          })
        }

        try {
          const bridge = inspectStagingEnvBridge()
          if (bridge.staging_ref !== 'rolpapzbszmfdhrfqkfy' || bridge.prod_ref === 'rolpapzbszmfdhrfqkfy' || !bridge.ok) {
            return new Response(JSON.stringify({ error: 'STAGING isolation check failed', bridge }), {
              status: 403,
              headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
            })
          }

          const { client, isolation } = createStagingPgClient('onze-ci-preflight-314b')
          await client.connect()
          try {
            await client.query('BEGIN TRANSACTION READ ONLY')

            const cols = await client.query(`
              SELECT table_name, column_name, data_type, is_nullable, column_default
              FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name LIKE 'ingest_%'
              ORDER BY table_name, ordinal_position
            `)

            const constraints = await client.query(`
              SELECT conrelid::regclass::text AS table_name, conname, pg_get_constraintdef(oid) AS definition
              FROM pg_constraint
              WHERE conrelid::regclass::text LIKE 'ingest_%'
              ORDER BY table_name, conname
            `)

            const indexes = await client.query(`
              SELECT tablename, indexname, indexdef
              FROM pg_indexes
              WHERE schemaname = 'public' AND tablename LIKE 'ingest_%'
              ORDER BY tablename, indexname
            `)

            const funcs = await client.query(`
              SELECT proname, pg_get_function_arguments(oid) AS args
              FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN ('ingest_stage_record', 'can_promote_staging_record', 'compute_discrepancy_key', 'recover_abandoned_ingest_run')
              ORDER BY proname
            `)

            const counts = await client.query(`
              SELECT
                (SELECT count(*)::int FROM ingest_runs) AS runs_total,
                (SELECT count(*)::int FROM ingest_raw_snapshots) AS snapshots_total,
                (SELECT count(*)::int FROM ingest_staging_clubs) AS clubs_total,
                (SELECT count(*)::int FROM ingest_staging_clubs WHERE is_current) AS clubs_current,
                (SELECT count(*)::int FROM ingest_staging_players) AS players_total,
                (SELECT count(*)::int FROM ingest_staging_players WHERE is_current) AS players_current,
                (SELECT count(*)::int FROM ingest_staging_matches) AS matches_total,
                (SELECT count(*)::int FROM ingest_staging_matches WHERE is_current) AS matches_current,
                (SELECT count(*)::int FROM ingest_staging_standings) AS standings_total,
                (SELECT count(*)::int FROM ingest_staging_standings WHERE is_current) AS standings_current,
                (SELECT count(*)::int FROM ingest_discrepancies) AS discrepancies_total,
                (SELECT count(*)::int FROM ingest_discrepancies WHERE resolution_status = 'open') AS discrepancies_open,
                (SELECT count(*)::int FROM ingest_error_logs) AS errors_total
            `)

            const runs = await client.query(`
              SELECT id, competition_slug, season, source, status, started_at, finished_at,
                     raw_snapshots_count, staged_records_count, discrepancies_count, errors_count, metadata
              FROM ingest_runs
              ORDER BY started_at ASC
            `)

            const discrepancies = await client.query(`
              SELECT * FROM ingest_discrepancies ORDER BY detected_at ASC, id ASC
            `)

            const targetStandings = await client.query(`
              SELECT id, run_id, raw_snapshot_id, source, season, validation_status, dedupe_key, payload_hash,
                     club_slug, club_name, rank, played, won, drawn, lost, goals_for, goals_against, goal_diff, points,
                     is_current, previous_version_id, superseded_at
              FROM ingest_staging_standings
              WHERE is_current = true
                AND club_slug IN ('isca', 'stade-abidjan', 'es-agboville', 'yakro-fc', 'yamoussoukro-fc')
              ORDER BY club_slug, source
            `)

            const yakroClubs = await client.query(`
              SELECT * FROM ingest_staging_clubs
              WHERE is_current = true AND canonical_slug IN ('yakro-fc', 'yamoussoukro-fc')
              ORDER BY canonical_slug, source
            `)

            const yakroMatches = await client.query(`
              SELECT id, run_id, raw_snapshot_id, source, url, season, validation_status, dedupe_key, payload_hash,
                     competition, matchday, home_club_slug, home_club_name, away_club_slug, away_club_name,
                     kickoff_at, kickoff_time_label, status, home_score, away_score, venue, is_current, previous_version_id
              FROM ingest_staging_matches
              WHERE is_current = true
                AND (home_club_slug IN ('yakro-fc', 'yamoussoukro-fc') OR away_club_slug IN ('yakro-fc', 'yamoussoukro-fc'))
              ORDER BY matchday NULLS LAST, id
            `)

            const j2j5Matches = await client.query(`
              SELECT id, source, dedupe_key, matchday, home_club_slug, away_club_slug, status, home_score, away_score, validation_status, is_current
              FROM ingest_staging_matches
              WHERE is_current = true
                AND dedupe_key IN ('match:2026-2027:j2:asec-mimosas-vs-stella-club', 'match:2026-2027:j5:sol-fc-vs-es-agboville')
              ORDER BY matchday, source
            `)

            const playerCols = cols.rows.map((r) => `${r.table_name}.${r.column_name}`)
            const hasSeasonVerified = playerCols.includes('ingest_staging_players.season_verified')

            const playersSummary = hasSeasonVerified
              ? await client.query(`
                  SELECT source, validation_status, season_verified, count(*)::int AS cnt
                  FROM ingest_staging_players
                  WHERE is_current = true
                  GROUP BY source, validation_status, season_verified
                  ORDER BY source, validation_status
                `)
              : await client.query(`
                  SELECT source, validation_status, count(*)::int AS cnt
                  FROM ingest_staging_players
                  WHERE is_current = true
                  GROUP BY source, validation_status
                  ORDER BY source, validation_status
                `)

            const distinctClubs = await client.query(`
              SELECT canonical_slug, array_agg(DISTINCT source ORDER BY source) AS sources, count(*)::int AS active_rows
              FROM ingest_staging_clubs
              WHERE is_current = true
              GROUP BY canonical_slug
              ORDER BY canonical_slug
            `)

            await client.query('COMMIT')

            return new Response(
              JSON.stringify(
                {
                  bridge,
                  isolation,
                  schema: {
                    columns: cols.rows,
                    constraints: constraints.rows,
                    indexes: indexes.rows,
                    functions: funcs.rows,
                  },
                  counts: counts.rows[0],
                  runs: runs.rows,
                  discrepancies: discrepancies.rows,
                  targetStandings: targetStandings.rows,
                  yakroClubs: yakroClubs.rows,
                  yakroMatches: yakroMatches.rows,
                  j2j5Matches: j2j5Matches.rows,
                  playersSummary: playersSummary.rows,
                  distinctClubs: distinctClubs.rows,
                },
                null,
                2,
              ),
              { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
            )
          } finally {
            await client.query('ROLLBACK').catch(() => {})
            await client.end().catch(() => {})
          }
        } catch (err) {
          const msg = redactSecrets(err instanceof Error ? err.message : String(err))
          return new Response(JSON.stringify({ error: msg }), {
            status: 500,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          })
        }
      },
    },
  },
})
