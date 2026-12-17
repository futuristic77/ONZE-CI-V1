import { createFileRoute } from '@tanstack/react-router'
import { verifyCollectorOrAdminRequest } from '../lib/server/admin-auth.ts'
import { getApprovedAliasesPayload } from '../lib/server/admin-governance.ts'

export async function handleApprovedAliasesGet(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const auth = await verifyCollectorOrAdminRequest(request, sourceEnv)
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error ?? 'Unauthorized' }), {
      status: auth.status,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    })
  }

  const payload = await getApprovedAliasesPayload(sourceEnv)
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  })
}

export const Route = createFileRoute('/api/internal/approved-aliases')({
  server: {
    handlers: {
      GET: ({ request }) => handleApprovedAliasesGet(request),
    },
  },
})
