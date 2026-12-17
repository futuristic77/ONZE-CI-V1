import { createFileRoute } from '@tanstack/react-router'
import { authenticateAdminRequest } from '../lib/server/admin-auth.ts'
import {
  GovernanceError,
  executeAdminGovernanceAction,
  getAdminGovernanceState,
  recordBlockedGovernanceAttempt,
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
  const auth = await authenticateAdminRequest(request, sourceEnv, { requireWrite: false })
  if (!auth.ok || !auth.actor) {
    return jsonResponse({ ok: false, error: auth.error ?? 'Unauthorized' }, auth.status)
  }
  const state = await getAdminGovernanceState(sourceEnv)
  return jsonResponse({ ok: true, actor: auth.actor, state }, 200)
}

export async function handleAdminGovernancePost(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const auth = await authenticateAdminRequest(request, sourceEnv, { requireWrite: true })
  if (!auth.ok || !auth.actor) {
    if (auth.status === 403 && auth.actor) {
      let attemptedAction = 'unauthorized_mutation'
      try {
        const cloned = await request.clone().json()
        if (cloned && typeof cloned === 'object' && !Array.isArray(cloned) && typeof cloned.action === 'string') {
          attemptedAction = cloned.action.trim() || attemptedAction
        }
      } catch {
        // Ignore unparseable body for audit context
      }
      await recordBlockedGovernanceAttempt(
        auth.actor,
        {
          action: attemptedAction,
          targetType: 'governance_security',
          targetId: 'rbac_write_guard',
          statusCode: 403,
          justification: auth.error ?? 'Mutation refusée pour un compte viewer en lecture seule.',
        },
        sourceEnv,
      ).catch(() => {})
    }
    return jsonResponse({ ok: false, error: auth.error ?? 'Unauthorized' }, auth.status)
  }

  let payload: AdminGovernanceActionPayload
  try {
    payload = (await request.json()) as AdminGovernanceActionPayload
  } catch {
    return jsonResponse({ ok: false, error: 'Corps JSON invalide.' }, 400)
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.action !== 'string') {
    return jsonResponse({ ok: false, error: 'Champ "action" manquant ou invalide.' }, 400)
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
      GET: ({ request }) => handleAdminGovernanceGet(request),
      POST: ({ request }) => handleAdminGovernancePost(request),
    },
  },
})
