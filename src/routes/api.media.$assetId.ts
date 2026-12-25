import fs from 'node:fs'

import { createFileRoute } from '@tanstack/react-router'
import { authenticateSupabaseAdminRequest } from '../lib/server/admin-auth.ts'
import { resolveActivatedStagingRuntimeEnv } from '../lib/server/admin-governance.ts'
import { resolveLocalMediaRootDir } from '../lib/server/editorial-store.ts'
import { GovernanceError } from '../lib/server/governance/repository.ts'
import { MediaValidationError, resolveSafeLocalMediaPath } from '../lib/server/media-security.ts'
import {
  downloadMediaObjectFromStagingStorage,
  isStagingEditorialMode,
  loadEditorialOverlayAsync,
} from '../lib/server/staging-editorial-adapter.ts'

export async function handleMediaAssetGet(
  request: Request,
  assetId: string,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const overlay = await loadEditorialOverlayAsync(sourceEnv)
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
    let bytes: Buffer
    if (isStagingEditorialMode(sourceEnv)) {
      const dl = await downloadMediaObjectFromStagingStorage(
        {
          bucketName: asset.bucketName || 'onze-ci-media',
          storagePath: asset.storagePath,
        },
        sourceEnv,
      )
      bytes = dl.bytes
    } else {
      const mediaRoot = resolveLocalMediaRootDir(sourceEnv)
      const diskPath = resolveSafeLocalMediaPath(mediaRoot, asset.storagePath)
      if (!fs.existsSync(diskPath)) {
        return new Response('Media file missing', { status: 404 })
      }
      bytes = fs.readFileSync(diskPath)
    }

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
    return new Response(new Uint8Array(bytes), { status: 200, headers })
  } catch (err) {
    if (err instanceof MediaValidationError) {
      return new Response(err.message, { status: err.statusCode })
    }
    if (err instanceof GovernanceError) {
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
