import { spawnSync } from 'node:child_process'
import path from 'node:path'

export interface StagingReadOnlyReport {
  SUPABASE_URL_configured: boolean
  SUPABASE_SERVICE_ROLE_KEY_configured: boolean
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
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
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
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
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
  sanitized = sanitized.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
  sanitized = sanitized.replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_JWT]')
  return sanitized
}

/**
 * Launches the Python read-only Supabase staging verifier from the Node.js server process,
 * forwarding an explicit allowlist of server variables in memory (never written to files or returned).
 */
export function runReadOnlyStagingCheck(): StagingReadOnlyReport {
  const nodeHasUrl = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_URL.trim().length > 0)
  const nodeHasKey = Boolean(
    process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY.trim().length > 0,
  )

  const result = spawnSync('python3', ['-m', 'onze_scraper.verify_supabase_staging'], {
    cwd: process.cwd(),
    env: buildPythonChildEnv(process.env),
    encoding: 'utf-8',
    timeout: 20_000,
    maxBuffer: 256 * 1024,
  })

  if (result.error) {
    return {
      SUPABASE_URL_configured: nodeHasUrl,
      SUPABASE_SERVICE_ROLE_KEY_configured: nodeHasKey,
      Python_environment_received: false,
      env_loader_preserved_injected_secrets: false,
      connection_ok: false,
      migration_applied: false,
      tables: [],
      blocking_reason: redactSecrets(`Failed to launch Python verifier: ${result.error.message}`),
    }
  }

  try {
    const parsed = JSON.parse((result.stdout || '{}').slice(0, 128 * 1024)) as {
      env?: {
        SUPABASE_URL_configured?: boolean
        SUPABASE_SERVICE_ROLE_KEY_configured?: boolean
        Python_environment_received?: boolean
        env_loader_preserved_injected_secrets?: boolean
      }
      connection_ok?: boolean
      migration_applied?: boolean
      tables?: Array<{ table: string; accessible: boolean; row_count: number | null; error: string | null }>
      blocking_reason?: string | null
    }

    return {
      SUPABASE_URL_configured: nodeHasUrl && Boolean(parsed.env?.SUPABASE_URL_configured),
      SUPABASE_SERVICE_ROLE_KEY_configured:
        nodeHasKey && Boolean(parsed.env?.SUPABASE_SERVICE_ROLE_KEY_configured),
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
        error: t.error ? redactSecrets(t.error.slice(0, 300)) : null,
      })),
      blocking_reason: parsed.blocking_reason
        ? redactSecrets(parsed.blocking_reason.slice(0, 300))
        : null,
    }
  } catch {
    return {
      SUPABASE_URL_configured: nodeHasUrl,
      SUPABASE_SERVICE_ROLE_KEY_configured: nodeHasKey,
      Python_environment_received: false,
      env_loader_preserved_injected_secrets: false,
      connection_ok: false,
      migration_applied: false,
      tables: [],
      blocking_reason: redactSecrets(
        `Invalid verifier JSON output (exit=${result.status ?? 'signal'}): ${(result.stderr || '').slice(0, 300)}`,
      ),
    }
  }
}
