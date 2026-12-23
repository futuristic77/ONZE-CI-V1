import { createFileRoute } from '@tanstack/react-router'
import { verifyCollectorOrAdminRequest } from '../lib/server/admin-auth.ts'
import {
  GovernanceError,
  getApprovedAliasesPayloadAsync,
  resolveActivatedStagingRuntimeEnv,
} from '../lib/server/admin-governance.ts'
import { redactSecrets } from '../lib/server/python-scraper-bridge.ts'

export async function handleApprovedAliasesGet(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const auth = await verifyCollectorOrAdminRequest(request, sourceEnv)
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error ?? 'Unauthorized', code: auth.code }), {
      status: auth.status,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    })
  }

  try {
    const payload = await getApprovedAliasesPayloadAsync(sourceEnv)
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    })
  } catch (err) {
    if (err instanceof GovernanceError) {
      return new Response(
        JSON.stringify({ ok: false, error: redactSecrets(err.message, sourceEnv) }),
        {
          status: err.statusCode,
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
          },
        },
      )
    }
    const msg = err instanceof Error ? err.message : 'Erreur interne alias approuvés.'
    return new Response(JSON.stringify({ ok: false, error: redactSecrets(msg, sourceEnv) }), {
      status: 500,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    })
  }
}

export const Route = createFileRoute('/api/internal/approved-aliases')({
  server: {
    handlers: {
      GET: ({ request }) => handleApprovedAliasesGet(request, resolveActivatedStagingRuntimeEnv()),
    },
  },
})
