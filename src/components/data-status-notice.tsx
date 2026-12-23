import { AlertCircle, Archive, Clock3, ShieldCheck, Sparkles } from 'lucide-react'
import { getPublicDataStatusMeta, type PublicDataStatus } from '@/lib/data-status'

export function DataStatusNotice({
  status,
  sectionLabel,
  detail,
  compact = false,
}: {
  status: PublicDataStatus
  sectionLabel?: string
  detail?: string
  compact?: boolean
}) {
  const meta = getPublicDataStatusMeta(status, detail)

  const variantClasses =
    status === 'official_verified'
      ? 'is-validated'
      : status === 'demo'
        ? 'is-demo'
        : status === 'external_unconfirmed'
          ? 'bg-amber-50/90 border border-amber-300/60 text-amber-950'
          : status === 'historical'
            ? 'bg-slate-100/90 border border-slate-300/70 text-slate-800'
            : 'bg-zinc-100/90 border border-zinc-300/70 text-zinc-800'

  const Icon =
    status === 'official_verified'
      ? ShieldCheck
      : status === 'demo'
        ? Sparkles
        : status === 'external_unconfirmed'
          ? Clock3
          : status === 'historical'
            ? Archive
            : AlertCircle

  return (
    <div
      className={`onze-provenance-banner ${variantClasses}`}
      style={compact ? { padding: '7px 12px', fontSize: 12 } : undefined}
      role="note"
      data-public-data-status={status}
    >
      <Icon size={15} className="shrink-0" style={{ marginTop: 2 }} />
      <span>
        <strong>{meta.label}</strong>
        {sectionLabel ? ` (${sectionLabel})` : ''} : {meta.defaultDetail}
      </span>
    </div>
  )
}
