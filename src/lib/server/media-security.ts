import crypto from 'node:crypto'
import path from 'node:path'

export type AllowedImageFormat = 'png' | 'jpeg' | 'webp' | 'svg'

export interface ValidatedMediaFile {
  safeFilename: string
  format: AllowedImageFormat
  mimeType: string
  extension: string
  bytes: Buffer
  sha256: string
  sizeBytes: number
  sanitizedSvg: boolean
}

export const MAX_MEDIA_BYTES_BY_TYPE: Record<string, number> = {
  club_logo: 2 * 1024 * 1024,
  player_photo: 3 * 1024 * 1024,
  stadium_photo: 5 * 1024 * 1024,
  club_cover: 5 * 1024 * 1024,
  competition_visual: 4 * 1024 * 1024,
  editorial_image: 5 * 1024 * 1024,
}

const ALLOWED_EXTENSIONS = new Map<string, AllowedImageFormat>([
  ['.png', 'png'],
  ['.jpg', 'jpeg'],
  ['.jpeg', 'jpeg'],
  ['.webp', 'webp'],
  ['.svg', 'svg'],
])

const FORMAT_TO_MIME: Record<AllowedImageFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

const FORMAT_TO_EXT: Record<AllowedImageFormat, string> = {
  png: '.png',
  jpeg: '.jpg',
  webp: '.webp',
  svg: '.svg',
}

const FORBIDDEN_SVG_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /<!\s*(?:DOCTYPE|ENTITY)\b/i, reason: 'Déclaration XML DOCTYPE/ENTITY interdite dans un SVG.' },
  { re: /<\s*script\b/i, reason: 'Balise <script> interdite dans un SVG.' },
  { re: /<\s*foreignObject\b/i, reason: 'Balise <foreignObject> interdite dans un SVG.' },
  { re: /<\s*(?:iframe|object|embed|applet|frame|frameset|meta|base|link)\b/i, reason: 'Balise active ou embarquée interdite dans un SVG.' },
  { re: /\bon[a-z0-9_-]+\s*=/i, reason: 'Attribut gestionnaire d’événement (on*) interdit dans un SVG.' },
  { re: /(?:javascript|vbscript)\s*:/i, reason: 'Schéma d’URL exécutable interdit dans un SVG.' },
  { re: /data\s*:\s*text\/html/i, reason: 'URI data:text/html interdite dans un SVG.' },
  { re: /@import\b/i, reason: 'Directive CSS @import interdite dans un SVG.' },
  { re: /href\s*=\s*["']\s*(?:https?:)?\/\//i, reason: 'Référence externe href interdite dans un SVG.' },
  { re: /xlink:href\s*=\s*["']\s*(?:https?:)?\/\//i, reason: 'Référence externe xlink:href interdite dans un SVG.' },
]

export class MediaValidationError extends Error {
  statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
  }
}

export function sanitizeEntitySegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!cleaned || cleaned.includes('..') || cleaned.length > 96) {
    throw new MediaValidationError(400, "Identifiant d'entité invalide pour le stockage média.")
  }
  return cleaned
}

export function sanitizeOriginalFilename(raw: string): string {
  const base = path.basename(raw.replace(/\\/g, '/'))
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/\.+/g, '.')
  if (!cleaned || cleaned.startsWith('.')) {
    return 'media-asset'
  }
  return cleaned.slice(0, 80)
}

function detectMagicFormat(bytes: Buffer): AllowedImageFormat | null {
  if (bytes.length < 12) return null
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png'
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }
  // WEBP: RIFF....WEBP
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp'
  }
  // SVG text check
  const head = bytes.subarray(0, Math.min(bytes.length, 2048)).toString('utf-8').trimStart()
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && /<svg\b/i.test(head))) {
    return 'svg'
  }
  return null
}

export function sanitizeStrictSvg(rawText: string): string {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim()
  if (!/<svg\b/i.test(trimmed) || !/<\/svg\s*>/i.test(trimmed)) {
    throw new MediaValidationError(400, 'Contenu SVG invalide : balise <svg>…</svg> requise.')
  }
  // Remove XML comments that could hide dangerous payloads
  const withoutComments = trimmed.replace(/<!--[\s\S]*?-->/g, '')
  for (const rule of FORBIDDEN_SVG_PATTERNS) {
    if (rule.re.test(withoutComments)) {
      throw new MediaValidationError(400, `SVG refusé : ${rule.reason}`)
    }
  }
  // Reject any inline CSS expression() or remote url()
  if (/expression\s*\(/i.test(withoutComments) || /url\s*\(\s*["']?\s*(?:https?:|javascript:|data:)/i.test(withoutComments)) {
    throw new MediaValidationError(400, 'SVG refusé : règle CSS url() externe ou expression() interdite.')
  }
  // Strip optional <?xml ...?> processing instruction so browser renders cleanly
  const cleaned = withoutComments.replace(/<\?xml[\s\S]*?\?>/gi, '').trim()
  return cleaned
}

export function validateAndSanitizeMediaUpload(params: {
  filename: string
  declaredMimeType?: string | null
  bytes: Buffer
  assetType: string
}): ValidatedMediaFile {
  const maxBytes = MAX_MEDIA_BYTES_BY_TYPE[params.assetType] ?? 3 * 1024 * 1024
  if (!params.bytes || params.bytes.length === 0) {
    throw new MediaValidationError(400, 'Le fichier sélectionné est vide.')
  }
  if (params.bytes.length > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(1)
    throw new MediaValidationError(413, `Fichier trop volumineux (maximum ${maxMb} Mo pour ${params.assetType}).`)
  }

  const safeFilename = sanitizeOriginalFilename(params.filename)
  const ext = path.extname(safeFilename).toLowerCase()
  const extFormat = ALLOWED_EXTENSIONS.get(ext)
  if (!extFormat) {
    throw new MediaValidationError(
      400,
      'Format non autorisé. Extensions acceptées : PNG, JPG, JPEG, WEBP, SVG.',
    )
  }

  const magicFormat = detectMagicFormat(params.bytes)
  if (!magicFormat) {
    throw new MediaValidationError(
      400,
      'Contenu binaire non reconnu ou incompatible avec une image valide (PNG, JPG, WEBP, SVG).',
    )
  }
  if (magicFormat !== extFormat) {
    throw new MediaValidationError(
      400,
      `Incohérence de format détectée : extension ${ext} mais contenu réel ${magicFormat.toUpperCase()}.`,
    )
  }

  const declared = (params.declaredMimeType ?? '').trim().toLowerCase()
  if (declared && declared !== 'application/octet-stream') {
    const validMimes = new Set([FORMAT_TO_MIME[magicFormat]])
    if (magicFormat === 'jpeg') validMimes.add('image/jpg')
    if (!validMimes.has(declared)) {
      throw new MediaValidationError(
        400,
        `Type MIME déclaré (${declared}) incohérent avec le format réel (${FORMAT_TO_MIME[magicFormat]}).`,
      )
    }
  }

  let finalBytes = params.bytes
  let sanitizedSvg = false
  if (magicFormat === 'svg') {
    const svgClean = sanitizeStrictSvg(params.bytes.toString('utf-8'))
    finalBytes = Buffer.from(svgClean, 'utf-8')
    sanitizedSvg = true
  }

  const sha256 = crypto.createHash('sha256').update(finalBytes).digest('hex')
  return {
    safeFilename,
    format: magicFormat,
    mimeType: FORMAT_TO_MIME[magicFormat],
    extension: FORMAT_TO_EXT[magicFormat],
    bytes: finalBytes,
    sha256,
    sizeBytes: finalBytes.length,
    sanitizedSvg,
  }
}

export function buildStorageObjectPath(params: {
  visibility: 'draft' | 'public'
  entityType: string
  entityId: string
  sha256: string
  extension: string
}): string {
  const entityType = sanitizeEntitySegment(params.entityType)
  const entityId = sanitizeEntitySegment(params.entityId)
  const ext = params.extension.startsWith('.') ? params.extension.toLowerCase() : `.${params.extension.toLowerCase()}`
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new MediaValidationError(400, 'Extension de stockage non autorisée.')
  }
  const shortHash = params.sha256.replace(/[^a-f0-9]/gi, '').slice(0, 16)
  return `${params.visibility}/${entityType}/${entityId}/${shortHash}${ext}`
}

export function resolveSafeLocalMediaPath(baseDir: string, relativeObjectPath: string): string {
  const resolvedBase = path.resolve(baseDir)
  const resolvedTarget = path.resolve(resolvedBase, relativeObjectPath)
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new MediaValidationError(400, 'Chemin média interdit hors du répertoire autorisé.')
  }
  return resolvedTarget
}
