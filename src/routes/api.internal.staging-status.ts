import { createFileRoute } from '@tanstack/react-router'
import { verifySupabaseAdminRequest } from '../lib/server/admin-auth.ts'
import { runReadOnlyStagingCheck } from '../lib/server/python-scraper-bridge.ts'

export { verifySupabaseAdminRequest }

export async function handleStagingStatusGet(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  // Fail-closed: never rely on spoofable HTTP Host headers.
  // Require a verified Supabase Auth admin session via existing Supabase Auth.
  const isAuthorizedAdmin = await verifySupabaseAdminRequest(request, sourceEnv)
  if (!isAuthorizedAdmin) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    })
  }

  const report = runReadOnlyStagingCheck(sourceEnv)
  return new Response(JSON.stringify(report), {
    status: report.connection_ok ? 200 : 503,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  })
}

export const Route = createFileRoute('/api/internal/staging-status')({
  server: {
    handlers: {
      GET: ({ request }) => handleStagingStatusGet(request),
    },
  },
})
