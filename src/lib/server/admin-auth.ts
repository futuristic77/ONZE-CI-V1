import crypto from 'node:crypto'
import type { AdminAuthMode, AdminRole } from '../admin-types.ts'

export interface SupabaseAuthUserResponse {
  id?: string
  email?: string
  app_metadata?: {
    role?: unknown
    roles?: unknown
  }
  user_metadata?: Record<string, unknown>
}

export type AdminPermission =
  | 'governance:read'
  | 'clubs:write'
  | 'aliases:write'
  | 'anomalies:review'
  | 'matches:arbitrate'
  | 'collections:dry_run'
  | 'audit:read'

export const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[]> = {
  admin: [
    'governance:read',
    'clubs:write',
    'aliases:write',
    'anomalies:review',
    'matches:arbitrate',
    'collections:dry_run',
    'audit:read',
  ],
  viewer: ['governance:read', 'audit:read'],
}

export interface AdminActor {
  id: string
  email: string | null
  role: AdminRole | 'collector' | 'system'
  authMode: AdminAuthMode | 'collector_token'
  isSimulatedAuth: boolean
  permissions: readonly AdminPermission[]
}

export interface AdminAuthResult {
  ok: boolean
  status: 200 | 401 | 403
  authMode?: AdminAuthMode
  actor?: AdminActor
  error?: string
}

let ephemeralLocalSessionSecret: string | null = null

const revokedLocalTokens = new Map<string, number>() // jti -> expSec
const PASSCODE_WINDOW_MS = 15 * 60 * 1000
const PASSCODE_MAX_ATTEMPTS = 5
const passcodeAttemptTracker = new Map<string, { count: number; resetAtMs: number }>()

function getLocalSigningSecret(sourceEnv: NodeJS.ProcessEnv = process.env): string {
  const configured = (sourceEnv.ONZE_LOCAL_ADMIN_SESSION_SECRET ?? '').trim()
  if (configured.length >= 16) {
    return configured
  }
  if (!ephemeralLocalSessionSecret) {
    ephemeralLocalSessionSecret = crypto.randomBytes(32).toString('hex')
  }
  return ephemeralLocalSessionSecret
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b) {
    return false
  }
  // Hash both values to fixed-length 32-byte digests so length differences never leak timing.
  const digestA = crypto.createHash('sha256').update(a, 'utf-8').digest()
  const digestB = crypto.createHash('sha256').update(b, 'utf-8').digest()
  return crypto.timingSafeEqual(digestA, digestB)
}

function pruneRevokedTokens(nowSec: number): void {
  for (const [jti, expSec] of revokedLocalTokens.entries()) {
    if (expSec <= nowSec) {
      revokedLocalTokens.delete(jti)
    }
  }
}

export function clearLocalAuthRateLimitsForTests(): void {
  passcodeAttemptTracker.clear()
  revokedLocalTokens.clear()
}

export function isSupabaseServerAuthConfigured(sourceEnv: NodeJS.ProcessEnv = process.env): boolean {
  const supabaseUrl = (sourceEnv.SUPABASE_URL ?? '').trim()
  const serviceRoleKey = (sourceEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  return Boolean(supabaseUrl && serviceRoleKey)
}

export function resolveAdminAuthMode(sourceEnv: NodeJS.ProcessEnv = process.env): AdminAuthMode {
  return isSupabaseServerAuthConfigured(sourceEnv) ? 'supabase' : 'local_demo'
}

export function hasAdminWritePermission(actor: AdminActor): boolean {
  return actor.role === 'admin' && actor.permissions.includes('clubs:write')
}

interface LocalTokenPayload {
  jti: string
  sub: string
  email: string
  role: AdminRole
  authMode: 'local_demo'
  iat: number
  exp: number
}

function signLocalTokenPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`onze-local.v1.${encodedPayload}`)
    .digest('base64url')
}

export function issueLocalDemoSessionToken(
  input: {
    email?: string
    role?: unknown
    passcode?: string
    clientKey?: string
  },
  sourceEnv: NodeJS.ProcessEnv = process.env,
):
  | { ok: true; accessToken: string; actor: AdminActor; expiresAt: string }
  | { ok: false; status: 400 | 401 | 403 | 429; error: string; retryAfterSeconds?: number } {
  if (resolveAdminAuthMode(sourceEnv) === 'supabase') {
    return {
      ok: false,
      status: 403,
      error: 'La session locale simulée est désactivée lorsque Supabase Auth est configuré.',
    }
  }

  // Strict role allowlist — never fall back silently to admin for invalid role strings.
  const rawRole = input.role === undefined ? 'admin' : input.role
  if (rawRole !== 'admin' && rawRole !== 'viewer') {
    return {
      ok: false,
      status: 400,
      error: 'Rôle invalide : attendu « admin » ou « viewer ».',
    }
  }
  const role: AdminRole = rawRole

  const requiredPasscode = (sourceEnv.ONZE_LOCAL_ADMIN_PASSCODE ?? '').trim()
  if (requiredPasscode) {
    const nowMs = Date.now()
    const rateKey = (input.clientKey ?? 'local-demo-default').trim() || 'local-demo-default'
    const tracker = passcodeAttemptTracker.get(rateKey)
    if (tracker && tracker.resetAtMs > nowMs && tracker.count >= PASSCODE_MAX_ATTEMPTS) {
      const retryAfterSeconds = Math.max(1, Math.ceil((tracker.resetAtMs - nowMs) / 1000))
      return {
        ok: false,
        status: 429,
        retryAfterSeconds,
        error: `Trop de tentatives de code local. Réessayez dans ${retryAfterSeconds}s.`,
      }
    }

    const provided = (input.passcode ?? '').trim()
    if (!provided || !constantTimeEqual(provided, requiredPasscode)) {
      const nextEntry =
        tracker && tracker.resetAtMs > nowMs
          ? { count: tracker.count + 1, resetAtMs: tracker.resetAtMs }
          : { count: 1, resetAtMs: nowMs + PASSCODE_WINDOW_MS }
      passcodeAttemptTracker.set(rateKey, nextEntry)
      return {
        ok: false,
        status: 401,
        error: 'Code d’accès local invalide.',
      }
    }

    passcodeAttemptTracker.delete(rateKey)
  }

  const rawEmail = (input.email ?? '').trim().toLowerCase()
  if (rawEmail && (!rawEmail.includes('@') || rawEmail.length > 160 || /[\r\n\0]/.test(rawEmail))) {
    return {
      ok: false,
      status: 400,
      error: 'Format d’adresse e-mail invalide.',
    }
  }
  const email =
    rawEmail || (role === 'viewer' ? 'observateur@local.onze-ci.ci' : 'admin-local@local.onze-ci.ci')

  const nowSec = Math.floor(Date.now() / 1000)
  const expSec = nowSec + 2 * 60 * 60 // 2 hours
  const jti = crypto.randomUUID()
  const payload: LocalTokenPayload = {
    jti,
    sub: `local-${role}-${crypto.createHash('sha256').update(email).digest('hex').slice(0, 8)}`,
    email,
    role,
    authMode: 'local_demo',
    iat: nowSec,
    exp: expSec,
  }

  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url')
  const sig = signLocalTokenPayload(encoded, getLocalSigningSecret(sourceEnv))
  const accessToken = `onze-local.${encoded}.${sig}`

  return {
    ok: true,
    accessToken,
    expiresAt: new Date(expSec * 1000).toISOString(),
    actor: {
      id: payload.sub,
      email: payload.email,
      role,
      authMode: 'local_demo',
      isSimulatedAuth: true,
      permissions: ROLE_PERMISSIONS[role],
    },
  }
}

function parseAndVerifyLocalToken(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
):
  | { ok: true; payload: LocalTokenPayload }
  | { ok: false; error: string } {
  const authHeader = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim())
  if (!match) {
    return { ok: false, error: 'Session locale requise : jeton Bearer manquant.' }
  }

  const token = match[1]
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'onze-local' || !parts[1] || !parts[2]) {
    return { ok: false, error: 'Jeton de session locale invalide ou mal formé.' }
  }

  const [, encoded, sig] = parts
  const expectedSig = signLocalTokenPayload(encoded, getLocalSigningSecret(sourceEnv))

  if (sig.length !== expectedSig.length || !constantTimeEqual(sig, expectedSig)) {
    return { ok: false, error: 'Signature de session locale invalide.' }
  }

  let payload: LocalTokenPayload
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as LocalTokenPayload
  } catch {
    return { ok: false, error: 'Impossible de décoder la session locale.' }
  }

  const nowSec = Math.floor(Date.now() / 1000)
  pruneRevokedTokens(nowSec)

  if (
    !payload ||
    typeof payload !== 'object' ||
    typeof payload.jti !== 'string' ||
    payload.jti.length < 8 ||
    typeof payload.sub !== 'string' ||
    !payload.sub.startsWith('local-') ||
    typeof payload.email !== 'string' ||
    !payload.email.includes('@') ||
    payload.authMode !== 'local_demo' ||
    typeof payload.iat !== 'number' ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.iat) ||
    !Number.isFinite(payload.exp) ||
    payload.iat > nowSec + 60 ||
    payload.exp <= nowSec ||
    payload.exp <= payload.iat ||
    payload.exp - payload.iat > 12 * 60 * 60
  ) {
    return { ok: false, error: 'Session locale expirée ou invalide.' }
  }

  // Strict fail-closed role validation: reject anything other than 'admin' or 'viewer'
  if (payload.role !== 'admin' && payload.role !== 'viewer') {
    return { ok: false, error: 'Rôle de session locale non reconnu.' }
  }

  if (revokedLocalTokens.has(payload.jti)) {
    return { ok: false, error: 'Session locale révoquée.' }
  }

  return { ok: true, payload }
}

export function revokeLocalDemoSessionRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): boolean {
  const verified = parseAndVerifyLocalToken(request, sourceEnv)
  if (!verified.ok) {
    return false
  }
  revokedLocalTokens.set(verified.payload.jti, verified.payload.exp)
  return true
}

export function authenticateLocalDemoRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): AdminAuthResult {
  const verified = parseAndVerifyLocalToken(request, sourceEnv)
  if (!verified.ok) {
    return {
      ok: false,
      status: 401,
      authMode: 'local_demo',
      error: verified.error,
    }
  }

  const { payload } = verified
  const role: AdminRole = payload.role
  return {
    ok: true,
    status: 200,
    authMode: 'local_demo',
    actor: {
      id: payload.sub,
      email: payload.email,
      role,
      authMode: 'local_demo',
      isSimulatedAuth: true,
      permissions: ROLE_PERMISSIONS[role],
    },
  }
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
    return {
      ok: false,
      status: 401,
      authMode: 'supabase',
      error: 'Authentification administrateur Supabase non configurée côté serveur.',
    }
  }

  const authHeader = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim())
  if (!match) {
    return { ok: false, status: 401, authMode: 'supabase', error: 'Jeton Bearer manquant ou mal formé.' }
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
      return { ok: false, status: 401, authMode: 'supabase', error: 'Session Supabase invalide ou expirée.' }
    }
    const user = (await res.json()) as SupabaseAuthUserResponse
    if (!user?.id) {
      return { ok: false, status: 401, authMode: 'supabase', error: 'Identité utilisateur absente.' }
    }

    // Strictly inspect server-controlled `app_metadata`; NEVER trust `user_metadata`.
    const appRole = user.app_metadata?.role
    const appRoles = Array.isArray(user.app_metadata?.roles) ? user.app_metadata.roles : []
    const isAdmin = appRole === 'admin' || appRoles.includes('admin')
    const isViewer = appRole === 'viewer' || appRoles.includes('viewer')
    if (!isAdmin && !isViewer) {
      return {
        ok: false,
        status: 403,
        authMode: 'supabase',
        error: 'Accès refusé : rôle administrateur ou observateur requis dans app_metadata.',
      }
    }

    const resolvedRole: AdminRole = isAdmin ? 'admin' : 'viewer'
    return {
      ok: true,
      status: 200,
      authMode: 'supabase',
      actor: {
        id: user.id,
        email: typeof user.email === 'string' ? user.email : null,
        role: resolvedRole,
        authMode: 'supabase',
        isSimulatedAuth: false,
        permissions: ROLE_PERMISSIONS[resolvedRole],
      },
    }
  } catch {
    return {
      ok: false,
      status: 401,
      authMode: 'supabase',
      error: 'Échec de vérification de la session auprès de Supabase.',
    }
  }
}

/**
 * Unified server authenticator:
 * - Uses strict Supabase Auth (`app_metadata`) when Supabase server credentials exist.
 * - Uses signed local demo sessions (`local_demo`) when operating autonomously without Supabase keys.
 * - Optionally enforces write permission (`requireWrite = true`) so `viewer` gets 403 Forbidden on mutations.
 */
export async function authenticateAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  options: { requireWrite?: boolean } = {},
): Promise<AdminAuthResult> {
  const mode = resolveAdminAuthMode(sourceEnv)
  const result =
    mode === 'supabase'
      ? await authenticateSupabaseAdminRequest(request, sourceEnv)
      : authenticateLocalDemoRequest(request, sourceEnv)

  if (!result.ok || !result.actor) {
    return result
  }

  if (options.requireWrite && !hasAdminWritePermission(result.actor)) {
    return {
      ok: false,
      status: 403,
      authMode: mode,
      actor: result.actor,
      error: 'Accès refusé : votre rôle (observateur en lecture seule) ne permet pas d’exécuter des modifications.',
    }
  }

  return result
}

/**
 * Boolean wrapper preserved for backward compatibility with existing routes & tests.
 */
export async function verifySupabaseAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const result = await authenticateSupabaseAdminRequest(request, sourceEnv)
  return Boolean(result.ok && result.actor?.role === 'admin')
}

/**
 * Verifies either a machine-to-machine internal collector token OR a verified admin Bearer token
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
      authMode: resolveAdminAuthMode(sourceEnv),
      actor: {
        id: 'system:collector',
        email: null,
        role: 'collector',
        authMode: 'collector_token',
        isSimulatedAuth: false,
        permissions: ['governance:read'],
      },
    }
  }
  return authenticateAdminRequest(request, sourceEnv)
}
