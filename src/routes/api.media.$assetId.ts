import fs from 'node:fs'

import { createFileRoute } from '@tanstack/react-router'
import { authenticateSupabaseAdminRequest } from '../lib/server/admin-auth.ts'
import { resolveActivatedStagingRuntimeEnv } from '../lib/server/admin-governance.ts'
import { loadEditorialOverlay, resolveLocalMediaRootDir } from '../lib/server/editorial-store.ts'
import { MediaValidationError, resolveSafeLocalMediaPath } from '../lib/server/media-security.ts'

export async function handleMediaAssetGet(
  request: Request,
  assetId: string,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const overlay = loadEditorialOverlay(sourceEnv)
  const asset = overlay.mediaAssets.find((m) => m.id === assetId)
  if (!asset || asset.archived) {
    return new Response('Not found', { status: 404 })
  }

  // Strictly block draft media from unauthenticated public visitors.
  if (asset.visibility !== 'public' || asset.publicationStatus !== 'published') {
    const auth = await authenticateSupabaseAdminRequest(request, sourceEnv)
    if (!auth.ok) {
      return new Response('Forbidden', { status: 403 })
    }
  }

  try {
    const mediaRoot = resolveLocalMediaRootDir(sourceEnv)
    const diskPath = resolveSafeLocalMediaPath(mediaRoot, asset.storagePath)
    if (!fs.existsSync(diskPath)) {
      return new Response('Media file missing', { status: 404 })
    }
    const bytes = fs.readFileSync(diskPath)
    const headers: Record<string, string> = {
      'content-type': asset.mimeType,
      'x-content-type-options': 'nosniff',
      'cache-control':
        asset.visibility === 'public'
          ? 'public, max-age=3600, stale-while-revalidate=86400'
          : 'private, no-store',
      etag: `"${asset.sha256.slice(0, 16)}-v${asset.version}"`,
    }
    if (asset.mimeType === 'image/svg+xml') {
      headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    }
    return new Response(bytes, { status: 200, headers })
  } catch (err) {
    if (err instanceof MediaValidationError) {
      return new Response(err.message, { status: err.statusCode })
    }
    return new Response('Media read error', { status: 500 })
  }
}

export const Route = createFileRoute('/api/media/$assetId')({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        handleMediaAssetGet(request, params.assetId, resolveActivatedStagingRuntimeEnv()),
    },
  },
})
