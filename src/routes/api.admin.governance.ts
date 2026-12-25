import { createFileRoute } from '@tanstack/react-router'
import { authenticateSupabaseAdminRequest } from '../lib/server/admin-auth.ts'
import {
  GovernanceError,
  createGovernanceRepository,
  executeAdminGovernanceAction,
  getAdminGovernanceStateAsync,
  resolveActivatedStagingRuntimeEnv,
  type AdminGovernanceActionPayload,
} from '../lib/server/admin-governance.ts'
import {
  EDITORIAL_ACTION_NAMES,
  enrichGovernanceStateWithEditorialAsync,
  executeEditorialActionAsync,
} from '../lib/server/editorial-actions.ts'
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
    const repo = createGovernanceRepository(sourceEnv)
    const [baseState, store] = await Promise.all([
      getAdminGovernanceStateAsync(sourceEnv),
      repo.loadStore(),
    ])
    const state = await enrichGovernanceStateWithEditorialAsync(baseState, store, sourceEnv)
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

  let payload: Record<string, unknown>
  try {
    payload = (await request.json()) as Record<string, unknown>
  } catch {
    return jsonResponse({ ok: false, error: 'Corps JSON invalide.' }, 400)
  }

  if (!payload || typeof payload !== 'object' || typeof payload.action !== 'string') {
    return jsonResponse({ ok: false, error: 'Champ "action" manquant.' }, 400)
  }

  try {
    if (EDITORIAL_ACTION_NAMES.has(payload.action)) {
      const repo = createGovernanceRepository(sourceEnv)
      const [baseState, store] = await Promise.all([
        getAdminGovernanceStateAsync(sourceEnv),
        repo.loadStore(),
      ])
      const { message, extra } = await executeEditorialActionAsync({
        payload,
        actor: auth.actor,
        store,
        environmentMode: repo.environmentMode,
        sourceEnv,
      })
      const state = await enrichGovernanceStateWithEditorialAsync(baseState, store, sourceEnv)
      return jsonResponse({ ok: true, message, ...(extra ? { extra } : {}), state }, 200)
    }

    const result = await executeAdminGovernanceAction(
      payload as unknown as AdminGovernanceActionPayload,
      auth.actor,
      sourceEnv,
    )
    const repo = createGovernanceRepository(sourceEnv)
    const store = await repo.loadStore()
    const state = await enrichGovernanceStateWithEditorialAsync(result.state, store, sourceEnv)
    return jsonResponse({ ...result, state }, 200)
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
