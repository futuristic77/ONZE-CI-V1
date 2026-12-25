import {
  Archive,
  CheckCircle2,
  Crop,
  Eye,
  Image as ImageIcon,
  Loader2,
  Rocket,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  AdminMediaAssetItem,
  AdminPlayerGovernanceItem,
  CanonicalClubItem,
  MediaAssetType,
} from '@/lib/admin-types'

interface MediaManagerPanelProps {
  mediaAssets: AdminMediaAssetItem[]
  clubs: CanonicalClubItem[]
  players: AdminPlayerGovernanceItem[]
  accessToken: string | null
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
  onRefreshState: () => Promise<void>
}

const ASSET_TYPE_OPTIONS: Array<{
  value: MediaAssetType
  label: string
  entityType: AdminMediaAssetItem['entityType']
  hint: string
}> = [
  { value: 'club_logo', label: 'Logo de club', entityType: 'club', hint: 'PNG/WEBP transparent ou SVG assaini (max 2 Mo).' },
  { value: 'player_photo', label: 'Photo de joueur', entityType: 'player', hint: 'Portrait cadré visage (max 3 Mo).' },
  { value: 'club_cover', label: 'Couverture de club', entityType: 'club', hint: 'Format paysage 16:9 recommandé (max 5 Mo).' },
  { value: 'stadium_photo', label: 'Photo de stade', entityType: 'stadium', hint: 'Paysage haute netteté (max 5 Mo).' },
  { value: 'competition_visual', label: 'Visuel compétition', entityType: 'competition', hint: 'Bannière Ligue 1 (max 4 Mo).' },
  { value: 'editorial_image', label: 'Image éditoriale', entityType: 'editorial', hint: 'Média autorisé uniquement (max 5 Mo).' },
]

function AuthorizedDraftPreview({
  asset,
  accessToken,
}: {
  asset: AdminMediaAssetItem
  accessToken: string | null
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
  }, [blobUrl])

  async function loadSecurePreview() {
    if (!accessToken || loading) return
    setLoading(true)
    setError(false)
    try {
      const res = await fetch(asset.url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!res.ok) {
        setError(true)
        return
      }
      const blob = await res.blob()
      const nextUrl = URL.createObjectURL(blob)
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return nextUrl
      })
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  if (blobUrl) {
    return (
      <img
        src={blobUrl}
        alt={asset.altText}
        className="w-full h-full object-contain p-1"
        style={
          asset.cropHint
            ? {
                objectPosition: `${asset.cropHint.x}% ${asset.cropHint.y}%`,
                transform: `scale(${asset.cropHint.zoom})`,
              }
            : undefined
        }
      />
    )
  }

  return (
    <div className="flex flex-col items-center gap-1.5 px-2 text-center">
      <span className="text-[11px] font-semibold text-[#5C645E]">
        Brouillon protégé ({asset.mimeType}) · v{asset.version}
      </span>
      {error && (
        <span className="text-[10px] text-[#E53935]">Aperçu indisponible</span>
      )}
      {!asset.archived && accessToken && (
        <button
          type="button"
          onClick={loadSecurePreview}
          disabled={loading}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[rgba(20,23,21,0.18)] bg-white text-[11px] font-semibold text-[#141715]"
        >
          {loading ? <Loader2 size={11} className="animate-spin" /> : <Eye size={11} />}
          <span>Prévisualiser</span>
        </button>
      )}
    </div>
  )
}

export function MediaManagerPanel({
  mediaAssets,
  clubs,
  players,
  accessToken,
  busy,
  onAction,
  onRefreshState,
}: MediaManagerPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [assetType, setAssetType] = useState<MediaAssetType>('club_logo')
  const [entityId, setEntityId] = useState<string>(clubs[0]?.canonicalSlug ?? 'asec-mimosas')
  const [customEntityLabel, setCustomEntityLabel] = useState('')
  const [altText, setAltText] = useState('')
  const [credit, setCredit] = useState('')
  const [cropX, setCropX] = useState(50)
  const [cropY, setCropY] = useState(30)
  const [cropZoom, setCropZoom] = useState(1)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number>(0)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [filterType, setFilterType] = useState<'all' | MediaAssetType>('all')
  const [libraryTab, setLibraryTab] = useState<'active' | 'archived'>('active')
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null)
  const [confirmPublishId, setConfirmPublishId] = useState<string | null>(null)

  const selectedConfig = ASSET_TYPE_OPTIONS.find((o) => o.value === assetType) ?? ASSET_TYPE_OPTIONS[0]

  const activeCount = useMemo(() => mediaAssets.filter((m) => !m.archived).length, [mediaAssets])
  const archivedCount = useMemo(() => mediaAssets.filter((m) => m.archived).length, [mediaAssets])

  const filteredAssets = useMemo(() => {
    const byArchive = mediaAssets.filter((m) => (libraryTab === 'archived' ? m.archived : !m.archived))
    if (filterType === 'all') return byArchive
    return byArchive.filter((m) => m.assetType === filterType)
  }, [mediaAssets, filterType, libraryTab])

  function handlePickedFile(file: File | null) {
    setUploadError(null)
    setUploadSuccess(null)
    if (!file) {
      setSelectedFile(null)
      setPreviewUrl(null)
      return
    }
    const extOk = /\.(png|jpe?g|webp|svg)$/i.test(file.name)
    if (!extOk) {
      setUploadError('Format non autorisé. Utilisez PNG, JPG, JPEG, WEBP ou SVG.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Fichier trop volumineux (limite absolue : 5 Mo).')
      return
    }
    setSelectedFile(file)
    const objUrl = URL.createObjectURL(file)
    setPreviewUrl(objUrl)
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedFile || !accessToken || !entityId.trim()) return
    setUploading(true)
    setUploadError(null)
    setUploadSuccess(null)
    setUploadProgress(20)
    try {
      const form = new FormData()
      form.append('file', selectedFile)
      form.append('assetType', assetType)
      form.append('entityType', selectedConfig.entityType)
      form.append('entityId', entityId.trim())
      form.append(
        'entityLabel',
        customEntityLabel.trim() ||
          (selectedConfig.entityType === 'club'
            ? (clubs.find((c) => c.canonicalSlug === entityId)?.officialName ?? entityId)
            : selectedConfig.entityType === 'player'
              ? (players.find((p) => p.id === entityId || p.slug === entityId)?.fullName ?? entityId)
              : entityId),
      )
      form.append('visibility', 'draft')
      form.append('altText', altText.trim())
      form.append('credit', credit.trim())
      form.append('cropHint', JSON.stringify({ x: cropX, y: cropY, zoom: cropZoom }))
      setUploadProgress(55)

      const res = await fetch('/api/admin/media', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      })
      setUploadProgress(85)
      const json = (await res.json()) as { ok?: boolean; error?: string; message?: string }
      if (!res.ok || !json.ok) {
        setUploadError(json.error ?? `Import refusé (HTTP ${res.status}).`)
        return
      }
      setUploadProgress(100)
      setUploadSuccess(json.message ?? 'Média enregistré en brouillon sécurisé.')
      setSelectedFile(null)
      setPreviewUrl(null)
      setAltText('')
      setCredit('')
      if (fileInputRef.current) fileInputRef.current.value = ''
      await onRefreshState()
    } catch {
      setUploadError('Erreur réseau lors de l’envoi du média.')
    } finally {
      setUploading(false)
      setTimeout(() => setUploadProgress(0), 1200)
    }
  }

  async function handleArchive(assetId: string) {
    if (!accessToken) return
    try {
      const res = await fetch('/api/admin/media', {
        method: 'DELETE',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ assetId, reason: 'Archivage confirmé par administrateur' }),
      })
      if (res.ok) {
        setConfirmArchiveId(null)
        await onRefreshState()
      }
    } catch {
      setUploadError('Erreur lors de l’archivage du média.')
    }
  }

  async function handleExplicitPublishMedia(asset: AdminMediaAssetItem) {
    const ok = await onAction({
      action: 'publish_to_onze_ci',
      confirmed: true,
      selectedEntityIds: [`media:${asset.id}`],
      justification: `Publication média ${asset.assetType} pour ${asset.entityLabel}`,
    })
    if (ok) {
      setConfirmPublishId(null)
      try {
        window.dispatchEvent(new CustomEvent('onze-ci:published'))
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('onze-ci-published-updates')
          ch.postMessage({ type: 'published', entityId: asset.entityId })
          ch.close()
        }
      } catch {
        // Ignore browser notification failure
      }
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span className="section-kicker">GESTIONNAIRE DE MÉDIAS · STOCKAGE STAGING</span>
            <h2 className="section-title text-lg mt-0.5">
              Importer un logo, une photo joueur ou un visuel
            </h2>
            <p className="text-xs text-[#5C645E] mt-0.5">
              Contrôle magic-bytes, assainissement SVG strict, brouillons isolés dans Storage et versionnement (`?v=N`).
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#003A1F] inline-flex items-center gap-1">
            <ShieldCheck size={13} className="text-[#0EA652]" /> Bucket : onze-ci-media
          </span>
        </div>

        <form onSubmit={handleUpload} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#141715]">Catégorie</span>
                <select
                  value={assetType}
                  onChange={(e) => {
                    const next = e.target.value as MediaAssetType
                    setAssetType(next)
                    if (next === 'club_logo' || next === 'club_cover') {
                      setEntityId(clubs[0]?.canonicalSlug ?? 'asec-mimosas')
                    } else if (next === 'player_photo') {
                      setEntityId(players[0]?.id ?? '')
                    } else {
                      setEntityId('ligue-1-2026-2027')
                    }
                  }}
                  className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs"
                >
                  {ASSET_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#141715]">Entité canonique associée</span>
                {selectedConfig.entityType === 'club' ? (
                  <select
                    value={entityId}
                    onChange={(e) => setEntityId(e.target.value)}
                    className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs"
                  >
                    {clubs.map((c) => (
                      <option key={c.canonicalSlug} value={c.canonicalSlug}>
                        {c.officialName} ({c.canonicalSlug})
                      </option>
                    ))}
                  </select>
                ) : selectedConfig.entityType === 'player' && players.length > 0 ? (
                  <select
                    value={entityId}
                    onChange={(e) => setEntityId(e.target.value)}
                    className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs"
                  >
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.clubSlug})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    value={entityId}
                    onChange={(e) => setEntityId(e.target.value)}
                    placeholder="Ex. stade-felix-houphouet-boigny"
                    className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs"
                  />
                )}
              </label>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragActive(false)
                const dropped = e.dataTransfer.files?.[0] ?? null
                handlePickedFile(dropped)
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`cursor-pointer rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                dragActive
                  ? 'border-[#0EA652] bg-[#0EA652]/8'
                  : 'border-[rgba(20,23,21,0.18)] bg-[#F8FAF9] hover:border-[#0EA652]/60'
              }`}
            >
              <UploadCloud size={26} className="mx-auto text-[#0EA652]" />
              <p className="text-xs font-semibold text-[#141715] mt-2">
                {selectedFile ? selectedFile.name : 'Glisser-déposer une image ou cliquer pour parcourir'}
              </p>
              <p className="text-[11px] text-[#5C645E] mt-1">{selectedConfig.hint}</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => handlePickedFile(e.target.files?.[0] ?? null)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={altText}
                onChange={(e) => setAltText(e.target.value)}
                placeholder="Texte alternatif (accessibilité)"
                className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
              />
              <input
                type="text"
                value={credit}
                onChange={(e) => setCredit(e.target.value)}
                placeholder="Crédit / droits d’utilisation"
                className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
              />
            </div>

            {selectedConfig.entityType !== 'club' && selectedConfig.entityType !== 'player' && (
              <input
                type="text"
                value={customEntityLabel}
                onChange={(e) => setCustomEntityLabel(e.target.value)}
                placeholder="Nom affiché de l'entité (ex. Stade FHB)"
                className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
              />
            )}

            {uploadProgress > 0 && (
              <div className="h-2 rounded bg-[#E6ECE9] overflow-hidden">
                <div
                  className="h-full bg-[#0EA652] transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            )}

            {uploadError && (
              <p className="text-xs font-medium text-[#E53935]" role="alert">
                {uploadError}
              </p>
            )}
            {uploadSuccess && (
              <p className="text-xs font-medium text-[#0EA652] flex items-center gap-1" role="status">
                <CheckCircle2 size={14} /> {uploadSuccess}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={uploading || busy || !selectedFile || !entityId.trim()}
                className="btn-green min-h-[40px] text-xs py-2 px-4 disabled:opacity-50"
              >
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
                <span>Enregistrer en brouillon sécurisé</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 p-3.5 rounded-xl border border-[rgba(20,23,21,0.1)] bg-[#F8FAF9] flex flex-col gap-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#141715]">
              <Crop size={14} className="text-[#0EA652]" /> Prévisualisation &amp; recadrage
            </div>
            <div className="aspect-square max-h-[210px] w-full rounded-lg border border-[rgba(20,23,21,0.12)] bg-white overflow-hidden grid place-items-center">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Aperçu du média"
                  className="w-full h-full object-cover"
                  style={{
                    objectPosition: `${cropX}% ${cropY}%`,
                    transform: `scale(${cropZoom})`,
                  }}
                />
              ) : (
                <div className="text-center text-xs text-[#5C645E] flex flex-col items-center gap-1.5">
                  <ImageIcon size={24} className="text-[#9BA49E]" />
                  <span>Aucun fichier sélectionné</span>
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px] text-[#5C645E]">
              <label className="flex flex-col gap-1">
                <span>X : {cropX}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={cropX}
                  onChange={(e) => setCropX(Number(e.target.value))}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Y : {cropY}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={cropY}
                  onChange={(e) => setCropY(Number(e.target.value))}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Zoom : {cropZoom.toFixed(1)}x</span>
                <input
                  type="range"
                  min={1}
                  max={2.5}
                  step={0.1}
                  value={cropZoom}
                  onChange={(e) => setCropZoom(Number(e.target.value))}
                />
              </label>
            </div>
          </div>
        </form>
      </section>

      <section className="section-card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="section-title text-base tabular-nums">
              Bibliothèque de médias ({filteredAssets.length})
            </h3>
            <div className="inline-flex rounded-lg border border-[rgba(20,23,21,0.14)] overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setLibraryTab('active')}
                className={`px-2.5 py-1 font-semibold ${
                  libraryTab === 'active'
                    ? 'bg-[#141715] text-white'
                    : 'bg-white text-[#5C645E]'
                }`}
              >
                Actifs ({activeCount})
              </button>
              <button
                type="button"
                onClick={() => setLibraryTab('archived')}
                className={`px-2.5 py-1 font-semibold inline-flex items-center gap-1 ${
                  libraryTab === 'archived'
                    ? 'bg-[#141715] text-white'
                    : 'bg-white text-[#5C645E]'
                }`}
              >
                <Archive size={12} /> Historique archivé ({archivedCount})
              </button>
            </div>
          </div>
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | MediaAssetType)}
            className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
          >
            <option value="all">Tous les types</option>
            {ASSET_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        {filteredAssets.length === 0 ? (
          <p className="text-xs text-[#5C645E] py-4 text-center">
            {libraryTab === 'archived'
              ? 'Aucun média archivé dans l’historique.'
              : "Aucun média actif pour le moment. Les brouillons restent invisibles du public jusqu'à leur publication."}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredAssets.map((asset) => (
              <article
                key={asset.id}
                className="rounded-xl border border-[rgba(20,23,21,0.1)] bg-white p-3 flex flex-col gap-2"
              >
                <div className="aspect-video rounded-lg bg-[#F5F7F6] border border-[rgba(20,23,21,0.08)] overflow-hidden grid place-items-center">
                  {asset.visibility === 'public' && !asset.archived ? (
                    <img
                      src={asset.url}
                      alt={asset.altText}
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <AuthorizedDraftPreview asset={asset} accessToken={accessToken} />
                  )}
                </div>
                <div className="text-xs min-w-0">
                  <div className="font-bold text-[#141715] truncate">{asset.entityLabel}</div>
                  <div className="text-[11px] text-[#5C645E] truncate">
                    {asset.assetType} · {Math.round(asset.sizeBytes / 1024)} Ko · v{asset.version}
                  </div>
                  <div className="text-[11px] text-[#5C645E] truncate">
                    Fichier : {asset.filename}
                    {asset.replacesAssetId ? ` · Remplace ${asset.replacesAssetId}` : ''}
                  </div>
                  <div className="text-[11px] font-semibold mt-0.5">
                    {asset.archived ? (
                      <span className="text-[#5C645E]">Archivé (historique conservé)</span>
                    ) : asset.visibility === 'public' ? (
                      <span className="text-[#0EA652]">Publié (public sur ONZE CI)</span>
                    ) : (
                      <span className="text-[#F27D16]">Brouillon (prêt à publier)</span>
                    )}
                  </div>
                </div>
                {!asset.archived && (
                  <div className="flex flex-wrap gap-1.5 mt-auto pt-1">
                    {asset.publicationStatus !== 'published' && (
                      confirmPublishId === asset.id ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleExplicitPublishMedia(asset)}
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0EA652] text-white text-[11px] font-semibold"
                        >
                          <Rocket size={12} /> Confirmer publication
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmPublishId(asset.id)}
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0EA652]/35 text-[11px] font-semibold text-[#003A1F] bg-[#0EA652]/8"
                        >
                          <Rocket size={12} /> Publier ce média
                        </button>
                      )
                    )}
                    {confirmArchiveId === asset.id ? (
                      <button
                        type="button"
                        onClick={() => handleArchive(asset.id)}
                        className="min-h-[34px] px-2.5 py-1 rounded bg-[#E53935] text-white text-[11px] font-semibold"
                      >
                        Confirmer archivage
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmArchiveId(asset.id)}
                        className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[rgba(229,57,53,0.3)] text-[11px] font-semibold text-[#E53935]"
                      >
                        <Trash2 size={12} /> Archiver
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
