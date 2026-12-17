import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  FileCode2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import type {
  AdminAuditEntry,
  AdminGovernanceState,
  AdminPlayerGovernanceItem,
  AdminSourceHealthItem,
  AnomalyCategory,
  AnomalyProposalItem,
} from '@/lib/admin-types'

const ANOMALY_LABELS: Record<AnomalyCategory, string> = {
  unknown_club: 'Club inconnu',
  unknown_player: 'Joueur inconnu',
  probable_alias: 'Alias probable',
  potential_duplicate: 'Doublon potentiel',
  divergent_score: 'Score divergent',
  inconsistent_standing: 'Classement incohérent',
  unreliable_match_status: 'Rencontre sans statut fiable',
  stale_season_data: 'Donnée ancienne saison',
  source_inaccessible: 'Source inaccessible',
}

interface OverviewPanelProps {
  state: AdminGovernanceState
  onNavigate: (tab: 'clubs' | 'players' | 'matches' | 'arbitration' | 'sources' | 'audit') => void
  onOpenMatchArbitration: (matchId: string) => void
}

export function OverviewPanel({ state, onNavigate, onOpenMatchArbitration }: OverviewPanelProps) {
  const j2 = state.matches.find((m) => m.dedupeKey.includes(':j2:'))
  const j5 = state.matches.find((m) => m.dedupeKey.includes(':j5:'))
  const urgentAnomalies = state.anomalies.filter((a) => a.proposalStatus === 'pending_review')
  const pendingAliases = state.aliases.filter((a) => a.validationStatus === 'proposed')

  return (
    <div className="flex flex-col gap-5">
      {/* Operational KPIs — flat structured metrics, no decorative fluff */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('clubs')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Alias à valider</div>
          <div className="text-2xl font-extrabold font-display text-[#141715] mt-1 tabular-nums">
            {state.summary.proposedAliasesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1 tabular-nums">
            {state.summary.approvedAliasesCount} alias actifs · {state.summary.canonicalClubsCount} clubs
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('arbitration')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Matchs à arbitrer</div>
          <div className="text-2xl font-extrabold font-display text-[#F27D16] mt-1 tabular-nums">
            {state.summary.pendingOrDivergentMatchesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1">Divergences & statuts en attente</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sources')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Anomalies ouvertes</div>
          <div className="text-2xl font-extrabold font-display text-[#141715] mt-1 tabular-nums">
            {state.summary.openAnomaliesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1">Propositions avec preuves</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('players')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Joueurs / Sources</div>
          <div className="text-2xl font-extrabold font-display text-[#E53935] mt-1 tabular-nums">
            {state.summary.quarantinedPlayersCount + state.summary.blockedSourcesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1 tabular-nums">
            {state.summary.quarantinedPlayersCount} en quarantaine · {state.summary.blockedSourcesCount} source bloquée
          </div>
        </button>
      </div>

      {/* Phase 3.17 Protected Invariants */}
      <section className="section-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <span className="section-kicker">INVARIANTS PHASE 3.17 · LECTURE PROTÉGÉE</span>
            <h2 className="section-title text-base mt-0.5">Décisions éditoriales de référence</h2>
          </div>
          <span className="text-xs font-semibold text-[#003A1F] inline-flex items-center gap-1">
            <Lock size={13} /> Aucune écriture STAGING / Production
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {j2 && (
            <div className="p-3.5 rounded-lg border border-[#0EA652]/30 bg-[#0EA652]/6 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#003A1F]">J2 · ASEC Mimosas – Stella Club</div>
                <div className="text-sm font-bold text-[#141715] mt-0.5 tabular-nums">
                  {j2.homeScore}–{j2.awayScore} · {j2.status} · {j2.validationStatus}
                </div>
                <div className="text-[11px] text-[#5C645E] mt-0.5">Décision Phase 3.16B verrouillée</div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatchArbitration(j2.id)}
                className="px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6]"
              >
                Consulter
              </button>
            </div>
          )}
          {j5 && (
            <div className="p-3.5 rounded-lg border border-[#F27D16]/35 bg-[#F27D16]/8 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#9A4A00]">J5 · SOL FC – ES Agboville</div>
                <div className="text-sm font-bold text-[#141715] mt-0.5 tabular-nums">
                  {j5.homeScore}–{j5.awayScore} · {j5.validationStatus} (10NAMIC 1–1 vs AFAD 1–2)
                </div>
                <div className="text-[11px] text-[#5C645E] mt-0.5">Maintenu en attente (aucune validation auto)</div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatchArbitration(j5.id)}
                className="px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6]"
              >
                Consulter
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Immediate Interventions Queue */}
      <section className="section-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <span className="section-kicker">INTERVENTIONS PRIORITAIRES</span>
            <h2 className="section-title text-base mt-0.5">Ce qui nécessite votre décision</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('sources')}
            className="text-xs font-semibold text-[#0EA652] hover:underline"
          >
            Ouvrir la file complète des anomalies
          </button>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)]">
          {pendingAliases.map((a) => (
            <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase text-[#F27D16]">Alias proposé</div>
                <div className="text-sm font-semibold text-[#141715]">
                  {a.rawAlias} → <code>{a.canonicalSlug}</code>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('clubs')}
                className="btn-green text-xs py-1.5 px-3"
              >
                Traiter dans Clubs
              </button>
            </div>
          ))}
          {urgentAnomalies.slice(0, 4).map((anom) => (
            <div key={anom.proposalId} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase text-[#5C645E] tabular-nums">
                  {ANOMALY_LABELS[anom.anomalyType]} · Confiance {Math.round(anom.confidence * 100)}%
                </div>
                <div className="text-sm font-semibold text-[#141715]">{anom.title}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  anom.entityType === 'match'
                    ? onNavigate('arbitration')
                    : anom.entityType === 'club'
                      ? onNavigate('clubs')
                      : onNavigate('sources')
                }
                className="px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] text-xs font-semibold hover:bg-[#F5F7F6]"
              >
                Examiner
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export function PlayersGovernancePanel({ players }: { players: AdminPlayerGovernanceItem[] }) {
  return (
    <section className="section-card flex flex-col gap-4">
      <div>
        <span className="section-kicker">EFFECTIFS & GARDE-FOUS D&apos;APPARTENANCE</span>
        <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
          <Users size={18} className="text-[#0EA652]" />
          <span>Supervision des joueurs</span>
        </h2>
        <p className="text-xs text-[#5C645E] mt-1">
          Tout joueur dont la saison ou le rattachement club (ex. page non-AFAD) n&apos;est pas prouvé reste bloqué en quarantaine.
        </p>
      </div>

      <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#F8FAF9] text-[#5C645E] uppercase tracking-wider border-b border-[rgba(20,23,21,0.09)]">
              <th className="py-2.5 px-3">Joueur</th>
              <th className="py-2.5 px-3">Club</th>
              <th className="py-2.5 px-3">Source</th>
              <th className="py-2.5 px-3">Appartenance</th>
              <th className="py-2.5 px-3">Saison 2026-2027</th>
              <th className="py-2.5 px-3">Statut</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white">
            {players.map((p) => (
              <tr key={p.id}>
                <td className="py-3 px-3">
                  <div className="font-semibold text-[#141715]">{p.fullName}</div>
                  <div className="text-[11px] text-[#5C645E]">{p.positionLabel}</div>
                </td>
                <td className="py-3 px-3 font-medium text-[#141715]">{p.clubName}</td>
                <td className="py-3 px-3">{p.source}</td>
                <td className="py-3 px-3">
                  {p.clubOwnershipVerified ? (
                    <span className="text-[#0EA652] font-semibold">Vérifiée</span>
                  ) : (
                    <span className="text-[#E53935] font-semibold">Rejetée</span>
                  )}
                </td>
                <td className="py-3 px-3">
                  {p.seasonVerified ? (
                    <span className="text-[#0EA652] font-semibold">Confirmée</span>
                  ) : (
                    <span className="text-[#F27D16] font-semibold">Non vérifiée</span>
                  )}
                </td>
                <td className="py-3 px-3">
                  <div className="font-bold uppercase text-[11px]">{p.validationStatus}</div>
                  {p.quarantineReason && <div className="text-[11px] text-[#5C645E] mt-0.5">{p.quarantineReason}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

interface SourcesAndAnomaliesPanelProps {
  sources: AdminSourceHealthItem[]
  anomalies: AnomalyProposalItem[]
  lastDryRunSummary: Record<string, unknown> | null
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}

export function SourcesAndAnomaliesPanel({
  sources,
  anomalies,
  lastDryRunSummary,
  busy,
  onAction,
}: SourcesAndAnomaliesPanelProps) {
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [probeLabel, setProbeLabel] = useState('')
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({})
  const [stagingReport, setStagingReport] = useState<Record<string, unknown> | null>(null)

  const filteredAnomalies = anomalies.filter((a) => (typeFilter === 'all' ? true : a.anomalyType === typeFilter))

  async function handleStagingCheck() {
    const ok = await onAction({ action: 'check_staging_readonly' })
    if (ok) {
      setStagingReport({ checkedAt: new Date().toISOString(), status: 'Contrôle lecture seule exécuté' })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Controlled collection & read-only diagnostics */}
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-kicker">COLLECTES CONTRÔLÉES · ISOLATION STRICTE</span>
            <h2 className="section-title text-lg mt-0.5">Sources & état des collectes</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleStagingCheck}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6] disabled:opacity-50"
            >
              <Database size={14} />
              <span>Tester STAGING (lecture seule)</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction({ action: 'run_dry_collection', season: '2026-2027' })}
              className="btn-green text-xs py-2 px-3.5 disabled:opacity-50"
            >
              <Play size={14} />
              <span>Relancer collecte --dry-run</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {sources.map((src) => (
            <div key={src.source} className="p-3.5 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm text-[#141715]">{src.label}</strong>
                <span
                  className={`text-[11px] font-bold uppercase ${
                    src.healthStatus === 'healthy'
                      ? 'text-[#0EA652]'
                      : src.healthStatus === 'blocked'
                        ? 'text-[#E53935]'
                        : 'text-[#F27D16]'
                  }`}
                >
                  {src.healthStatus}
                </span>
              </div>
              <div className="text-xs text-[#5C645E] mt-1 tabular-nums">
                HTTP : {src.lastHttpStatus ?? 'N/A'} · Robots : {src.robotsAllowed ? 'Autorisé' : 'Bloqué'}
              </div>
              <p className="text-xs text-[#141715] mt-1.5">{src.note}</p>
            </div>
          ))}
        </div>

        {(lastDryRunSummary || stagingReport) && (
          <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-white text-xs text-[#141715]">
            <div className="font-bold uppercase tracking-wider text-[11px] text-[#5C645E] mb-1">
              Dernier résultat serveur (sans aucune écriture STAGING / Production)
            </div>
            <pre className="overflow-x-auto text-[11px] leading-relaxed text-[#141715]">
              {JSON.stringify(lastDryRunSummary ?? stagingReport, null, 2)}
            </pre>
          </div>
        )}
      </section>

      {/* Automatic Anomaly Scanner & Proposals Queue */}
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-kicker">DÉTECTION AUTOMATIQUE · VALIDATION HUMAINE OBLIGATOIRE</span>
            <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
              <Activity size={18} className="text-[#F27D16]" />
              <span>Propositions d&apos;anomalies ({filteredAnomalies.length})</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={probeLabel}
              onChange={(e) => setProbeLabel(e.target.value)}
              placeholder="Tester libellé club (optionnel)"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction({ action: 'run_anomaly_scan', probeClubLabel: probeLabel.trim() || undefined })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0EA652] bg-white text-xs font-semibold text-[#003A1F] hover:bg-[#0EA652]/10 disabled:opacity-50"
            >
              <RefreshCw size={13} />
              <span>Lancer le scanner Python</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            aria-label="Filtrer par catégorie d'anomalie"
          >
            <option value="all">Toutes les catégories (9 types)</option>
            {Object.entries(ANOMALY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <span className="text-xs text-[#5C645E]">
            La détection automatique génère uniquement des propositions (jamais une validation éditoriale).
          </span>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
          {filteredAnomalies.map((anom) => {
            const reason = reviewReasons[anom.proposalId] ?? ''
            return (
              <div key={anom.proposalId} className="p-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tabular-nums">
                      <span className="text-[#F27D16]">{ANOMALY_LABELS[anom.anomalyType]}</span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#141715]">Confiance {Math.round(anom.confidence * 100)}%</span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#5C645E]">Source : {anom.source}</span>
                    </div>
                    <h3 className="text-sm font-bold text-[#141715] mt-0.5">{anom.title}</h3>
                    <p className="text-xs text-[#5C645E] mt-1">{anom.description}</p>
                  </div>
                  <span
                    className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded ${
                      anom.proposalStatus === 'pending_review'
                        ? 'bg-[#F27D16]/15 text-[#9A4A00]'
                        : anom.proposalStatus === 'accepted'
                          ? 'bg-[#0EA652]/12 text-[#003A1F]'
                          : 'bg-neutral-200 text-neutral-700'
                    }`}
                  >
                    {anom.proposalStatus}
                  </span>
                </div>

                {anom.evidence.length > 0 && (
                  <div className="text-[11px] text-[#5C645E] bg-[#F8FAF9] px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.06)] overflow-x-auto">
                    Preuves : <code>{JSON.stringify(anom.evidence)}</code>
                  </div>
                )}

                {anom.proposalStatus === 'pending_review' ? (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReviewReasons((prev) => ({ ...prev, [anom.proposalId]: e.target.value }))}
                      placeholder="Justification humaine (obligatoire pour statuer)…"
                      className="flex-1 px-2.5 py-1.5 text-xs rounded border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
                    />
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={busy || reason.trim().length < 4}
                        onClick={() =>
                          onAction({
                            action: 'review_anomaly',
                            proposalId: anom.proposalId,
                            decision: 'accept',
                            justification: reason.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0EA652] text-white text-xs font-semibold disabled:opacity-45"
                      >
                        <CheckCircle2 size={12} />
                        <span>Accepter</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy || reason.trim().length < 4}
                        onClick={() =>
                          onAction({
                            action: 'review_anomaly',
                            proposalId: anom.proposalId,
                            decision: 'reject',
                            justification: reason.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[rgba(229,57,53,0.35)] text-[#E53935] text-xs font-semibold disabled:opacity-45"
                      >
                        <XCircle size={12} />
                        <span>Rejeter</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-[#5C645E] tabular-nums">
                    Statué par {anom.reviewedBy} le {anom.reviewedAt} — « {anom.reviewReason} »
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

export function AuditHistoryPanel({ auditLogs }: { auditLogs: AdminAuditEntry[] }) {
  return (
    <div className="flex flex-col gap-5">
      <section className="section-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="section-kicker">PERSISTANCE SUPABASE PROPOSÉE · NON APPLIQUÉE</span>
            <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
              <FileCode2 size={18} className="text-[#0EA652]" />
              <span>Planification SQL & garde-fous RLS</span>
            </h2>
            <p className="text-xs text-[#5C645E] mt-1">
              Les scripts SQL d&apos;administration dynamique sont préparés localement sous{' '}
              <code>supabase/proposals/</code> sans aucune modification STAGING ou Production pendant la Phase 3.17.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#003A1F]">
            <ShieldCheck size={14} /> sync-ligue1 V6 intact
          </span>
        </div>
        <ul className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#141715]">
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Migration proposée :</strong>{' '}
            <code>20261217000000_admin_governance_autonome_proposed.sql</code>
          </li>
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Pré-audit read-only :</strong>{' '}
            <code>20261217000000_admin_governance_pre_audit.sql</code>
          </li>
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Interface collecteur sécurisée :</strong> <code>GET /api/internal/approved-aliases</code> + RPC{' '}
            <code>get_approved_club_aliases()</code>
          </li>
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Clé service_role :</strong> strictement côté serveur (jamais exposée dans le navigateur)
          </li>
        </ul>
      </section>

      <section className="section-card">
        <div className="mb-3">
          <span className="section-kicker">TRAÇABILITÉ IMMUABLE</span>
          <h2 className="section-title text-lg mt-0.5 tabular-nums">
            Historique et audit des décisions ({auditLogs.length})
          </h2>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
          {auditLogs.map((entry) => (
            <div key={entry.id} className="p-3 text-xs flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <div className="font-bold text-[#141715]">
                  {entry.action} · <code className="font-normal">{entry.targetType}:{entry.targetId}</code>
                </div>
                <span className="text-[11px] text-[#5C645E]">{entry.createdAt}</span>
              </div>
              <div className="text-[11px] text-[#5C645E]">
                Acteur : <strong className="text-[#141715]">{entry.actorEmail ?? entry.actorId}</strong> ({entry.actorRole})
              </div>
              <div className="text-xs text-[#141715]">{entry.justification}</div>
              {(entry.beforeState || entry.afterState) && (
                <div className="text-[11px] text-[#5C645E] bg-[#F8FAF9] px-2 py-1 rounded overflow-x-auto">
                  {entry.beforeState && <span>Avant : {JSON.stringify(entry.beforeState)} · </span>}
                  {entry.afterState && <span>Après : {JSON.stringify(entry.afterState)}</span>}
                </div>
              )}
            </div>
          ))}
          {auditLogs.length === 0 && (
            <div className="p-4 text-xs text-[#5C645E] flex items-center gap-2">
              <AlertCircle size={14} /> Aucune entrée d&apos;audit enregistrée pour le moment.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
