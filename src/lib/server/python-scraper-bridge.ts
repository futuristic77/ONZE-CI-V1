import { spawnSync } from 'node:child_process'
import path from 'node:path'

export interface StagingReadOnlyReport {
  SUPABASE_URL_configured: boolean
  SUPABASE_SERVICE_ROLE_KEY_configured: boolean
  STAGING_SUPABASE_URL_configured: boolean
  STAGING_SUPABASE_SERVICE_ROLE_KEY_configured: boolean
  STAGING_SUPABASE_PUBLISHABLE_KEY_configured: boolean
  STAGING_PG_DSN_configured: boolean
  staging_distinct_from_production: boolean
  isolation_errors: string[]
  Python_environment_received: boolean
  env_loader_preserved_injected_secrets: boolean
  connection_ok: boolean
  migration_applied: boolean
  tables: Array<{ table: string; accessible: boolean; row_count: number | null; error: string | null }>
  blocking_reason: string | null
}

const ALLOWED_RUNTIME_ENV_KEYS = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'SSL_CERT_FILE',
  'REQUESTS_CA_BUNDLE',
  'NODE_ENV',
  'ONZE_ENV',
  'ONZE_SCRAPER_USER_AGENT',
  'ONZE_SCRAPER_MIN_DELAY_SECONDS',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'STAGING_PG_DSN',
  'STAGING_SUPABASE_URL',
  'STAGING_SUPABASE_SERVICE_ROLE_KEY',
  'STAGING_SUPABASE_PUBLISHABLE_KEY',
  'STAGING_ADMIN_TEST_JWT',
  'STAGING_NONADMIN_TEST_JWT',
  'ONZE_APPROVED_ALIASES_URL',
  'ONZE_INTERNAL_COLLECTOR_TOKEN',
] as const

export function buildPythonChildEnv(sourceEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const scraperDir = path.resolve(process.cwd(), 'scraper')
  const existingPyPath = sourceEnv.PYTHONPATH
  const pythonPath = existingPyPath ? `${scraperDir}${path.delimiter}${existingPyPath}` : scraperDir

  const childEnv: NodeJS.ProcessEnv = {
    PYTHONPATH: pythonPath,
    PYTHONUNBUFFERED: '1',
  }

  for (const key of ALLOWED_RUNTIME_ENV_KEYS) {
    const val = sourceEnv[key]
    if (typeof val === 'string' && val.length > 0) {
      childEnv[key] = val
    }
  }

  return childEnv
}

export function redactSecrets(text: string, sourceEnv: NodeJS.ProcessEnv = process.env): string {
  let sanitized = text
  for (const key of [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'STAGING_PG_DSN',
    'STAGING_SUPABASE_URL',
    'STAGING_SUPABASE_SERVICE_ROLE_KEY',
    'STAGING_SUPABASE_PUBLISHABLE_KEY',
    'STAGING_ADMIN_TEST_JWT',
    'STAGING_NONADMIN_TEST_JWT',
    'STAGING_ADMIN_PASSWORD',
    'ONZE_INTERNAL_COLLECTOR_TOKEN',
    'APIFOOTBALL_API_KEY',
  ] as const) {
    const val = sourceEnv[key]
    if (val && val.length > 3) {
      sanitized = sanitized.split(val).join(`[REDACTED_${key}]`)
      const noSlash = val.replace(/\/+$/, '')
      if (noSlash.length > 3) {
        sanitized = sanitized.split(noSlash).join(`[REDACTED_${key}]`)
      }
    }
  }
  sanitized = sanitized.replace(
    /(postgres(?:ql)?:\/\/[^:\s/]+):([^@\s]+)@/gi,
    '$1:[REDACTED_PG_PASSWORD]@',
  )
  sanitized = sanitized.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
  sanitized = sanitized.replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_JWT]')
  return sanitized
}

/**
 * Launches the isolated Python read-only STAGING verifier from the Node.js server process,
 * forwarding an explicit allowlist of server variables in memory (never written to files or returned).
 * Strictly enforces STAGING != PRODUCTION isolation and never runs `--write`.
 */
export function runReadOnlyStagingCheck(sourceEnv: NodeJS.ProcessEnv = process.env): StagingReadOnlyReport {
  const nodeHasUrl = Boolean(sourceEnv.SUPABASE_URL && sourceEnv.SUPABASE_URL.trim().length > 0)
  const nodeHasKey = Boolean(
    sourceEnv.SUPABASE_SERVICE_ROLE_KEY && sourceEnv.SUPABASE_SERVICE_ROLE_KEY.trim().length > 0,
  )
  const nodeHasStagingUrl = Boolean(
    sourceEnv.STAGING_SUPABASE_URL && sourceEnv.STAGING_SUPABASE_URL.trim().length > 0,
  )
  const nodeHasStagingKey = Boolean(
    sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY &&
      sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY.trim().length > 0,
  )
  const nodeHasStagingPub = Boolean(
    sourceEnv.STAGING_SUPABASE_PUBLISHABLE_KEY &&
      sourceEnv.STAGING_SUPABASE_PUBLISHABLE_KEY.trim().length > 0,
  )
  const nodeHasStagingDsn = Boolean(
    sourceEnv.STAGING_PG_DSN && sourceEnv.STAGING_PG_DSN.trim().length > 0,
  )

  const result = spawnSync('python3', ['-m', 'onze_scraper.verify_staging_rest_e2e'], {
    cwd: process.cwd(),
    env: buildPythonChildEnv(sourceEnv),
    encoding: 'utf-8',
    timeout: 20_000,
    maxBuffer: 256 * 1024,
  })

  if (result.error) {
    return {
      SUPABASE_URL_configured: nodeHasUrl,
      SUPABASE_SERVICE_ROLE_KEY_configured: nodeHasKey,
      STAGING_SUPABASE_URL_configured: nodeHasStagingUrl,
      STAGING_SUPABASE_SERVICE_ROLE_KEY_configured: nodeHasStagingKey,
      STAGING_SUPABASE_PUBLISHABLE_KEY_configured: nodeHasStagingPub,
      STAGING_PG_DSN_configured: nodeHasStagingDsn,
      staging_distinct_from_production: false,
      isolation_errors: ['Failed to spawn Python read-only staging verifier'],
      Python_environment_received: false,
      env_loader_preserved_injected_secrets: false,
      connection_ok: false,
      migration_applied: false,
      tables: [],
      blocking_reason: redactSecrets(`Failed to launch Python verifier: ${result.error.message}`, sourceEnv),
    }
  }

  try {
    const parsed = JSON.parse((result.stdout || '{}').slice(0, 128 * 1024)) as {
      env?: {
        STAGING_SUPABASE_URL_configured?: boolean
        STAGING_SUPABASE_SERVICE_ROLE_KEY_configured?: boolean
        STAGING_SUPABASE_PUBLISHABLE_KEY_configured?: boolean
        STAGING_PG_DSN_configured?: boolean
        Python_environment_received?: boolean
        env_loader_preserved_injected_secrets?: boolean
      }
      isolation?: {
        staging_distinct_from_production?: boolean
      }
      isolation_errors?: string[]
      connection_ok?: boolean
      migration_applied?: boolean
      tables?: Array<{ table: string; accessible: boolean; row_count: number | null; error: string | null }>
    }

    const isoErrors = (parsed.isolation_errors ?? []).map((e) => redactSecrets(e, sourceEnv))
    const blockingReason =
      isoErrors.length > 0
        ? isoErrors.join(' ; ')
        : !parsed.connection_ok
          ? 'Unable to authenticate or reach isolated STAGING Supabase PostgREST endpoint.'
          : !parsed.migration_applied
            ? 'Staging migration is incomplete or inaccessible on STAGING.'
            : null

    return {
      SUPABASE_URL_configured: nodeHasUrl,
      SUPABASE_SERVICE_ROLE_KEY_configured: nodeHasKey,
      STAGING_SUPABASE_URL_configured:
        nodeHasStagingUrl && Boolean(parsed.env?.STAGING_SUPABASE_URL_configured),
      STAGING_SUPABASE_SERVICE_ROLE_KEY_configured:
        nodeHasStagingKey && Boolean(parsed.env?.STAGING_SUPABASE_SERVICE_ROLE_KEY_configured),
      STAGING_SUPABASE_PUBLISHABLE_KEY_configured:
        nodeHasStagingPub && Boolean(parsed.env?.STAGING_SUPABASE_PUBLISHABLE_KEY_configured),
      STAGING_PG_DSN_configured:
        nodeHasStagingDsn && Boolean(parsed.env?.STAGING_PG_DSN_configured),
      staging_distinct_from_production: Boolean(parsed.isolation?.staging_distinct_from_production),
      isolation_errors: isoErrors,
      Python_environment_received: Boolean(parsed.env?.Python_environment_received),
      env_loader_preserved_injected_secrets: Boolean(
        parsed.env?.env_loader_preserved_injected_secrets,
      ),
      connection_ok: Boolean(parsed.connection_ok),
      migration_applied: Boolean(parsed.migration_applied),
      tables: (parsed.tables ?? []).map((t) => ({
        table: t.table,
        accessible: Boolean(t.accessible),
        row_count: typeof t.row_count === 'number' ? t.row_count : null,
        error: t.error ? redactSecrets(t.error.slice(0, 300), sourceEnv) : null,
      })),
      blocking_reason: blockingReason ? redactSecrets(blockingReason.slice(0, 300), sourceEnv) : null,
    }
  } catch {
    return {
      SUPABASE_URL_configured: nodeHasUrl,
      SUPABASE_SERVICE_ROLE_KEY_configured: nodeHasKey,
      STAGING_SUPABASE_URL_configured: nodeHasStagingUrl,
      STAGING_SUPABASE_SERVICE_ROLE_KEY_configured: nodeHasStagingKey,
      STAGING_SUPABASE_PUBLISHABLE_KEY_configured: nodeHasStagingPub,
      STAGING_PG_DSN_configured: nodeHasStagingDsn,
      staging_distinct_from_production: false,
      isolation_errors: ['Invalid verifier JSON output'],
      Python_environment_received: false,
      env_loader_preserved_injected_secrets: false,
      connection_ok: false,
      migration_applied: false,
      tables: [],
      blocking_reason: redactSecrets(
        `Invalid verifier JSON output (exit=${result.status ?? 'signal'}): ${(result.stderr || '').slice(0, 300)}`,
        sourceEnv,
      ),
    }
  }
}

export interface StagingEnvBridgeReport {
  ok: boolean
  node: {
    STAGING_PG_DSN: boolean
    STAGING_SUPABASE_URL: boolean
    STAGING_SUPABASE_SERVICE_ROLE_KEY: boolean
    STAGING_SUPABASE_PUBLISHABLE_KEY: boolean
  }
  python: {
    received_all_4: boolean
    pg_ok: boolean
    rest_ok: boolean
  }
  staging_ref: string | null
  prod_ref: string | null
  pg_host: string | null
  pg_port: number | null
  staging_distinct_from_production: boolean
  isolation_errors: string[]
}

export interface PipelineRunOptions {
  mode: 'dry-run' | 'write'
  season: string
  confirmIsolatedStaging?: boolean
  dryRunDir?: string
  aliasFile?: string
  operational?: boolean
  prevalidate?: boolean
}

export interface ServerPipelineResult {
  ok: boolean
  exitCode: number | null
  mode: 'dry-run' | 'write'
  season: string
  summary: Record<string, unknown> | null
  error: string | null
}

const INSECURE_PG_SSL_MODES = new Set(['disable', 'allow', 'prefer', 'no-verify'])

function extractRefFromSupabaseUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl.trim())
    const match = parsed.hostname.toLowerCase().match(/^([a-z0-9]{10,})\.supabase\.co$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

export function assertBridgeStagingIsolation(sourceEnv: NodeJS.ProcessEnv = process.env): {
  ok: boolean
  errors: string[]
  stagingRef: string | null
  prodRef: string | null
  pgHost: string | null
  pgPort: number | null
} {
  const errors: string[] = []
  const stDsn = (sourceEnv.STAGING_PG_DSN ?? '').trim()
  const stUrl = (sourceEnv.STAGING_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const stSvc = (sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  const stPub = (sourceEnv.STAGING_SUPABASE_PUBLISHABLE_KEY ?? '').trim()

  const prodUrls = new Set(
    [sourceEnv.SUPABASE_URL, sourceEnv.NEXT_PUBLIC_SUPABASE_URL]
      .map((u) => (u ?? '').trim().replace(/\/+$/, ''))
      .filter(Boolean),
  )
  const prodSvc = (sourceEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  const prodPub = (sourceEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
  const prodRefs = [...prodUrls]
    .map((u) => extractRefFromSupabaseUrl(u))
    .filter((r): r is string => Boolean(r))
  const stagingRef = extractRefFromSupabaseUrl(stUrl)

  if (!stDsn) errors.push('STAGING_PG_DSN is not configured.')
  if (!stUrl) errors.push('STAGING_SUPABASE_URL is not configured.')
  if (!stSvc) errors.push('STAGING_SUPABASE_SERVICE_ROLE_KEY is not configured.')
  if (!stPub) errors.push('STAGING_SUPABASE_PUBLISHABLE_KEY is not configured.')

  if (stUrl && prodUrls.has(stUrl)) {
    errors.push('STAGING_SUPABASE_URL matches Production URL — refused.')
  }
  if (stagingRef && prodRefs.includes(stagingRef)) {
    errors.push('STAGING_SUPABASE_URL project ref matches Production — refused.')
  }
  if (stSvc && prodSvc && stSvc === prodSvc) {
    errors.push('STAGING_SUPABASE_SERVICE_ROLE_KEY matches Production service key — refused.')
  }
  if (stPub && prodPub && stPub === prodPub) {
    errors.push('STAGING_SUPABASE_PUBLISHABLE_KEY matches Production publishable key — refused.')
  }

  let pgHost: string | null = null
  let pgPort: number | null = null
  if (stDsn) {
    const schemeIdx = stDsn.indexOf('://')
    if (schemeIdx === -1) {
      errors.push('STAGING_PG_DSN is not a valid postgresql:// URI.')
    } else {
      const scheme = stDsn.slice(0, schemeIdx).toLowerCase()
      const rest = stDsn.slice(schemeIdx + 3)
      const slashIdx = rest.indexOf('/')
      const authority = slashIdx === -1 ? rest : rest.slice(0, slashIdx)
      const pathAndQuery = slashIdx === -1 ? '' : rest.slice(slashIdx + 1)
      const qIdx = pathAndQuery.indexOf('?')
      const queryStr = qIdx === -1 ? '' : pathAndQuery.slice(qIdx + 1)
      const atIdx = authority.lastIndexOf('@')
      const userinfo = atIdx === -1 ? '' : authority.slice(0, atIdx)
      const hostport = atIdx === -1 ? authority : authority.slice(atIdx + 1)
      const user = (userinfo.includes(':') ? userinfo.split(':', 1)[0] : userinfo).toLowerCase()

      if (userinfo.includes('[') || userinfo.includes(']')) {
        errors.push("STAGING_PG_DSN contains unencoded '[' or ']' in credentials.")
      }
      if (!['postgres', 'postgresql'].includes(scheme) || !hostport) {
        errors.push('STAGING_PG_DSN must be a valid postgresql:// or postgres:// URI.')
      }

      const lastColon = hostport.lastIndexOf(':')
      if (lastColon !== -1 && /^\d+$/.test(hostport.slice(lastColon + 1))) {
        pgHost = hostport.slice(0, lastColon).toLowerCase()
        pgPort = Number(hostport.slice(lastColon + 1))
      } else {
        pgHost = hostport.toLowerCase()
        pgPort = 5432
      }

      const sslMode = new URLSearchParams(queryStr).get('sslmode')?.toLowerCase() ?? null
      if (sslMode && INSECURE_PG_SSL_MODES.has(sslMode)) {
        errors.push(`Insecure STAGING_PG_DSN sslmode='${sslMode}' is refused.`)
      }

      for (const pRef of prodRefs) {
        if ((pgHost && pgHost.includes(pRef)) || user.includes(pRef)) {
          errors.push('STAGING_PG_DSN references Production project — refused.')
        }
      }

      if (stagingRef && pgHost) {
        if (pgHost.endsWith('.pooler.supabase.com') && !user.endsWith(`.${stagingRef}`)) {
          errors.push(`STAGING_PG_DSN pooler user does not match STAGING project ref '${stagingRef}'.`)
        } else if (pgHost.endsWith('.supabase.co') && !pgHost.includes(`.${stagingRef}.`)) {
          errors.push(`STAGING_PG_DSN direct host does not match STAGING project ref '${stagingRef}'.`)
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors: errors.map((e) => redactSecrets(e, sourceEnv)),
    stagingRef,
    prodRef: prodRefs[0] ?? null,
    pgHost,
    pgPort,
  }
}

export function inspectStagingEnvBridge(
  sourceEnv: NodeJS.ProcessEnv = process.env,
): StagingEnvBridgeReport {
  const node = {
    STAGING_PG_DSN: Boolean(sourceEnv.STAGING_PG_DSN?.trim()),
    STAGING_SUPABASE_URL: Boolean(sourceEnv.STAGING_SUPABASE_URL?.trim()),
    STAGING_SUPABASE_SERVICE_ROLE_KEY: Boolean(sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY?.trim()),
    STAGING_SUPABASE_PUBLISHABLE_KEY: Boolean(sourceEnv.STAGING_SUPABASE_PUBLISHABLE_KEY?.trim()),
  }
  const iso = assertBridgeStagingIsolation(sourceEnv)

  const pyScript = [
    'import json, os',
    'from onze_scraper.run_staging_postgres_validation import verify_staging_isolation, verify_staging_rest_isolation',
    'ok_pg, err_pg, _ = verify_staging_isolation(os.environ)',
    'ok_rest, err_rest, _ = verify_staging_rest_isolation(os.environ)',
    'has4 = all(bool((os.environ.get(k) or "").strip()) for k in ("STAGING_PG_DSN", "STAGING_SUPABASE_URL", "STAGING_SUPABASE_SERVICE_ROLE_KEY", "STAGING_SUPABASE_PUBLISHABLE_KEY"))',
    'print(json.dumps({"has4": has4, "ok_pg": ok_pg, "ok_rest": ok_rest, "errors": [*err_pg, *err_rest]}))',
  ].join('; ')

  const pyRes = spawnSync('python3', ['-c', pyScript], {
    cwd: process.cwd(),
    env: buildPythonChildEnv(sourceEnv),
    encoding: 'utf-8',
    timeout: 10_000,
    maxBuffer: 64 * 1024,
  })

  let pyHas4 = false
  let pyPgOk = false
  let pyRestOk = false
  const pyErrors: string[] = []
  if (pyRes.error) {
    pyErrors.push(redactSecrets(`Failed to launch Python env check: ${pyRes.error.message}`, sourceEnv))
  } else {
    try {
      const parsed = JSON.parse(pyRes.stdout || '{}') as {
        has4?: boolean
        ok_pg?: boolean
        ok_rest?: boolean
        errors?: string[]
      }
      pyHas4 = Boolean(parsed.has4)
      pyPgOk = Boolean(parsed.ok_pg)
      pyRestOk = Boolean(parsed.ok_rest)
      for (const e of parsed.errors ?? []) {
        pyErrors.push(redactSecrets(e, sourceEnv))
      }
    } catch {
      pyErrors.push(
        redactSecrets(`Invalid Python env check output: ${(pyRes.stderr || '').slice(0, 200)}`, sourceEnv),
      )
    }
  }

  const combinedErrors = [...new Set([...iso.errors, ...pyErrors])]
  return {
    ok: iso.ok && pyHas4 && pyPgOk && pyRestOk && combinedErrors.length === 0,
    node,
    python: {
      received_all_4: pyHas4,
      pg_ok: pyPgOk,
      rest_ok: pyRestOk,
    },
    staging_ref: iso.stagingRef,
    prod_ref: iso.prodRef,
    pg_host: iso.pgHost,
    pg_port: iso.pgPort,
    staging_distinct_from_production: iso.ok && pyPgOk && pyRestOk,
    isolation_errors: combinedErrors,
  }
}

export function runStagingPipelineFromServer(
  options: PipelineRunOptions,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): ServerPipelineResult {
  if (!/^20\d{2}-20\d{2}$/.test(options.season)) {
    return {
      ok: false,
      exitCode: 2,
      mode: options.mode,
      season: options.season,
      summary: null,
      error: 'Invalid season format; expected YYYY-YYYY.',
    }
  }

  const args = ['-m', 'onze_scraper.pipeline', '--season', options.season]
  if (options.mode === 'dry-run') {
    args.push('--dry-run')
    if (options.dryRunDir) {
      args.push('--dry-run-dir', options.dryRunDir)
    }
  } else {
    if (options.confirmIsolatedStaging !== true) {
      return {
        ok: false,
        exitCode: 2,
        mode: 'write',
        season: options.season,
        summary: null,
        error: 'Refusing --write without explicit confirmIsolatedStaging=true.',
      }
    }
    const iso = assertBridgeStagingIsolation(sourceEnv)
    if (!iso.ok) {
      return {
        ok: false,
        exitCode: 2,
        mode: 'write',
        season: options.season,
        summary: null,
        error: `STAGING isolation failed: ${iso.errors.join(' ; ')}`,
      }
    }
    args.push('--write', '--confirm-isolated-staging')
  }

  if (options.aliasFile && options.aliasFile.trim().length > 0) {
    args.push('--alias-file', options.aliasFile.trim())
  }
  if (options.operational) {
    args.push('--operational')
  }
  if (options.prevalidate) {
    args.push('--prevalidate')
  }

  const res = spawnSync('python3', args, {
    cwd: process.cwd(),
    env: buildPythonChildEnv(sourceEnv),
    encoding: 'utf-8',
    timeout: 180_000,
    maxBuffer: 1024 * 1024,
  })

  if (res.error) {
    return {
      ok: false,
      exitCode: null,
      mode: options.mode,
      season: options.season,
      summary: null,
      error: redactSecrets(`Failed to launch Python pipeline: ${res.error.message}`, sourceEnv),
    }
  }

  const scrubbedOut = redactSecrets((res.stdout || '').trim(), sourceEnv)
  const scrubbedErr = redactSecrets((res.stderr || '').trim(), sourceEnv)

  let summary: Record<string, unknown> | null = null
  if (scrubbedOut) {
    try {
      summary = JSON.parse(scrubbedOut) as Record<string, unknown>
    } catch {
      summary = null
    }
  }

  return {
    ok: res.status === 0 && summary !== null,
    exitCode: res.status,
    mode: options.mode,
    season: options.season,
    summary,
    error: res.status === 0 ? null : scrubbedErr || `Pipeline exited with code ${res.status}`,
  }
}
