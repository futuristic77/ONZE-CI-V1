import { AlertTriangle, CheckCircle2, Edit3, GitMerge, Lock, Plus, Search, ShieldAlert, Trash2, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { CanonicalClubItem, ClubAliasItem } from '@/lib/admin-types'

interface ClubsAliasesPanelProps {
  clubs: CanonicalClubItem[]
  aliases: ClubAliasItem[]
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}

export function ClubsAliasesPanel({ clubs, aliases, busy, onAction }: ClubsAliasesPanelProps) {
  const [search, setSearch] = useState('')
  const [selectedSlug, setSelectedSlug] = useState<string>('sol-fc')
  const [newAlias, setNewAlias] = useState('')
  const [newProvenance, setNewProvenance] = useState('afad')
  const [newSample, setNewSample] = useState('')
  const [newStatus, setNewStatus] = useState<'approved' | 'proposed'>('approved')
  const [newReason, setNewReason] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const [editReason, setEditReason] = useState('')

  const [attachSourceLabel, setAttachSourceLabel] = useState('')
  const [attachTargetSlug, setAttachTargetSlug] = useState('sol-fc')
  const [attachReason, setAttachReason] = useState('')

  const aliasesByClub = useMemo(() => {
    const map = new Map<string, ClubAliasItem[]>()
    for (const a of aliases) {
      const list = map.get(a.canonicalSlug) ?? []
      list.push(a)
      map.set(a.canonicalSlug, list)
    }
    return map
  }, [aliases])

  const filteredClubs = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return clubs
    return clubs.filter((club) => {
      const clubAliases = aliasesByClub.get(club.canonicalSlug) ?? []
      return (
        club.officialName.toLowerCase().includes(q) ||
        club.shortName.toLowerCase().includes(q) ||
        club.canonicalSlug.toLowerCase().includes(q) ||
        clubAliases.some(
          (a) => a.rawAlias.toLowerCase().includes(q) || a.normalizedAlias.toLowerCase().includes(q),
        )
      )
    })
  }, [clubs, aliasesByClub, search])

  const selectedClub =
    clubs.find((c) => c.canonicalSlug === selectedSlug) ?? filteredClubs[0] ?? clubs[0]
  const selectedAliases = aliasesByClub.get(selectedClub?.canonicalSlug ?? '') ?? []
  const pendingProposals = aliases.filter((a) => a.validationStatus === 'proposed')

  async function handleAddAlias(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedClub || !newAlias.trim()) return
    const ok = await onAction({
      action: 'add_alias',
      canonicalSlug: selectedClub.canonicalSlug,
      rawAlias: newAlias.trim(),
      provenance: newProvenance.trim() || 'manual_admin',
      sourceSample: newSample.trim() || newAlias.trim(),
      status: newStatus,
      justification: newReason.trim() || `Ajout manuel d'alias vers ${selectedClub.canonicalSlug}`,
    })
    if (ok) {
      setNewAlias('')
      setNewSample('')
      setNewReason('')
    }
  }

  async function handleAttachAlias(e: React.FormEvent) {
    e.preventDefault()
    if (!attachSourceLabel.trim()) return
    const ok = await onAction({
      action: 'attach_alias',
      canonicalSlug: attachTargetSlug,
      rawAlias: attachSourceLabel.trim(),
      provenance: 'source_reattachment',
      sourceSample: attachSourceLabel.trim(),
      status: 'approved',
      justification: attachReason.trim() || `Rattachement manuel vers ${attachTargetSlug}`,
    })
    if (ok) {
      setAttachSourceLabel('')
      setAttachReason('')
    }
  }

  async function handleSaveEdit(aliasId: string) {
    const ok = await onAction({
      action: 'update_alias',
      aliasId,
      rawAlias: editValue.trim(),
      justification: editReason.trim(),
    })
    if (ok) {
      setEditingId(null)
      setEditValue('')
      setEditReason('')
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Pending alias validation queue */}
      {pendingProposals.length > 0 && (
        <section className="section-card border-l-4 border-l-[#F27D16]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <span className="section-kicker text-[#F27D16]">VALIDATION REQUISE · ALIAS PROPOSÉS</span>
              <h2 className="section-title text-lg mt-0.5">
                Propositions d&apos;alias en attente ({pendingProposals.length})
              </h2>
            </div>
            <span className="text-xs font-medium text-[#5C645E]">
              Aucune fusion automatique sur ressemblance de nom
            </span>
          </div>

          <div className="flex flex-col divide-y divide-[rgba(20,23,21,0.08)]">
            {pendingProposals.map((item) => {
              const targetClub = clubs.find((c) => c.canonicalSlug === item.canonicalSlug)
              return (
                <div
                  key={item.id}
                  className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm text-[#141715]">{item.rawAlias}</strong>
                      <span className="text-xs text-[#5C645E]">→</span>
                      <span className="text-sm font-semibold text-[#0EA652]">
                        {targetClub?.officialName ?? item.canonicalSlug} ({item.canonicalSlug})
                      </span>
                    </div>
                    <p className="text-xs text-[#5C645E] mt-1 tabular-nums">
                      Normalisé : <code className="text-[#141715]">{item.normalizedAlias}</code> · Provenance :{' '}
                      {item.provenance}
                      {item.sourceSample ? ` · Valeur source : « ${item.sourceSample} »` : ''}
                      {typeof item.confidence === 'number' ? ` · Confiance : ${Math.round(item.confidence * 100)}%` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onAction({
                          action: 'validate_alias',
                          aliasId: item.id,
                          justification: `Validation administrateur : ${item.normalizedAlias} → ${item.canonicalSlug}`,
                        })
                      }
                      className="btn-green text-xs py-2 px-3 disabled:opacity-50"
                    >
                      <CheckCircle2 size={14} />
                      <span>Valider vers {item.canonicalSlug}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onAction({
                          action: 'reject_alias',
                          aliasId: item.id,
                          justification: `Proposition rejetée depuis le back-office (${item.normalizedAlias})`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[rgba(229,57,53,0.3)] text-xs font-semibold text-[#E53935] hover:bg-red-50 disabled:opacity-50"
                    >
                      <XCircle size={14} />
                      <span>Rejeter</span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Main split workspace: Canonical Clubs Directory + Selected Club Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section className="section-card lg:col-span-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <span className="section-kicker">RÉFÉRENTIEL CANONIQUE</span>
              <h2 className="section-title text-base mt-0.5 tabular-nums">
                Clubs Ligue 1 ({filteredClubs.length})
              </h2>
            </div>
          </div>

          <label className="relative block mb-3">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5C645E]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un club, slug ou alias (ex. Dabobo, SOL FC)…"
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9] text-[#141715]"
            />
          </label>

          <div className="max-h-[460px] overflow-y-auto divide-y divide-[rgba(20,23,21,0.08)] pr-1">
            {filteredClubs.map((club) => {
              const clubAliases = aliasesByClub.get(club.canonicalSlug) ?? []
              const activeCount = clubAliases.filter((a) => a.validationStatus === 'approved').length
              const pendingCount = clubAliases.filter((a) => a.validationStatus === 'proposed').length
              const isSelected = selectedClub?.canonicalSlug === club.canonicalSlug
              return (
                <button
                  key={club.canonicalSlug}
                  type="button"
                  onClick={() => setSelectedSlug(club.canonicalSlug)}
                  className={`w-full text-left py-2.5 px-2.5 rounded-lg transition-colors flex items-center justify-between gap-2 ${
                    isSelected ? 'bg-[#0EA652]/10' : 'hover:bg-[#F5F7F6]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-[#141715] truncate">{club.officialName}</span>
                      <span className="text-[11px] font-mono text-[#5C645E]">{club.shortName}</span>
                    </div>
                    <div className="text-xs text-[#5C645E] truncate">
                      <code>{club.canonicalSlug}</code> · {club.city}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-semibold text-[#141715]">{activeCount} actifs</div>
                    {pendingCount > 0 && (
                      <div className="text-[11px] font-semibold text-[#F27D16]">{pendingCount} proposé(s)</div>
                    )}
                  </div>
                </button>
              )
            })}
            {filteredClubs.length === 0 && (
              <p className="py-6 text-center text-xs text-[#5C645E]">
                Aucun club canonique ou alias ne correspond à « {search} ».
              </p>
            )}
          </div>
        </section>

        {/* Club Identity & Alias Inspector */}
        <section className="section-card lg:col-span-7 flex flex-col gap-4">
          {selectedClub && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[rgba(20,23,21,0.08)]">
                <div>
                  <span className="section-kicker">IDENTITÉ CANONIQUE</span>
                  <h2 className="section-title text-xl mt-0.5">{selectedClub.officialName}</h2>
                  <p className="text-xs text-[#5C645E] mt-1">
                    Nom court : <strong className="text-[#141715]">{selectedClub.shortName}</strong> · Slug :{' '}
                    <code className="text-[#141715]">{selectedClub.canonicalSlug}</code> · {selectedClub.city} ·{' '}
                    {selectedClub.stadium}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onAction({
                      action: 'merge_clubs',
                      sourceSlug: selectedClub.canonicalSlug,
                      targetSlug: 'asec-mimosas',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[rgba(20,23,21,0.14)] text-xs font-medium text-[#5C645E] hover:bg-[#F5F7F6]"
                  title="Vérifier le garde-fou anti-fusion automatique"
                >
                  <GitMerge size={13} />
                  <span>Garde-fou fusion</span>
                </button>
              </div>

              {/* Alias Table */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C645E] mb-2">
                  Alias enregistrés & historique ({selectedAliases.length})
                </h3>
                <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-[#F8FAF9]/60">
                  {selectedAliases.map((alias) => {
                    const isEditing = editingId === alias.id
                    return (
                      <div key={alias.id} className="p-3 flex flex-col gap-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-[#141715]">{alias.rawAlias}</span>
                              <span
                                className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded ${
                                  alias.validationStatus === 'approved'
                                    ? 'bg-[#0EA652]/12 text-[#003A1F]'
                                    : alias.validationStatus === 'proposed'
                                      ? 'bg-[#F27D16]/15 text-[#9A4A00]'
                                      : 'bg-neutral-200 text-neutral-700'
                                }`}
                              >
                                {alias.validationStatus}
                              </span>
                            </div>
                            <p className="text-xs text-[#5C645E] mt-1 tabular-nums">
                              Normalisé : <code className="text-[#141715]">{alias.normalizedAlias}</code> · Provenance :{' '}
                              {alias.provenance}
                              {alias.sourceSample ? ` · Source brute : « ${alias.sourceSample} »` : ''}
                            </p>
                            {alias.deactivationReason && (
                              <p className="text-xs text-[#E53935] mt-1">
                                Désactivé : {alias.deactivationReason}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {alias.validationStatus === 'proposed' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  onAction({
                                    action: 'validate_alias',
                                    aliasId: alias.id,
                                    justification: `Validation ${alias.normalizedAlias} → ${selectedClub.canonicalSlug}`,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0EA652] text-white text-xs font-semibold hover:bg-[#0b8c45]"
                              >
                                <CheckCircle2 size={12} />
                                <span>Valider</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setEditingId(isEditing ? null : alias.id)
                                setEditValue(alias.rawAlias)
                                setEditReason('')
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[rgba(20,23,21,0.14)] text-xs font-medium text-[#141715] bg-white hover:bg-[#F5F7F6]"
                            >
                              <Edit3 size={12} />
                              <span>Modifier</span>
                            </button>
                            {alias.validationStatus === 'approved' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  onAction({
                                    action: 'deactivate_alias',
                                    aliasId: alias.id,
                                    justification: `Désactivation contrôlée depuis l'administration (${alias.normalizedAlias})`,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[rgba(242,125,22,0.35)] text-xs font-medium text-[#9A4A00] bg-white hover:bg-orange-50"
                                title="Désactiver en conservant l'historique"
                              >
                                <Lock size={12} />
                                <span>Désactiver</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  onAction({
                                    action: 'delete_alias',
                                    aliasId: alias.id,
                                    justification: `Suppression alias non actif (${alias.normalizedAlias})`,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[rgba(229,57,53,0.35)] text-xs font-medium text-[#E53935] bg-white hover:bg-red-50"
                              >
                                <Trash2 size={12} />
                                <span>Supprimer</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="mt-2 pt-2 border-t border-[rgba(20,23,21,0.08)] flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              placeholder="Nouveau libellé alias"
                              className="flex-1 px-2.5 py-1.5 text-xs rounded border border-[rgba(20,23,21,0.16)] bg-white"
                            />
                            <input
                              type="text"
                              value={editReason}
                              onChange={(e) => setEditReason(e.target.value)}
                              placeholder="Justification (obligatoire)"
                              className="flex-1 px-2.5 py-1.5 text-xs rounded border border-[rgba(20,23,21,0.16)] bg-white"
                            />
                            <button
                              type="button"
                              disabled={busy || editValue.trim().length < 2 || editReason.trim().length < 4}
                              onClick={() => handleSaveEdit(alias.id)}
                              className="btn-green text-xs py-1.5 px-3 disabled:opacity-40"
                            >
                              Enregistrer
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Add new alias form */}
              <form
                onSubmit={handleAddAlias}
                className="p-3.5 rounded-lg border border-[rgba(20,23,21,0.1)] bg-[#F8FAF9] flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#141715]">
                    Ajouter un alias pour {selectedClub.officialName}
                  </span>
                  <span className="text-[11px] text-[#5C645E]">Contrôle anti-collision actif</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={newAlias}
                    onChange={(e) => setNewAlias(e.target.value)}
                    placeholder="Libellé observé (ex. Stars Olympic Abobo)"
                    className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-white"
                  />
                  <input
                    type="text"
                    value={newSample}
                    onChange={(e) => setNewSample(e.target.value)}
                    placeholder="Valeur source originale (optionnel)"
                    className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={newProvenance}
                    onChange={(e) => setNewProvenance(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-white"
                  >
                    <option value="afad">Provenance : AFAD</option>
                    <option value="10namic">Provenance : 10NAMIC</option>
                    <option value="asec">Provenance : ASEC</option>
                    <option value="manual_admin">Provenance : Saisie admin</option>
                  </select>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as 'approved' | 'proposed')}
                    className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-white"
                  >
                    <option value="approved">Statut : Approuvé immédiatement</option>
                    <option value="proposed">Statut : Proposition à valider</option>
                  </select>
                  <input
                    type="text"
                    value={newReason}
                    onChange={(e) => setNewReason(e.target.value)}
                    placeholder="Note / preuve source"
                    className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-white"
                  />
                </div>
                <div className="flex justify-end">
                  <button type="submit" disabled={busy || !newAlias.trim()} className="btn-green text-xs py-2 px-4">
                    <Plus size={14} />
                    <span>Ajouter l&apos;alias</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Attach an unknown raw label to an existing canonical club */}
      <section className="section-card">
        <div className="flex items-start gap-2.5 mb-3">
          <ShieldAlert size={18} className="text-[#F27D16] shrink-0 mt-0.5" />
          <div>
            <span className="section-kicker">RATTACHEMENT CONTRÔLÉ</span>
            <h2 className="section-title text-base mt-0.5">
              Rattacher un libellé source à un club canonique existant
            </h2>
            <p className="text-xs text-[#5C645E] mt-0.5">
              En cas de collision avec un autre club actif, l&apos;opération est bloquée automatiquement (HTTP 409).
            </p>
          </div>
        </div>
        <form onSubmit={handleAttachAlias} className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-center">
          <input
            type="text"
            required
            value={attachSourceLabel}
            onChange={(e) => setAttachSourceLabel(e.target.value)}
            placeholder="Libellé source brut à rattacher"
            className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
          />
          <select
            value={attachTargetSlug}
            onChange={(e) => setAttachTargetSlug(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
          >
            {clubs.map((c) => (
              <option key={c.canonicalSlug} value={c.canonicalSlug}>
                {c.officialName} ({c.canonicalSlug})
              </option>
            ))}
          </select>
          <input
            type="text"
            value={attachReason}
            onChange={(e) => setAttachReason(e.target.value)}
            placeholder="Justification du rattachement"
            className="px-3 py-2 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
          />
          <button type="submit" disabled={busy || !attachSourceLabel.trim()} className="btn-green text-xs py-2 px-4 justify-center">
            <AlertTriangle size={14} />
            <span>Rattacher l&apos;alias</span>
          </button>
        </form>
      </section>
    </div>
  )
}
