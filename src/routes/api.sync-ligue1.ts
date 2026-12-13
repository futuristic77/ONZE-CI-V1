import { createFileRoute } from '@tanstack/react-router'

const MIN_SYNC_TOKEN_LENGTH = 16
const MAX_SYNC_TOKEN_LENGTH = 512
const MAX_API_KEY_LENGTH = 512
const MAX_REQUEST_BODY_BYTES = 256
const SYNC_FUNCTION_TIMEOUT_MS = 55_000

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

function isValidSyncToken(value: string) {
  return value.length >= MIN_SYNC_TOKEN_LENGTH
    && value.length <= MAX_SYNC_TOKEN_LENGTH
    && /^[A-Za-z0-9_-]+$/.test(value)
}

function constantTimeEqual(expected: string, actual: string) {
  if (expected.length > MAX_SYNC_TOKEN_LENGTH || actual.length > MAX_SYNC_TOKEN_LENGTH) return false

  const encoder = new TextEncoder()
  const expectedBytes = encoder.encode(expected)
  const actualBytes = encoder.encode(actual)
  if (expectedBytes.length > MAX_SYNC_TOKEN_LENGTH || actualBytes.length > MAX_SYNC_TOKEN_LENGTH) return false

  let difference = expectedBytes.length ^ actualBytes.length
  for (let index = 0; index < MAX_SYNC_TOKEN_LENGTH; index += 1) {
    difference |= (expectedBytes[index] ?? 0) ^ (actualBytes[index] ?? 0)
  }

  return difference === 0
}

export const Route = createFileRoute('/api/sync-ligue1')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expectedToken = process.env.ONZE_SYNC_TOKEN ?? ''
        if (!isValidSyncToken(expectedToken)) {
          return json({ error: 'La synchronisation n’est pas configurée.' }, 503)
        }

        const providedToken = request.headers.get('x-onze-sync-token') ?? ''
        if (!constantTimeEqual(expectedToken, providedToken)) {
          return json({ error: 'Non autorisé.' }, 401)
        }

        const contentLength = Number(request.headers.get('content-length'))
        if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
          return json({ error: 'Corps de requête trop volumineux.' }, 413)
        }

        let bodyText: string
        try {
          bodyText = await request.text()
        } catch {
          return json({ error: 'Corps de requête invalide.' }, 400)
        }
        if (new TextEncoder().encode(bodyText).byteLength > MAX_REQUEST_BODY_BYTES) {
          return json({ error: 'Corps de requête trop volumineux.' }, 413)
        }

        let body: unknown = {}
        if (bodyText.trim()) {
          try {
            body = JSON.parse(bodyText)
          } catch {
            return json({ error: 'JSON invalide.' }, 400)
          }
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return json({ error: 'Corps de requête invalide.' }, 400)
        }
        const options = body as Record<string, unknown>
        if (
          Object.keys(options).some((key) => key !== 'dryRun' && key !== 'season')
          || (options.dryRun !== undefined && typeof options.dryRun !== 'boolean')
          || (options.season !== undefined && options.season !== 2024 && options.season !== 2026)
        ) {
          return json({ error: 'Seuls les paramètres dryRun et season (2024 ou 2026) sont autorisés.' }, 400)
        }
        const dryRun = options.dryRun !== false
        const season = typeof options.season === 'number' ? options.season : 2026

        const apiKey = process.env.API_FOOTBALL_KEY ?? ''
        const supabaseUrl = process.env.SUPABASE_URL ?? ''
        const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
        if (
          !apiKey
          || apiKey.length > MAX_API_KEY_LENGTH
          || /\s/.test(apiKey)
          || !supabaseUrl
          || !serviceRoleKey
        ) {
          return json({ error: 'La synchronisation n’est pas configurée.' }, 503)
        }

        let functionUrl: URL
        try {
          functionUrl = new URL('/functions/v1/sync-ligue1', supabaseUrl)
        } catch {
          return json({ error: 'La synchronisation n’est pas configurée.' }, 503)
        }
        if (functionUrl.protocol !== 'https:') {
          return json({ error: 'La synchronisation n’est pas configurée.' }, 503)
        }

        try {
          const response = await fetch(functionUrl, {
            method: 'POST',
            headers: {
              authorization: `Bearer ${serviceRoleKey}`,
              apikey: serviceRoleKey,
              'content-type': 'application/json',
              'x-api-football-key': apiKey,
              'x-onze-sync-dry-run': String(dryRun),
              'x-onze-sync-season': String(season),
            },
            body: '{}',
            signal: AbortSignal.timeout(SYNC_FUNCTION_TIMEOUT_MS),
            cache: 'no-store',
          })

          const responseBody = await response.text()
          return new Response(responseBody, {
            status: response.status,
            headers: {
              'content-type': response.headers.get('content-type') ?? 'application/json; charset=utf-8',
              'cache-control': 'no-store',
            },
          })
        } catch {
          return json({ error: 'Impossible de joindre le service de synchronisation.' }, 502)
        }
      },
    },
  },
})
