import { createFileRoute } from '@tanstack/react-router'
import {
  issueLocalDemoSessionToken,
  isSupabaseServerAuthConfigured,
  resolveAdminAuthMode,
  revokeLocalDemoSessionRequest,
} from '../lib/server/admin-auth.ts'

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  })
}

function resolveClientKey(request: Request): string {
  const forwarded = (request.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim()
  const realIp = (request.headers.get('x-real-ip') ?? '').trim()
  return forwarded || realIp || 'local-demo-client'
}

export function handleAdminSessionGet(sourceEnv: NodeJS.ProcessEnv = process.env): Response {
  const authMode = resolveAdminAuthMode(sourceEnv)
  const supabaseConfigured = isSupabaseServerAuthConfigured(sourceEnv)
  const passcodeRequired = Boolean((sourceEnv.ONZE_LOCAL_ADMIN_PASSCODE ?? '').trim())
  return jsonResponse(
    {
      ok: true,
      authMode,
      supabaseConfigured,
      passcodeRequired,
      isSimulatedAuth: authMode === 'local_demo',
      demoWarning:
        authMode === 'local_demo'
          ? 'MODE DÉMO LOCAL : authentification simulée côté serveur sans clés Supabase. Ne constitue pas une sécurité de production.'
          : null,
    },
    200,
  )
}

export async function handleAdminSessionPost(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  if (resolveAdminAuthMode(sourceEnv) === 'supabase') {
    return jsonResponse(
      {
        ok: false,
        error: 'Supabase Auth est actif : connectez-vous directement via Supabase Auth.',
      },
      403,
    )
  }

  let body: { email?: unknown; role?: unknown; passcode?: unknown }
  try {
    body = (await request.json()) as { email?: unknown; role?: unknown; passcode?: unknown }
  } catch {
    return jsonResponse({ ok: false, error: 'Corps JSON invalide.' }, 400)
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ ok: false, error: 'Objet JSON attendu.' }, 400)
  }

  if (body.role !== undefined && body.role !== 'admin' && body.role !== 'viewer') {
    return jsonResponse(
      { ok: false, error: 'Rôle invalide : seules les valeurs « admin » et « viewer » sont autorisées.' },
      400,
    )
  }

  const email = typeof body.email === 'string' ? body.email : undefined
  const passcode = typeof body.passcode === 'string' ? body.passcode : undefined
  if (body.email !== undefined && typeof body.email !== 'string') {
    return jsonResponse({ ok: false, error: 'Champ "email" invalide.' }, 400)
  }

  const issued = issueLocalDemoSessionToken(
    {
      email,
      role: body.role,
      passcode,
      clientKey: resolveClientKey(request),
    },
    sourceEnv,
  )
  if (!issued.ok) {
    const extraHeaders: Record<string, string> = issued.retryAfterSeconds
      ? { 'retry-after': String(issued.retryAfterSeconds) }
      : {}
    return jsonResponse({ ok: false, error: issued.error }, issued.status, extraHeaders)
  }

  return jsonResponse(
    {
      ok: true,
      authMode: 'local_demo',
      isSimulatedAuth: true,
      accessToken: issued.accessToken,
      expiresAt: issued.expiresAt,
      actor: issued.actor,
    },
    200,
  )
}

export function handleAdminSessionDelete(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Response {
  if (resolveAdminAuthMode(sourceEnv) === 'supabase') {
    return jsonResponse({ ok: true, revoked: false }, 200)
  }
  const revoked = revokeLocalDemoSessionRequest(request, sourceEnv)
  return jsonResponse({ ok: true, revoked }, 200)
}

export const Route = createFileRoute('/api/admin/session')({
  server: {
    handlers: {
      GET: () => handleAdminSessionGet(),
      POST: ({ request }) => handleAdminSessionPost(request),
      DELETE: ({ request }) => handleAdminSessionDelete(request),
    },
  },
})
