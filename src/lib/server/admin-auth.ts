import crypto from 'node:crypto'

export const EXPECTED_STAGING_PROJECT_REF = 'rolpapzbszmfdhrfqkfy'
export const FORBIDDEN_PRODUCTION_PROJECT_REF = 'nbstkcvovldxjqddvrvn'

const REQUIRED_STAGING_ENV_KEYS = [
  'STAGING_PG_DSN',
  'STAGING_SUPABASE_URL',
  'STAGING_SUPABASE_SERVICE_ROLE_KEY',
  'STAGING_SUPABASE_PUBLISHABLE_KEY',
] as const

const INSECURE_PG_SSL_MODES = new Set(['disable', 'allow', 'prefer', 'no-verify'])

export interface SupabaseAuthUserResponse {
  id?: string
  email?: string
  app_metadata?: {
    role?: unknown
    roles?: unknown
  }
  user_metadata?: Record<string, unknown>
}

export interface AdminActor {
  id: string
  email: string | null
  role: string
}

export interface AdminAuthResult {
  ok: boolean
  status: 200 | 401 | 403
  actor?: AdminActor
  error?: string
  code?: string
}

export interface StrictStagingAuthConfig {
  ok: boolean
  status: 200 | 403 | 503
  supabaseUrl: string | null
  serviceRoleKey: string | null
  publishableKey: string | null
  pgDsn: string | null
  projectRef: string | null
  isLocalMock: boolean
  missing: string[]
  errors: string[]
  productionViolation: boolean
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b) {
    return false
  }
  const digestA = crypto.createHash('sha256').update(a, 'utf-8').digest()
  const digestB = crypto.createHash('sha256').update(b, 'utf-8').digest()
  return crypto.timingSafeEqual(digestA, digestB) && a.length === b.length
}

function extractProjectRefFromUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl.trim())
    const match = parsed.hostname.toLowerCase().match(/^([a-z0-9]{10,})\.supabase\.co$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]'
}

/**
 * Resolves and strictly validates the isolated STAGING Supabase configuration.
 * - Reads EXCLUSIVELY `STAGING_PG_DSN`, `STAGING_SUPABASE_URL`,
 *   `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_PUBLISHABLE_KEY`.
 * - NEVER falls back to `SUPABASE_*` or `NEXT_PUBLIC_SUPABASE_*` Production variables.
 * - Rejects Production project ref (`nbstkcvovldxjqddvrvn`) and enforces
 *   expected STAGING ref (`rolpapzbszmfdhrfqkfy`) for any `*.supabase.co` URL.
 * - Loopback mock servers (`http://127.0.0.1:<port>`) are allowed ONLY when
 *   explicitly enabled via `ONZE_ALLOW_LOCAL_MOCK_AUTH=1` or `allowLocalMockOrigin: true`.
 */
export function resolveStrictStagingAuthConfig(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  options: { allowLocalMockOrigin?: boolean } = {},
): StrictStagingAuthConfig {
  const missing: string[] = []
  const errors: string[] = []
  let productionViolation = false

  const stDsn = (sourceEnv.STAGING_PG_DSN ?? '').trim()
  const stUrl = (sourceEnv.STAGING_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const stSvc = (sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  const stPub = (sourceEnv.STAGING_SUPABASE_PUBLISHABLE_KEY ?? '').trim()

  if (!stDsn) missing.push('STAGING_PG_DSN')
  if (!stUrl) missing.push('STAGING_SUPABASE_URL')
  if (!stSvc) missing.push('STAGING_SUPABASE_SERVICE_ROLE_KEY')
  if (!stPub) missing.push('STAGING_SUPABASE_PUBLISHABLE_KEY')

  for (const key of missing) {
    errors.push(`Variable d'environnement STAGING manquante : ${key}.`)
  }

  let projectRef: string | null = null
  let isLocalMock = false
  const allowLocalMock =
    options.allowLocalMockOrigin === true || sourceEnv.ONZE_ALLOW_LOCAL_MOCK_AUTH === '1'

  if (stUrl) {
    let parsed: URL | null = null
    try {
      parsed = new URL(stUrl)
    } catch {
      errors.push('STAGING_SUPABASE_URL invalide (URL mal formée).')
    }

    if (parsed) {
      const host = parsed.hostname.toLowerCase()
      const refMatch = host.match(/^([a-z0-9]{10,})\.supabase\.co$/)
      if (refMatch) {
        projectRef = refMatch[1]
        if (parsed.protocol !== 'https:') {
          errors.push('STAGING_SUPABASE_URL doit utiliser HTTPS.')
        }
        if (projectRef === FORBIDDEN_PRODUCTION_PROJECT_REF) {
          productionViolation = true
          errors.push('Refus absolu : STAGING_SUPABASE_URL cible le projet Production interdit.')
        } else if (projectRef !== EXPECTED_STAGING_PROJECT_REF) {
          errors.push(
            `Projet STAGING inattendu (${projectRef}) : seul ${EXPECTED_STAGING_PROJECT_REF} est autorisé.`,
          )
        }
      } else if (isLoopbackHostname(host) && allowLocalMock) {
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          errors.push('STAGING_SUPABASE_URL local de test doit utiliser http:// ou https://.')
        }
        isLocalMock = true
        projectRef = EXPECTED_STAGING_PROJECT_REF
      } else if (isLoopbackHostname(host)) {
        errors.push('STAGING_SUPABASE_URL loopback refusée hors mode mock de test explicite.')
      } else {
        errors.push('STAGING_SUPABASE_URL doit pointer vers le projet Supabase STAGING HTTPS autorisé.')
      }
    }
  }

  // Strict anti-Production cross-checks (never expose values).
  const prodUrls = new Set(
    [sourceEnv.SUPABASE_URL, sourceEnv.NEXT_PUBLIC_SUPABASE_URL]
      .map((u) => (u ?? '').trim().replace(/\/+$/, ''))
      .filter(Boolean),
  )
  const prodRefs = new Set<string>([FORBIDDEN_PRODUCTION_PROJECT_REF])
  for (const u of prodUrls) {
    const r = extractProjectRefFromUrl(u)
    if (r) prodRefs.add(r)
  }

  if (stUrl && prodUrls.has(stUrl)) {
    productionViolation = true
    errors.push('Refus absolu : STAGING_SUPABASE_URL est identique à une URL Production.')
  }
  if (projectRef && !isLocalMock && prodRefs.has(projectRef)) {
    productionViolation = true
    errors.push('Refus absolu : la référence projet STAGING correspond à la Production.')
  }

  const prodSvc = (sourceEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  const prodPub = (sourceEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
  if (stSvc && prodSvc && constantTimeEqual(stSvc, prodSvc)) {
    productionViolation = true
    errors.push('Refus absolu : STAGING_SUPABASE_SERVICE_ROLE_KEY est identique à la clé Production.')
  }
  if (stPub && prodPub && constantTimeEqual(stPub, prodPub)) {
    productionViolation = true
    errors.push('Refus absolu : STAGING_SUPABASE_PUBLISHABLE_KEY est identique à la clé Production.')
  }
  if (stSvc && stPub && constantTimeEqual(stSvc, stPub)) {
    errors.push('STAGING_SUPABASE_SERVICE_ROLE_KEY ne peut pas être identique à STAGING_SUPABASE_PUBLISHABLE_KEY.')
  }

  // Validate STAGING_PG_DSN format, TLS mode, and anti-Production isolation.
  if (stDsn) {
    const lowerDsn = stDsn.toLowerCase()
    if (!lowerDsn.startsWith('postgres://') && !lowerDsn.startsWith('postgresql://')) {
      errors.push('STAGING_PG_DSN doit être une URI postgresql:// ou postgres:// valide.')
    } else {
      const schemeIdx = stDsn.indexOf('://')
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
      const host = hostport.toLowerCase()

      if (userinfo.includes('[') || userinfo.includes(']')) {
        errors.push("STAGING_PG_DSN contient '[' ou ']' non encodé dans les identifiants.")
      }
      if (!host) {
        errors.push('STAGING_PG_DSN ne contient aucun hôte PostgreSQL.')
      }

      const sslMode = new URLSearchParams(queryStr).get('sslmode')?.toLowerCase() ?? null
      if (sslMode && INSECURE_PG_SSL_MODES.has(sslMode)) {
        errors.push(`STAGING_PG_DSN utilise un mode SSL non sécurisé (${sslMode}).`)
      }

      for (const pRef of prodRefs) {
        if (host.includes(pRef) || user.includes(pRef)) {
          productionViolation = true
          errors.push('Refus absolu : STAGING_PG_DSN référence le projet Production interdit.')
          break
        }
      }

      if (!isLocalMock && projectRef) {
        const cleanHost = host.split(':')[0]
        if (cleanHost.endsWith('.pooler.supabase.com') && !user.endsWith(`.${projectRef}`)) {
          errors.push(`STAGING_PG_DSN (pooler) ne correspond pas au projet STAGING ${projectRef}.`)
        } else if (cleanHost.endsWith('.supabase.co') && !cleanHost.includes(`.${projectRef}.`)) {
          errors.push(`STAGING_PG_DSN (direct) ne correspond pas au projet STAGING ${projectRef}.`)
        }
      }
    }
  }

  const ok = errors.length === 0 && missing.length === 0
  return {
    ok,
    status: ok ? 200 : productionViolation ? 403 : 503,
    supabaseUrl: ok ? stUrl : null,
    serviceRoleKey: ok ? stSvc : null,
    publishableKey: ok ? stPub : null,
    pgDsn: ok ? stDsn : null,
    projectRef,
    isLocalMock,
    missing,
    errors,
    productionViolation,
  }
}

export function getStagingEnvPresenceReport(sourceEnv: NodeJS.ProcessEnv = process.env): {
  requiredKeys: Record<(typeof REQUIRED_STAGING_ENV_KEYS)[number], boolean>
  allConfigured: boolean
  projectRefValid: boolean
  productionViolation: boolean
  missing: string[]
  errors: string[]
} {
  const cfg = resolveStrictStagingAuthConfig(sourceEnv)
  return {
    requiredKeys: {
      STAGING_PG_DSN: Boolean(sourceEnv.STAGING_PG_DSN?.trim()),
      STAGING_SUPABASE_URL: Boolean(sourceEnv.STAGING_SUPABASE_URL?.trim()),
      STAGING_SUPABASE_SERVICE_ROLE_KEY: Boolean(sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY?.trim()),
      STAGING_SUPABASE_PUBLISHABLE_KEY: Boolean(sourceEnv.STAGING_SUPABASE_PUBLISHABLE_KEY?.trim()),
    },
    allConfigured: cfg.missing.length === 0,
    projectRefValid: cfg.ok,
    productionViolation: cfg.productionViolation,
    missing: cfg.missing,
    errors: cfg.errors,
  }
}

function decodeJwtPayloadServer(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf-8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * Defense-in-depth JWT claim inspection run BEFORE calling Supabase `/auth/v1/user`.
 * NEVER substitutes for authoritative server-side signature verification via Supabase Auth.
 */
export function precheckBearerJwtForStaging(
  accessToken: string,
  expectedSupabaseUrl: string,
  options: { isLocalMock?: boolean; nowEpochSeconds?: number } = {},
): AdminAuthResult | null {
  const payload = decodeJwtPayloadServer(accessToken)
  if (!payload) {
    if (options.isLocalMock) {
      return null
    }
    return {
      ok: false,
      status: 401,
      code: 'MALFORMED_JWT',
      error: 'Format de jeton JWT invalide.',
    }
  }

  if (payload.role === 'service_role') {
    return {
      ok: false,
      status: 403,
      code: 'SERVICE_ROLE_TOKEN_FORBIDDEN',
      error: 'Accès refusé : un jeton service_role ne peut pas être utilisé comme session administrateur.',
    }
  }

  const iss = typeof payload.iss === 'string' ? payload.iss.trim().replace(/\/+$/, '') : null
  if (iss) {
    if (iss.includes(FORBIDDEN_PRODUCTION_PROJECT_REF)) {
      return {
        ok: false,
        status: 403,
        code: 'PRODUCTION_JWT_REFUSED',
        error: 'Accès refusé : un jeton émis par le projet Production ne peut pas accéder à STAGING.',
      }
    }
    const expectedIssuer = `${expectedSupabaseUrl.replace(/\/+$/, '')}/auth/v1`
    if (!options.isLocalMock && iss !== expectedIssuer) {
      return {
        ok: false,
        status: 403,
        code: 'JWT_ISSUER_MISMATCH',
        error: 'Accès refusé : l’émetteur du jeton ne correspond pas au projet STAGING attendu.',
      }
    }
  } else if (!options.isLocalMock) {
    return {
      ok: false,
      status: 403,
      code: 'JWT_ISSUER_MISSING',
      error: 'Accès refusé : émetteur (iss) absent du jeton JWT.',
    }
  }

  const ref = typeof payload.ref === 'string' ? payload.ref.trim() : null
  if (ref) {
    if (ref === FORBIDDEN_PRODUCTION_PROJECT_REF) {
      return {
        ok: false,
        status: 403,
        code: 'PRODUCTION_JWT_REFUSED',
        error: 'Accès refusé : la référence projet du jeton correspond à la Production.',
      }
    }
    if (!options.isLocalMock && ref !== EXPECTED_STAGING_PROJECT_REF) {
      return {
        ok: false,
        status: 403,
        code: 'JWT_PROJECT_REF_MISMATCH',
        error: 'Accès refusé : la référence projet du jeton ne correspond pas à STAGING.',
      }
    }
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : null
  const nowSec = options.nowEpochSeconds ?? Math.floor(Date.now() / 1000)
  if (exp !== null && exp <= nowSec) {
    return {
      ok: false,
      status: 401,
      code: 'JWT_EXPIRED',
      error: 'Session Supabase STAGING expirée.',
    }
  }

  return null
}

/**
 * Authenticates a Supabase Auth Bearer access token exclusively against
 * `${STAGING_SUPABASE_URL}/auth/v1/user` (never Production fallback)
 * and checks admin authorization strictly from server-controlled `app_metadata`
 * (never client-editable `user_metadata`). Fail-closed with explicit 401 / 403 status codes.
 */
export async function authenticateSupabaseAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<AdminAuthResult> {
  const stagingCfg = resolveStrictStagingAuthConfig(sourceEnv)
  if (!stagingCfg.ok || !stagingCfg.supabaseUrl || !stagingCfg.serviceRoleKey) {
    if (stagingCfg.productionViolation) {
      return {
        ok: false,
        status: 403,
        code: 'PRODUCTION_TARGET_REFUSED',
        error: stagingCfg.errors[0] ?? 'Cible Production refusée : authentification STAGING uniquement.',
      }
    }
    return {
      ok: false,
      status: 401,
      code: stagingCfg.missing.length > 0 ? 'STAGING_CONFIG_MISSING' : 'STAGING_CONFIG_INVALID',
      error:
        stagingCfg.missing.length > 0
          ? `Configuration STAGING incomplète côté serveur (${stagingCfg.missing.join(', ')}). Aucun fallback Production autorisé.`
          : stagingCfg.errors[0] ?? 'Configuration STAGING invalide côté serveur.',
    }
  }

  const authHeader = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim())
  if (!match) {
    return { ok: false, status: 401, code: 'MISSING_BEARER_TOKEN', error: 'Jeton Bearer manquant ou mal formé.' }
  }
  const accessToken = match[1]

  const precheckError = precheckBearerJwtForStaging(accessToken, stagingCfg.supabaseUrl, {
    isLocalMock: stagingCfg.isLocalMock,
  })
  if (precheckError) {
    return precheckError
  }

  try {
    const res = await fetch(`${stagingCfg.supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: stagingCfg.serviceRoleKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_SESSION_TOKEN',
        error: 'Session Supabase STAGING invalide ou expirée.',
      }
    }
    const user = (await res.json()) as SupabaseAuthUserResponse
    if (!user?.id) {
      return { ok: false, status: 401, code: 'MISSING_USER_ID', error: 'Identité utilisateur absente.' }
    }

    // Strictly inspect server-controlled `app_metadata`; NEVER trust `user_metadata`.
    const appRole = user.app_metadata?.role
    const appRoles = Array.isArray(user.app_metadata?.roles) ? user.app_metadata.roles : []
    const isAdmin = appRole === 'admin' || appRoles.includes('admin')
    if (!isAdmin) {
      return {
        ok: false,
        status: 403,
        code: 'ADMIN_ROLE_REQUIRED',
        error: 'Accès refusé : rôle administrateur requis dans app_metadata.',
      }
    }

    return {
      ok: true,
      status: 200,
      actor: {
        id: user.id,
        email: typeof user.email === 'string' ? user.email : null,
        role: 'admin',
      },
    }
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_VERIFICATION_FAILED',
      error: 'Échec de vérification de la session auprès de Supabase STAGING.',
    }
  }
}

/**
 * Boolean wrapper preserved for backward compatibility with existing routes & tests.
 */
export async function verifySupabaseAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const result = await authenticateSupabaseAdminRequest(request, sourceEnv)
  return result.ok
}

const WEAK_PLACEHOLDER_TOKENS = new Set(['changeme', 'demo', 'example', 'test', 'token', 'secret', 'onze-ci'])

export function isStrongCollectorToken(token: string | undefined): boolean {
  const trimmed = (token ?? '').trim()
  return trimmed.length >= 16 && !WEAK_PLACEHOLDER_TOKENS.has(trimmed.toLowerCase())
}

/**
 * Verifies either a machine-to-machine internal collector token OR a verified Supabase STAGING Admin JWT
 * for server-only endpoints such as `/api/internal/approved-aliases`.
 */
export async function verifyCollectorOrAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<AdminAuthResult> {
  const rawCollectorHeader = request.headers.get('x-onze-collector-token')
  if (rawCollectorHeader !== null) {
    const collectorHeader = rawCollectorHeader.trim()
    const expectedToken = (sourceEnv.ONZE_INTERNAL_COLLECTOR_TOKEN ?? '').trim()
    if (collectorHeader && isStrongCollectorToken(expectedToken) && constantTimeEqual(collectorHeader, expectedToken)) {
      return {
        ok: true,
        status: 200,
        actor: { id: 'system:collector', email: null, role: 'collector' },
      }
    }
    return {
      ok: false,
      status: 401,
      code: 'INVALID_COLLECTOR_TOKEN',
      error: 'Jeton collecteur interne invalide ou non configuré.',
    }
  }
  return authenticateSupabaseAdminRequest(request, sourceEnv)
}
