import { createFileRoute } from '@tanstack/react-router'
import { verifySupabaseAdminRequest } from '@/lib/server/admin-auth'
import { runReadOnlyStagingCheck } from '@/lib/server/python-scraper-bridge'

export { verifySupabaseAdminRequest }

export const Route = createFileRoute('/api/internal/staging-status')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // Fail-closed: never rely on spoofable HTTP Host headers.
        // Require a verified Supabase Auth admin session via existing Supabase Auth.
        const isAuthorizedAdmin = await verifySupabaseAdminRequest(request)
        if (!isAuthorizedAdmin) {
          return new Response(JSON.stringify({ error: 'Unauthorized' }), {
            status: 401,
            headers: {
              'content-type': 'application/json',
              'cache-control': 'no-store',
            },
          })
        }

        const report = runReadOnlyStagingCheck()
        return new Response(JSON.stringify(report), {
          status: report.connection_ok ? 200 : 503,
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
          },
        })
      },
    },
  },
})
