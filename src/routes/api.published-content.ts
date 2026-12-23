import { createFileRoute } from '@tanstack/react-router'
import { loadEditorialOverlay } from '../lib/server/editorial-store.ts'
import { buildPublishedPublicSnapshot } from '../lib/server/publication-engine.ts'

export async function handlePublishedContentGet(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const overlay = loadEditorialOverlay(sourceEnv)
  const snapshot = buildPublishedPublicSnapshot(overlay)
  const etag = `"onze-pub-v${snapshot.cacheVersion}"`
  const ifNoneMatch = request.headers.get('if-none-match')
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        'cache-control': 'public, max-age=0, must-revalidate',
      },
    })
  }

  return new Response(JSON.stringify(snapshot), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      etag,
      'cache-control': 'public, max-age=0, must-revalidate',
      'x-onze-cache-version': String(snapshot.cacheVersion),
    },
  })
}

export const Route = createFileRoute('/api/published-content')({
  server: {
    handlers: {
      GET: ({ request }) => handlePublishedContentGet(request),
    },
  },
})
