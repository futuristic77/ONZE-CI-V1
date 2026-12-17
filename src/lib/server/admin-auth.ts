import crypto from 'node:crypto'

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
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8')
  const bufB = Buffer.from(b, 'utf-8')
  if (bufA.length !== bufB.length || bufA.length === 0) {
    return false
  }
  return crypto.timingSafeEqual(bufA, bufB)
}

/**
 * Authenticates a Supabase Auth Bearer access token against `${SUPABASE_URL}/auth/v1/user`
 * and checks admin authorization strictly from server-controlled `app_metadata`
 * (never client-editable `user_metadata`). Fail-closed with explicit 401 / 403 status codes.
 */
export async function authenticateSupabaseAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<AdminAuthResult> {
  const supabaseUrl = (sourceEnv.SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const serviceRoleKey = (sourceEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!supabaseUrl || !serviceRoleKey) {
    return { ok: false, status: 401, error: 'Authentification administrateur non configurée côté serveur.' }
  }

  const authHeader = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim())
  if (!match) {
    return { ok: false, status: 401, error: 'Jeton Bearer manquant ou mal formé.' }
  }
  const accessToken = match[1]

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) {
      return { ok: false, status: 401, error: 'Session Supabase invalide ou expirée.' }
    }
    const user = (await res.json()) as SupabaseAuthUserResponse
    if (!user?.id) {
      return { ok: false, status: 401, error: 'Identité utilisateur absente.' }
    }

    // Strictly inspect server-controlled `app_metadata`; NEVER trust `user_metadata`.
    const appRole = user.app_metadata?.role
    const appRoles = Array.isArray(user.app_metadata?.roles) ? user.app_metadata.roles : []
    const isAdmin = appRole === 'admin' || appRoles.includes('admin')
    if (!isAdmin) {
      return {
        ok: false,
        status: 403,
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
    return { ok: false, status: 401, error: 'Échec de vérification de la session auprès de Supabase.' }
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

/**
 * Verifies either a machine-to-machine internal collector token OR a verified Supabase Admin JWT
 * for server-only endpoints such as `/api/internal/approved-aliases`.
 */
export async function verifyCollectorOrAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<AdminAuthResult> {
  const collectorHeader = (request.headers.get('x-onze-collector-token') ?? '').trim()
  const expectedToken = (sourceEnv.ONZE_INTERNAL_COLLECTOR_TOKEN ?? '').trim()
  if (collectorHeader && expectedToken && constantTimeEqual(collectorHeader, expectedToken)) {
    return {
      ok: true,
      status: 200,
      actor: { id: 'system:collector', email: null, role: 'collector' },
    }
  }
  return authenticateSupabaseAdminRequest(request, sourceEnv)
}
