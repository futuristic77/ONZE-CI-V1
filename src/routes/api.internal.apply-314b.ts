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

interface ApplyPayload {
  plan_c_clubs: Array<{
    old_id: string
    old_slug: string
    new_slug: string
    new_name: string
    dedupe_key: string
    payload_hash: string
  }>
  plan_c_standings: Array<{
    old_id: string
    old_slug: string
    new_slug: string
    new_name: string
    dedupe_key: string
    payload_hash: string
  }>
  plan_c_matches: Array<{
    old_id: string
    old_dedupe_key: string
    new_dedupe_key: string
    status: string
    kickoff_at?: string | null
    venue?: string | null
    validation_status: string
    payload_hash: string
  }>
  plan_a_standings: Array<{
    old_id: string
    source: string
    club_slug: string
    after: {
      rank: number
      goals_for: number
      goals_against: number
      goal_diff: number
      validation_status: string
    }
    payload_hash: string
  }>
  plan_a_discrepancies: Array<{
    id: string
    dedupe_key: string
    field_name: string
    resolution_status: string
    resolved_by: string
    resolved_at: string
    resolution_notes: string
    discrepancy_key: string
  }>
}

export const Route = createFileRoute('/api/internal/apply-314b')({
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

          const { client, isolation } = createStagingPgClient('onze-ci-verify-314b')
          await client.connect()
          try {
            await client.query('BEGIN TRANSACTION READ ONLY')

            const counts = await client.query(`
              SELECT
                (SELECT count(*)::int FROM ingest_runs) AS runs_total,
                (SELECT count(*)::int FROM ingest_raw_snapshots) AS snapshots_total,
                (SELECT count(*)::int FROM ingest_staging_clubs) AS clubs_total,
                (SELECT count(*)::int FROM ingest_staging_clubs WHERE is_current) AS clubs_current,
                (SELECT count(*)::int FROM ingest_staging_clubs WHERE is_current = false) AS clubs_history,
                (SELECT count(*)::int FROM ingest_staging_players) AS players_total,
                (SELECT count(*)::int FROM ingest_staging_players WHERE is_current) AS players_current,
                (SELECT count(*)::int FROM ingest_staging_matches) AS matches_total,
                (SELECT count(*)::int FROM ingest_staging_matches WHERE is_current) AS matches_current,
                (SELECT count(*)::int FROM ingest_staging_matches WHERE is_current = false) AS matches_history,
                (SELECT count(*)::int FROM ingest_staging_standings) AS standings_total,
                (SELECT count(*)::int FROM ingest_staging_standings WHERE is_current) AS standings_current,
                (SELECT count(*)::int FROM ingest_staging_standings WHERE is_current = false) AS standings_history,
                (SELECT count(*)::int FROM ingest_discrepancies) AS discrepancies_total,
                (SELECT count(*)::int FROM ingest_discrepancies WHERE resolution_status = 'open') AS discrepancies_open,
                (SELECT count(*)::int FROM ingest_error_logs) AS errors_total
            `)

            const residualYakro = await client.query(`
              SELECT
                (SELECT count(*)::int FROM ingest_staging_clubs WHERE is_current AND canonical_slug = 'yakro-fc') AS yakro_clubs_current,
                (SELECT count(*)::int FROM ingest_staging_standings WHERE is_current AND club_slug = 'yakro-fc') AS yakro_standings_current,
                (SELECT count(*)::int FROM ingest_staging_matches WHERE is_current AND (home_club_slug = 'yakro-fc' OR away_club_slug = 'yakro-fc')) AS yakro_matches_current
            `)

            const yamoussoukroRows = await client.query(`
              SELECT 'club' AS entity, id, source, dedupe_key, canonical_slug AS slug, name, validation_status, is_current, previous_version_id, payload_hash
              FROM ingest_staging_clubs
              WHERE is_current AND canonical_slug = 'yamoussoukro-fc'
              ORDER BY source
            `)

            const yamoussoukroStandings = await client.query(`
              SELECT id, source, dedupe_key, club_slug, club_name, rank, played, goals_for, goals_against, goal_diff, points, validation_status, is_current, previous_version_id, payload_hash
              FROM ingest_staging_standings
              WHERE is_current AND club_slug IN ('yamoussoukro-fc', 'isca', 'stade-abidjan', 'es-agboville')
              ORDER BY club_slug, source
            `)

            const yamoussoukroMatches = await client.query(`
              SELECT id, source, matchday, dedupe_key, home_club_slug, away_club_slug, status, home_score, away_score, kickoff_at, venue, validation_status, season_verified, quarantine_reason, is_current, previous_version_id, payload_hash
              FROM ingest_staging_matches
              WHERE is_current AND (home_club_slug = 'yamoussoukro-fc' OR away_club_slug = 'yamoussoukro-fc')
              ORDER BY matchday, source
            `)

            const discrepancies = await client.query(`
              SELECT id, discrepancy_key, season, entity_type, dedupe_key, field_name, primary_source, primary_value, secondary_source, secondary_value, resolution_status, resolved_at, resolved_by, resolution_notes
              FROM ingest_discrepancies
              ORDER BY detected_at ASC, id ASC
            `)

            const promotionChecks = await client.query(`
              SELECT
                public.can_promote_staging_record('match', 'match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas', '2026-2027', 'validated') AS j1_can_promote,
                public.can_promote_staging_record('standing', 'standing:2026-2027:isca', '2026-2027', 'validated') AS isca_can_promote,
                public.can_promote_staging_record('standing', 'standing:2026-2027:stade-abidjan', '2026-2027', 'validated') AS stade_can_promote,
                public.can_promote_staging_record('standing', 'standing:2026-2027:es-agboville', '2026-2027', 'validated') AS agboville_can_promote
            `)

            const j2j5Untouched = await client.query(`
              SELECT id, source, dedupe_key, status, home_score, away_score, validation_status, is_current
              FROM ingest_staging_matches
              WHERE is_current AND dedupe_key IN ('match:2026-2027:j2:asec-mimosas-vs-stella-club', 'match:2026-2027:j5:sol-fc-vs-es-agboville')
              ORDER BY matchday, source
            `)

            const playersSummary = await client.query(`
              SELECT source, validation_status, season_verified, count(*)::int AS cnt
              FROM ingest_staging_players
              WHERE is_current
              GROUP BY source, validation_status, season_verified
              ORDER BY source, validation_status
            `)

            const latestRuns = await client.query(`
              SELECT id, competition_slug, season, source, status, started_at, finished_at, staged_records_count, discrepancies_count, errors_count, metadata
              FROM ingest_runs
              ORDER BY started_at DESC
              LIMIT 5
            `)

            const duplicateRankCheck = await client.query(`
              SELECT source, rank, count(*)::int AS cnt
              FROM ingest_staging_standings
              WHERE is_current AND season = '2026-2027' AND rank IS NOT NULL
              GROUP BY source, rank
              HAVING count(*) > 1
            `)

            const duplicateClubSlugCheck = await client.query(`
              SELECT source, canonical_slug, count(*)::int AS cnt
              FROM ingest_staging_clubs
              WHERE is_current AND season = '2026-2027'
              GROUP BY source, canonical_slug
              HAVING count(*) > 1
            `)

            const duplicateStandingSlugCheck = await client.query(`
              SELECT source, club_slug, count(*)::int AS cnt
              FROM ingest_staging_standings
              WHERE is_current AND season = '2026-2027'
              GROUP BY source, club_slug
              HAVING count(*) > 1
            `)

            await client.query('COMMIT')

            return new Response(
              JSON.stringify(
                {
                  bridge,
                  isolation,
                  counts: counts.rows[0],
                  residualYakro: residualYakro.rows[0],
                  yamoussoukroClubs: yamoussoukroRows.rows,
                  arbitratedStandings: yamoussoukroStandings.rows,
                  yamoussoukroMatches: yamoussoukroMatches.rows,
                  discrepancies: discrepancies.rows,
                  promotionChecks: promotionChecks.rows[0],
                  j2j5Untouched: j2j5Untouched.rows,
                  playersSummary: playersSummary.rows,
                  latestRuns: latestRuns.rows,
                  duplicateRankCheck: duplicateRankCheck.rows,
                  duplicateClubSlugCheck: duplicateClubSlugCheck.rows,
                  duplicateStandingSlugCheck: duplicateStandingSlugCheck.rows,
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

      POST: async ({ request }) => {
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

          const payload = (await request.json()) as ApplyPayload
          if (
            !payload ||
            payload.plan_c_clubs?.length !== 1 ||
            payload.plan_c_standings?.length !== 1 ||
            payload.plan_c_matches?.length !== 10 ||
            payload.plan_a_standings?.length !== 6 ||
            payload.plan_a_discrepancies?.length !== 4
          ) {
            return new Response(JSON.stringify({ error: 'Invalid Phase 3.14B payload shape' }), {
              status: 400,
              headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
            })
          }

          const { client, isolation } = createStagingPgClient('onze-ci-apply-314b')
          await client.connect()
          try {
            await client.query('BEGIN')

            // 1. Insert audited ingest_run for Phase 3.14B editorial arbitration
            const runInsert = await client.query<{ id: string }>(
              `
              INSERT INTO public.ingest_runs (
                competition_slug, season, source, provider_mode, status, metadata
              ) VALUES (
                'ligue-1-ci', '2026-2027', 'editorial_arbitration:3.14b', 'scraper', 'running', $1::jsonb
              )
              RETURNING id
              `,
              [JSON.stringify({ phase: '3.14B', scope: ['Plan A', 'Plan B', 'Plan C'] })],
            )
            const runId = runInsert.rows[0].id

            const mapping: Record<string, unknown> = {
              run_id: runId,
              plan_c_clubs: [],
              plan_c_standings: [],
              plan_c_matches: [],
              plan_b_j1: null,
              plan_a_standings: [],
              plan_a_discrepancies: [],
            }

            // 2. Plan C - Clubs (1 active yakro-fc -> yamoussoukro-fc)
            for (const c of payload.plan_c_clubs) {
              const oldRes = await client.query(
                `
                SELECT * FROM public.ingest_staging_clubs
                WHERE id = $1::uuid AND is_current = true AND canonical_slug = $2
                FOR UPDATE
                `,
                [c.old_id, c.old_slug],
              )
              if (oldRes.rows.length !== 1) {
                throw new Error(`Club precheck failed for ${c.old_id}`)
              }
              const oldRow = oldRes.rows[0]
              await client.query(
                `UPDATE public.ingest_staging_clubs SET is_current = false, superseded_at = now() WHERE id = $1::uuid`,
                [c.old_id],
              )
              const ins = await client.query<{ id: string }>(
                `
                INSERT INTO public.ingest_staging_clubs (
                  run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
                  dedupe_key, payload_hash, canonical_slug, name, short_name, city, stadium,
                  coach, crest_url, official_website, season_verified, detected_season, quarantine_reason,
                  previous_version_id, is_current
                ) VALUES (
                  $1::uuid, $2::uuid, $3, $4, now(), $5, $6,
                  $7, $8, $9, $10, $11, $12, $13,
                  $14, $15, $16, $17, $18, $19,
                  $20::uuid, true
                )
                RETURNING id
                `,
                [
                  runId,
                  oldRow.raw_snapshot_id,
                  oldRow.source,
                  oldRow.url,
                  oldRow.season,
                  oldRow.validation_status,
                  c.dedupe_key,
                  c.payload_hash,
                  c.new_slug,
                  c.new_name,
                  oldRow.short_name,
                  oldRow.city,
                  oldRow.stadium,
                  oldRow.coach,
                  oldRow.crest_url,
                  oldRow.official_website,
                  oldRow.season_verified,
                  oldRow.detected_season,
                  oldRow.quarantine_reason,
                  c.old_id,
                ],
              )
              ;(mapping.plan_c_clubs as unknown[]).push({
                old_id: c.old_id,
                new_id: ins.rows[0].id,
                source: oldRow.source,
                old_dedupe_key: oldRow.dedupe_key,
                new_dedupe_key: c.dedupe_key,
              })
            }

            // 3. Plan C - Standings (1 active yakro-fc -> yamoussoukro-fc)
            for (const s of payload.plan_c_standings) {
              const oldRes = await client.query(
                `
                SELECT * FROM public.ingest_staging_standings
                WHERE id = $1::uuid AND is_current = true AND club_slug = $2
                FOR UPDATE
                `,
                [s.old_id, s.old_slug],
              )
              if (oldRes.rows.length !== 1) {
                throw new Error(`Standing precheck failed for ${s.old_id}`)
              }
              const oldRow = oldRes.rows[0]
              await client.query(
                `UPDATE public.ingest_staging_standings SET is_current = false, superseded_at = now() WHERE id = $1::uuid`,
                [s.old_id],
              )
              const ins = await client.query<{ id: string }>(
                `
                INSERT INTO public.ingest_staging_standings (
                  run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
                  dedupe_key, payload_hash, club_slug, club_name, rank, played, won, drawn,
                  lost, goals_for, goals_against, goal_diff, points, standing_indicator,
                  points_adjustment, points_adjustment_reason, season_verified, detected_season,
                  quarantine_reason, previous_version_id, is_current
                ) VALUES (
                  $1::uuid, $2::uuid, $3, $4, now(), $5, $6,
                  $7, $8, $9, $10, $11, $12, $13, $14,
                  $15, $16, $17, $18, $19, $20,
                  $21, $22, $23, $24,
                  $25, $26::uuid, true
                )
                RETURNING id
                `,
                [
                  runId,
                  oldRow.raw_snapshot_id,
                  oldRow.source,
                  oldRow.url,
                  oldRow.season,
                  oldRow.validation_status,
                  s.dedupe_key,
                  s.payload_hash,
                  s.new_slug,
                  s.new_name,
                  oldRow.rank,
                  oldRow.played,
                  oldRow.won,
                  oldRow.drawn,
                  oldRow.lost,
                  oldRow.goals_for,
                  oldRow.goals_against,
                  oldRow.goal_diff,
                  oldRow.points,
                  oldRow.standing_indicator,
                  oldRow.points_adjustment,
                  oldRow.points_adjustment_reason,
                  oldRow.season_verified,
                  oldRow.detected_season,
                  oldRow.quarantine_reason,
                  s.old_id,
                ],
              )
              ;(mapping.plan_c_standings as unknown[]).push({
                old_id: s.old_id,
                new_id: ins.rows[0].id,
                source: oldRow.source,
                old_dedupe_key: oldRow.dedupe_key,
                new_dedupe_key: s.dedupe_key,
              })
            }

            // 4. Plan C + Plan B - Matches (10 yakro-fc matches, with J1 requalified to finished/1-0/validated)
            for (const m of payload.plan_c_matches) {
              const oldRes = await client.query(
                `
                SELECT * FROM public.ingest_staging_matches
                WHERE id = $1::uuid AND is_current = true AND dedupe_key = $2
                FOR UPDATE
                `,
                [m.old_id, m.old_dedupe_key],
              )
              if (oldRes.rows.length !== 1) {
                throw new Error(`Match precheck failed for ${m.old_id}`)
              }
              const oldRow = oldRes.rows[0]
              const newHomeSlug = oldRow.home_club_slug === 'yakro-fc' ? 'yamoussoukro-fc' : oldRow.home_club_slug
              const newHomeName = oldRow.home_club_slug === 'yakro-fc' ? 'Yamoussoukro FC' : oldRow.home_club_name
              const newAwaySlug = oldRow.away_club_slug === 'yakro-fc' ? 'yamoussoukro-fc' : oldRow.away_club_slug
              const newAwayName = oldRow.away_club_slug === 'yakro-fc' ? 'Yamoussoukro FC' : oldRow.away_club_name

              const isJ1 = m.old_id === 'cf86c291-866a-48d1-95da-f1de1ed3f124'
              const finalStatus = isJ1 ? 'finished' : oldRow.status
              const finalHomeScore = isJ1 ? 1 : oldRow.home_score
              const finalAwayScore = isJ1 ? 0 : oldRow.away_score
              const finalKickoffAt = isJ1 ? m.kickoff_at ?? '2026-09-26T15:30:00Z' : oldRow.kickoff_at
              const finalVenue = isJ1 ? m.venue ?? 'Stade Charles Konan Banny' : oldRow.venue
              const finalValidation = isJ1 ? 'validated' : oldRow.validation_status
              const finalQuarantine = isJ1 ? null : oldRow.quarantine_reason

              await client.query(
                `UPDATE public.ingest_staging_matches SET is_current = false, superseded_at = now() WHERE id = $1::uuid`,
                [m.old_id],
              )

              const ins = await client.query<{ id: string }>(
                `
                INSERT INTO public.ingest_staging_matches (
                  run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
                  dedupe_key, payload_hash, competition, matchday, home_club_slug, home_club_name,
                  away_club_slug, away_club_name, kickoff_at, kickoff_time_label, status,
                  home_score, away_score, venue, season_verified, detected_season, quarantine_reason,
                  previous_version_id, is_current
                ) VALUES (
                  $1::uuid, $2::uuid, $3, $4, now(), $5, $6,
                  $7, $8, $9, $10, $11, $12,
                  $13, $14, $15, $16, $17,
                  $18, $19, $20, $21, $22, $23,
                  $24::uuid, true
                )
                RETURNING id
                `,
                [
                  runId,
                  oldRow.raw_snapshot_id,
                  oldRow.source,
                  oldRow.url,
                  oldRow.season,
                  finalValidation,
                  m.new_dedupe_key,
                  m.payload_hash,
                  oldRow.competition,
                  oldRow.matchday,
                  newHomeSlug,
                  newHomeName,
                  newAwaySlug,
                  newAwayName,
                  finalKickoffAt,
                  oldRow.kickoff_time_label,
                  finalStatus,
                  finalHomeScore,
                  finalAwayScore,
                  finalVenue,
                  true,
                  '2026-2027',
                  finalQuarantine,
                  m.old_id,
                ],
              )
              const entry = {
                old_id: m.old_id,
                new_id: ins.rows[0].id,
                matchday: oldRow.matchday,
                old_dedupe_key: m.old_dedupe_key,
                new_dedupe_key: m.new_dedupe_key,
                validation_status: finalValidation,
                status: finalStatus,
              }
              ;(mapping.plan_c_matches as unknown[]).push(entry)
              if (isJ1) {
                mapping.plan_b_j1 = entry
              }
            }

            // 5. Plan A - Standings (6 rows across 10namic & afad for ISCA, Stade d'Abidjan, ES Agboville)
            for (const st of payload.plan_a_standings) {
              const oldRes = await client.query(
                `
                SELECT * FROM public.ingest_staging_standings
                WHERE id = $1::uuid AND is_current = true AND source = $2 AND club_slug = $3
                FOR UPDATE
                `,
                [st.old_id, st.source, st.club_slug],
              )
              if (oldRes.rows.length !== 1) {
                throw new Error(`Plan A standing precheck failed for ${st.old_id}`)
              }
              const oldRow = oldRes.rows[0]
              await client.query(
                `UPDATE public.ingest_staging_standings SET is_current = false, superseded_at = now() WHERE id = $1::uuid`,
                [st.old_id],
              )
              const ins = await client.query<{ id: string }>(
                `
                INSERT INTO public.ingest_staging_standings (
                  run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
                  dedupe_key, payload_hash, club_slug, club_name, rank, played, won, drawn,
                  lost, goals_for, goals_against, goal_diff, points, standing_indicator,
                  points_adjustment, points_adjustment_reason, season_verified, detected_season,
                  quarantine_reason, previous_version_id, is_current
                ) VALUES (
                  $1::uuid, $2::uuid, $3, $4, now(), $5, $6,
                  $7, $8, $9, $10, $11, $12, $13, $14,
                  $15, $16, $17, $18, $19, $20,
                  $21, $22, true, '2026-2027',
                  NULL, $23::uuid, true
                )
                RETURNING id
                `,
                [
                  runId,
                  oldRow.raw_snapshot_id,
                  oldRow.source,
                  oldRow.url,
                  oldRow.season,
                  st.after.validation_status,
                  oldRow.dedupe_key,
                  st.payload_hash,
                  oldRow.club_slug,
                  oldRow.club_name,
                  st.after.rank,
                  oldRow.played,
                  oldRow.won,
                  oldRow.drawn,
                  oldRow.lost,
                  st.after.goals_for,
                  st.after.goals_against,
                  st.after.goal_diff,
                  oldRow.points,
                  oldRow.standing_indicator,
                  oldRow.points_adjustment,
                  oldRow.points_adjustment_reason,
                  st.old_id,
                ],
              )
              ;(mapping.plan_a_standings as unknown[]).push({
                old_id: st.old_id,
                new_id: ins.rows[0].id,
                source: st.source,
                club_slug: st.club_slug,
                before: {
                  rank: oldRow.rank,
                  goals_for: oldRow.goals_for,
                  goals_against: oldRow.goals_against,
                  goal_diff: oldRow.goal_diff,
                  validation_status: oldRow.validation_status,
                },
                after: st.after,
              })
            }

            // 6. Plan A - Resolve 4 open discrepancies with editorial lock
            for (const d of payload.plan_a_discrepancies) {
              const discRes = await client.query(
                `
                SELECT id, discrepancy_key, resolution_status FROM public.ingest_discrepancies
                WHERE id = $1::uuid AND discrepancy_key = $2 AND resolution_status = 'open'
                FOR UPDATE
                `,
                [d.id, d.discrepancy_key],
              )
              if (discRes.rows.length !== 1) {
                throw new Error(`Discrepancy precheck failed for ${d.id}`)
              }
              await client.query(
                `
                UPDATE public.ingest_discrepancies
                SET resolution_status = $2,
                    resolved_at = $3::timestamptz,
                    resolved_by = $4,
                    resolution_notes = $5
                WHERE id = $1::uuid
                `,
                [d.id, d.resolution_status, d.resolved_at, d.resolved_by, d.resolution_notes],
              )
              ;(mapping.plan_a_discrepancies as unknown[]).push({
                id: d.id,
                dedupe_key: d.dedupe_key,
                field_name: d.field_name,
                resolution_status: d.resolution_status,
              })
            }

            // 7. Write 3 explicit audit logs to ingest_error_logs
            const auditEntries = [
              {
                source: 'editorial_arbitration:3.14b',
                url: 'https://10namic.ci/competitions/ligue-1',
                message: '[PLAN-C] Normalisation canonique yakro-fc -> yamoussoukro-fc (12 lignes versionnees avec historique preserve)',
                context: {
                  phase: '3.14B',
                  plan: 'C',
                  clubs: mapping.plan_c_clubs,
                  standings: mapping.plan_c_standings,
                  matches_count: (mapping.plan_c_matches as unknown[]).length,
                },
              },
              {
                source: 'editorial_arbitration:3.14b',
                url: 'https://www.asec.ci/season/results',
                message: '[PLAN-B] Requalification J1 Yamoussoukro FC 1-0 ASEC Mimosas (finished, validated, 2026-09-26T15:30:00Z, Stade Charles Konan Banny)',
                context: { phase: '3.14B', plan: 'B', j1: mapping.plan_b_j1 },
              },
              {
                source: 'editorial_arbitration:3.14b',
                url: 'https://afad.ci/',
                message: '[PLAN-A] Resolution éditoriale des 4 divergences de classement (ISCA BP=10 rang=3, Stade rang=2, ES Agboville BC=7)',
                context: {
                  phase: '3.14B',
                  plan: 'A',
                  standings: mapping.plan_a_standings,
                  discrepancies: mapping.plan_a_discrepancies,
                },
              },
            ]
            for (const entry of auditEntries) {
              await client.query(
                `
                INSERT INTO public.ingest_error_logs (
                  run_id, source, url, stage, error_type, error_message, attempt, retryable, context
                ) VALUES (
                  $1::uuid, $2, $3, 'reconcile', 'EditorialArbitrationApplied', $4, 1, false, $5::jsonb
                )
                `,
                [runId, entry.source, entry.url, entry.message, JSON.stringify(entry.context)],
              )
            }

            // 8. Finalize ingest_run with complete audit metadata
            await client.query(
              `
              UPDATE public.ingest_runs
              SET status = 'completed',
                  finished_at = now(),
                  staged_records_count = 18,
                  discrepancies_count = 0,
                  errors_count = 3,
                  metadata = $2::jsonb
              WHERE id = $1::uuid
              `,
              [runId, JSON.stringify(mapping)],
            )

            // 9. Strict intra-transaction invariant assertions before COMMIT
            const inv = await client.query(`
              SELECT
                (SELECT count(*)::int FROM ingest_staging_clubs WHERE is_current AND canonical_slug = 'yakro-fc') AS yakro_clubs,
                (SELECT count(*)::int FROM ingest_staging_standings WHERE is_current AND club_slug = 'yakro-fc') AS yakro_standings,
                (SELECT count(*)::int FROM ingest_staging_matches WHERE is_current AND (home_club_slug = 'yakro-fc' OR away_club_slug = 'yakro-fc')) AS yakro_matches,
                (SELECT count(*)::int FROM ingest_discrepancies WHERE resolution_status = 'open') AS open_discrepancies,
                public.can_promote_staging_record('match', 'match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas', '2026-2027', 'validated') AS j1_ok,
                public.can_promote_staging_record('standing', 'standing:2026-2027:isca', '2026-2027', 'validated') AS isca_ok,
                public.can_promote_staging_record('standing', 'standing:2026-2027:stade-abidjan', '2026-2027', 'validated') AS stade_ok,
                public.can_promote_staging_record('standing', 'standing:2026-2027:es-agboville', '2026-2027', 'validated') AS agbo_ok
            `)
            const check = inv.rows[0]
            if (
              check.yakro_clubs !== 0 ||
              check.yakro_standings !== 0 ||
              check.yakro_matches !== 0 ||
              check.open_discrepancies !== 0 ||
              !check.j1_ok ||
              !check.isca_ok ||
              !check.stade_ok ||
              !check.agbo_ok
            ) {
              throw new Error(`Post-apply invariant check failed: ${JSON.stringify(check)}`)
            }

            await client.query('COMMIT')
            return new Response(
              JSON.stringify({ ok: true, bridge, isolation, mapping, check }, null, 2),
              { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
            )
          } catch (innerErr) {
            await client.query('ROLLBACK').catch(() => {})
            throw innerErr
          } finally {
            await client.end().catch(() => {})
          }
        } catch (err) {
          const msg = redactSecrets(err instanceof Error ? err.message : String(err))
          return new Response(JSON.stringify({ ok: false, error: msg }), {
            status: 500,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          })
        }
      },
    },
  },
})
