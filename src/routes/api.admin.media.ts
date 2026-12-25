import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { createFileRoute } from '@tanstack/react-router'
import type { AdminMediaAssetItem, MediaAssetType, MediaCropHint } from '../lib/admin-types.ts'
import { authenticateSupabaseAdminRequest } from '../lib/server/admin-auth.ts'
import { resolveActivatedStagingRuntimeEnv } from '../lib/server/admin-governance.ts'
import {
  bumpCacheTags,
  resolveLocalMediaRootDir,
} from '../lib/server/editorial-store.ts'
import {
  MediaValidationError,
  buildStorageObjectPath,
  resolveSafeLocalMediaPath,
  validateAndSanitizeMediaUpload,
} from '../lib/server/media-security.ts'
import { attachMediaToOverlay } from '../lib/server/publication-engine.ts'
import {
  isStagingEditorialMode,
  loadEditorialOverlayAsync,
  saveEditorialOverlayAsync,
  uploadMediaObjectToStagingStorage,
} from '../lib/server/staging-editorial-adapter.ts'

const VALID_ENTITY_TYPES = new Set(['club', 'player', 'stadium', 'competition', 'editorial'])
const VALID_ASSET_TYPES = new Set<MediaAssetType>([
  'club_logo',
  'player_photo',
  'stadium_photo',
  'club_cover',
  'competition_visual',
  'editorial_image',
])

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  })
}

function parseCropHint(raw: unknown): MediaCropHint | null {
  if (!raw) return null
  let obj: Record<string, unknown> | null = null
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>
    } catch {
      return null
    }
  } else if (typeof raw === 'object') {
    obj = raw as Record<string, unknown>
  }
  if (!obj) return null
  const x = Math.min(100, Math.max(0, Number(obj.x ?? 50)))
  const y = Math.min(100, Math.max(0, Number(obj.y ?? 50)))
  const zoom = Math.min(3, Math.max(1, Number(obj.zoom ?? 1)))
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) return null
  return { x: Math.round(x), y: Math.round(y), zoom: Number(zoom.toFixed(2)) }
}

export async function handleAdminMediaPost(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const auth = await authenticateSupabaseAdminRequest(request, sourceEnv)
  if (!auth.ok || !auth.actor) {
    return jsonResponse({ ok: false, error: auth.error ?? 'Unauthorized', code: auth.code }, auth.status)
  }

  try {
    const contentType = (request.headers.get('content-type') ?? '').toLowerCase()
    let filename = ''
    let declaredMimeType = ''
    let bytes: Buffer
    let entityType = 'club'
    let entityId = ''
    let entityLabel = ''
    let assetType: MediaAssetType = 'club_logo'
    let visibility: 'draft' | 'public' = 'draft'
    let altText = ''
    let credit = ''
    let cropHint: MediaCropHint | null = null

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData()
      const file = form.get('file')
      if (!file || typeof file === 'string') {
        return jsonResponse({ ok: false, error: 'Fichier image manquant.' }, 400)
      }
      filename = file.name
      declaredMimeType = file.type || ''
      bytes = Buffer.from(await file.arrayBuffer())
      entityType = String(form.get('entityType') ?? 'club').trim()
      entityId = String(form.get('entityId') ?? '').trim()
      entityLabel = String(form.get('entityLabel') ?? entityId).trim()
      assetType = String(form.get('assetType') ?? 'club_logo').trim() as MediaAssetType
      visibility = form.get('visibility') === 'public' ? 'public' : 'draft'
      altText = String(form.get('altText') ?? '').trim()
      credit = String(form.get('credit') ?? '').trim()
      cropHint = parseCropHint(form.get('cropHint'))
    } else {
      const body = (await request.json()) as Record<string, unknown>
      filename = String(body.filename ?? '').trim()
      declaredMimeType = String(body.mimeType ?? '').trim()
      const base64 = String(body.base64Data ?? '').replace(/^data:[^;]+;base64,/, '')
      if (!base64) {
        return jsonResponse({ ok: false, error: 'Contenu base64 manquant.' }, 400)
      }
      bytes = Buffer.from(base64, 'base64')
      entityType = String(body.entityType ?? 'club').trim()
      entityId = String(body.entityId ?? '').trim()
      entityLabel = String(body.entityLabel ?? entityId).trim()
      assetType = String(body.assetType ?? 'club_logo').trim() as MediaAssetType
      visibility = body.visibility === 'public' ? 'public' : 'draft'
      altText = String(body.altText ?? '').trim()
      credit = String(body.credit ?? '').trim()
      cropHint = parseCropHint(body.cropHint)
    }

    if (!VALID_ENTITY_TYPES.has(entityType)) {
      return jsonResponse({ ok: false, error: "Type d'entité invalide." }, 400)
    }
    if (!VALID_ASSET_TYPES.has(assetType)) {
      return jsonResponse({ ok: false, error: 'Type de média invalide.' }, 400)
    }
    if (!entityId) {
      return jsonResponse({ ok: false, error: "Identifiant d'entité canonique requis." }, 400)
    }

    const validated = validateAndSanitizeMediaUpload({
      filename,
      declaredMimeType,
      bytes,
      assetType,
    })

    const storagePath = buildStorageObjectPath({
      visibility,
      entityType,
      entityId,
      sha256: validated.sha256,
      extension: validated.extension,
    })

    const overlay = await loadEditorialOverlayAsync(sourceEnv)
    const bucketName = overlay.settings.defaultBucketName || 'onze-ci-media'

    if (isStagingEditorialMode(sourceEnv)) {
      await uploadMediaObjectToStagingStorage(
        {
          bucketName,
          storagePath,
          bytes: validated.bytes,
          mimeType: validated.mimeType,
        },
        sourceEnv,
      )
    } else {
      const mediaRoot = resolveLocalMediaRootDir(sourceEnv)
      const diskPath = resolveSafeLocalMediaPath(mediaRoot, storagePath)
      fs.mkdirSync(path.dirname(diskPath), { recursive: true })
      fs.writeFileSync(diskPath, validated.bytes)
    }

    const assetId = `med-${crypto.randomUUID().slice(0, 8)}`
    const asset: AdminMediaAssetItem = {
      id: assetId,
      entityType: entityType as AdminMediaAssetItem['entityType'],
      entityId,
      entityLabel: entityLabel || entityId,
      assetType,
      filename: validated.safeFilename,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      storagePath,
      bucketName,
      url: `/api/media/${assetId}?v=1`,
      version: 1,
      visibility,
      publicationStatus: visibility === 'public' ? 'published' : 'ready_to_publish',
      cropHint,
      altText: altText || `${assetType} ${entityLabel || entityId}`,
      credit: credit || 'Import administrateur ONZE CI',
      sha256: validated.sha256,
      uploadedBy: auth.actor.email ?? auth.actor.id,
      uploadedAt: new Date().toISOString(),
      replacesAssetId: null,
      archived: false,
    }

    attachMediaToOverlay({ overlay, asset, actor: auth.actor })
    if (visibility === 'public') {
      if (asset.assetType === 'club_logo') {
        const club = overlay.clubs.find((c) => c.canonicalSlug === asset.entityId)
        if (club) {
          club.logoUrl = asset.url
          club.logoVersion = asset.version
        }
      } else if (asset.assetType === 'club_cover') {
        const club = overlay.clubs.find((c) => c.canonicalSlug === asset.entityId)
        if (club) {
          club.coverUrl = asset.url
        }
      } else if (asset.assetType === 'player_photo') {
        const player = overlay.players.find((p) => p.id === asset.entityId || p.slug === asset.entityId)
        if (player) {
          player.portraitUrl = asset.url
          player.photoVersion = asset.version
          player.photoCrop = asset.cropHint
        }
      }
      bumpCacheTags(overlay, ['media', 'home', 'clubs', 'players', 'matches'])
    }

    await saveEditorialOverlayAsync(overlay, { actor: auth.actor, sourceEnv })

    return jsonResponse(
      {
        ok: true,
        message: validated.sanitizedSvg
          ? 'SVG assaini et importé avec succès (brouillon prêt à publier).'
          : 'Média importé et sécurisé avec succès.',
        asset,
        sanitizedSvg: validated.sanitizedSvg,
      },
      201,
    )
  } catch (err) {
    if (err instanceof MediaValidationError) {
      return jsonResponse({ ok: false, error: err.message }, err.statusCode)
    }
    const msg = err instanceof Error ? err.message : 'Erreur lors de l’import du média.'
    return jsonResponse({ ok: false, error: msg }, 500)
  }
}

export async function handleAdminMediaDelete(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const auth = await authenticateSupabaseAdminRequest(request, sourceEnv)
  if (!auth.ok || !auth.actor) {
    return jsonResponse({ ok: false, error: auth.error ?? 'Unauthorized', code: auth.code }, auth.status)
  }
  let body: { assetId?: string; reason?: string }
  try {
    body = (await request.json()) as { assetId?: string; reason?: string }
  } catch {
    return jsonResponse({ ok: false, error: 'Corps JSON invalide.' }, 400)
  }
  const assetId = String(body.assetId ?? '').trim()
  if (!assetId) {
    return jsonResponse({ ok: false, error: 'assetId requis.' }, 400)
  }
  const overlay = await loadEditorialOverlayAsync(sourceEnv)
  const asset = overlay.mediaAssets.find((m) => m.id === assetId && !m.archived)
  if (!asset) {
    return jsonResponse({ ok: false, error: 'Média introuvable ou déjà archivé.' }, 404)
  }
  asset.archived = true
  asset.visibility = 'draft'
  asset.publicationStatus = 'rejected'
  for (const club of overlay.clubs) {
    if (club.logoUrl?.includes(asset.id)) club.logoUrl = null
    if (club.coverUrl?.includes(asset.id)) club.coverUrl = null
  }
  for (const player of overlay.players) {
    if (player.portraitUrl?.includes(asset.id)) player.portraitUrl = null
  }
  overlay.auditTrail.unshift({
    id: `aud-med-del-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    actorId: auth.actor.id,
    actorEmail: auth.actor.email,
    action: 'archive_media',
    targetType: 'media_asset',
    targetId: asset.id,
    beforeState: { filename: asset.filename, version: asset.version, entityId: asset.entityId },
    afterState: { archived: true },
    justification: String(body.reason ?? 'Archivage média confirmé depuis /administration').trim(),
  })
  bumpCacheTags(overlay, ['media', 'home', 'clubs', 'players', 'matches'])
  await saveEditorialOverlayAsync(overlay, { actor: auth.actor, sourceEnv })
  return jsonResponse({ ok: true, message: 'Média archivé (historique conservé).', assetId })
}

export const Route = createFileRoute('/api/admin/media')({
  server: {
    handlers: {
      POST: ({ request }) => handleAdminMediaPost(request, resolveActivatedStagingRuntimeEnv()),
      DELETE: ({ request }) => handleAdminMediaDelete(request, resolveActivatedStagingRuntimeEnv()),
    },
  },
})
