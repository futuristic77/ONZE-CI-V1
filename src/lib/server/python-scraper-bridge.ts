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
