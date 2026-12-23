import { createFileRoute } from '@tanstack/react-router'
import { authenticateSupabaseAdminRequest } from '../lib/server/admin-auth.ts'
import {
  GovernanceError,
  executeAdminGovernanceAction,
  getAdminGovernanceStateAsync,
  resolveActivatedStagingRuntimeEnv,
  type AdminGovernanceActionPayload,
} from '../lib/server/admin-governance.ts'
import { redactSecrets } from '../lib/server/python-scraper-bridge.ts'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  })
}

export async function handleAdminGovernanceGet(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const auth = await authenticateSupabaseAdminRequest(request, sourceEnv)
  if (!auth.ok || !auth.actor) {
    return jsonResponse({ ok: false, error: auth.error ?? 'Unauthorized', code: auth.code }, auth.status)
  }
  try {
    const state = await getAdminGovernanceStateAsync(sourceEnv)
    return jsonResponse({ ok: true, actor: auth.actor, state }, 200)
  } catch (err) {
    if (err instanceof GovernanceError) {
      return jsonResponse(
        {
          ok: false,
          error: redactSecrets(err.message, sourceEnv),
          ...(err.details ? { details: err.details } : {}),
        },
        err.statusCode,
      )
    }
    const msg = err instanceof Error ? err.message : 'Erreur interne de gouvernance.'
    return jsonResponse({ ok: false, error: redactSecrets(msg, sourceEnv) }, 500)
  }
}

export async function handleAdminGovernancePost(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const auth = await authenticateSupabaseAdminRequest(request, sourceEnv)
  if (!auth.ok || !auth.actor) {
    return jsonResponse({ ok: false, error: auth.error ?? 'Unauthorized', code: auth.code }, auth.status)
  }

  let payload: AdminGovernanceActionPayload
  try {
    payload = (await request.json()) as AdminGovernanceActionPayload
  } catch {
    return jsonResponse({ ok: false, error: 'Corps JSON invalide.' }, 400)
  }

  if (!payload || typeof payload !== 'object' || typeof payload.action !== 'string') {
    return jsonResponse({ ok: false, error: 'Champ "action" manquant.' }, 400)
  }

  try {
    const result = await executeAdminGovernanceAction(payload, auth.actor, sourceEnv)
    return jsonResponse(result, 200)
  } catch (err) {
    if (err instanceof GovernanceError) {
      return jsonResponse(
        {
          ok: false,
          error: redactSecrets(err.message, sourceEnv),
          ...(err.details ? { details: err.details } : {}),
        },
        err.statusCode,
      )
    }
    const msg = err instanceof Error ? err.message : 'Erreur interne de gouvernance.'
    return jsonResponse({ ok: false, error: redactSecrets(msg, sourceEnv) }, 500)
  }
}

export const Route = createFileRoute('/api/admin/governance')({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminGovernanceGet(request, resolveActivatedStagingRuntimeEnv()),
      POST: ({ request }) => handleAdminGovernancePost(request, resolveActivatedStagingRuntimeEnv()),
    },
  },
})
