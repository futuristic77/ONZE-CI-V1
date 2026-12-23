import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Database,
  FileCode2,
  Lock,
  MinusCircle,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type {
  AdminAuditEntry,
  AdminGovernanceState,
  AdminPlayerGovernanceItem,
  AdminSourceHealthItem,
  AnomalyCategory,
  AnomalyProposalItem,
  CadencePolicySummary,
  FreshnessSummaryItem,
  IngestRunSummaryItem,
  SourceFailureAlertItem,
} from '@/lib/admin-types'

function formatDurationFr(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return 'Désactivé'
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`
  return `${Math.round(seconds / 3600)} h`
}

function formatFreshnessLabel(status: AdminSourceHealthItem['freshnessStatus']): {
  label: string
  color: string
} {
  switch (status) {
    case 'fresh':
      return { label: 'Fraîche', color: 'text-[#0EA652]' }
    case 'aging':
      return { label: 'Vieillissante', color: 'text-[#F27D16]' }
    case 'stale':
      return { label: 'Périmée', color: 'text-[#E53935]' }
    default:
      return { label: 'Inconnue', color: 'text-[#5C645E]' }
  }
}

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

function getAnomalySeverity(anom: AnomalyProposalItem): {
  level: 'Critique' | 'Élevée' | 'Modérée'
  color: string
} {
  if (
    anom.anomalyType === 'divergent_score' ||
    anom.anomalyType === 'unknown_club' ||
    anom.anomalyType === 'source_inaccessible'
  ) {
    return { level: 'Critique', color: 'text-[#E53935]' }
  }
  if (
    anom.anomalyType === 'inconsistent_standing' ||
    anom.anomalyType === 'unreliable_match_status' ||
    (anom.anomalyType === 'probable_alias' && anom.confidence >= 0.9)
  ) {
    return { level: 'Élevée', color: 'text-[#F27D16]' }
  }
  return { level: 'Modérée', color: 'text-[#145BDB]' }
}

function formatFrenchDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

function formatProposalStatus(status: AnomalyProposalItem['proposalStatus']): {
  label: string
  color: string
} {
  switch (status) {
    case 'pending_review':
      return { label: '· À examiner', color: 'text-[#F27D16]' }
    case 'accepted':
      return { label: '· Acceptée', color: 'text-[#0EA652]' }
    case 'rejected':
      return { label: '· Rejetée', color: 'text-[#E53935]' }
    case 'dismissed':
      return { label: '· Écartée', color: 'text-[#5C645E]' }
  }
}

interface OverviewPanelProps {
  state: AdminGovernanceState
  onNavigate: (tab: 'clubs' | 'players' | 'matches' | 'arbitration' | 'sources' | 'audit') => void
  onOpenMatchArbitration: (matchId: string) => void
}

export function OverviewPanel({ state, onNavigate, onOpenMatchArbitration }: OverviewPanelProps) {
  const j2 =
    state.matches.find((m) => m.dedupeKey === 'match:2026-2027:j2:asec-mimosas-vs-stella-club') ??
    state.matches.find((m) => m.dedupeKey.includes(':j2:asec-mimosas'))
  const j5 =
    state.matches.find((m) => m.dedupeKey === 'match:2026-2027:j5:sol-fc-vs-es-agboville') ??
    state.matches.find((m) => m.dedupeKey.includes(':j5:sol-fc'))
  const urgentAnomalies = state.anomalies.filter((a) => a.proposalStatus === 'pending_review')
  const pendingAliases = state.aliases.filter((a) => a.validationStatus === 'proposed')

  return (
    <div className="flex flex-col gap-5">
      {/* Operational KPIs — flat structured metrics */}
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

      {state.lifecycle && (
        <section className="section-card flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="section-kicker">CYCLE DE VIE &amp; PRÉVALIDATION PUBLICATION · SIMULATION</span>
              <h2 className="section-title text-base mt-0.5">
                Entonnoir de gouvernance &amp; données bloquées
              </h2>
            </div>
            <span className="text-xs font-semibold text-[#5C645E] inline-flex items-center gap-1">
              <ShieldCheck size={14} className="text-[#0EA652]" /> Simulation sans écriture Production
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs tabular-nums">
            <div className="p-2.5 rounded-lg border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold text-[#5C645E]">Collectées</div>
              <div className="text-base font-extrabold text-[#141715] mt-0.5">{state.lifecycle.collected}</div>
            </div>
            <div className="p-2.5 rounded-lg border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold text-[#5C645E]">Normalisées</div>
              <div className="text-base font-extrabold text-[#141715] mt-0.5">{state.lifecycle.normalized}</div>
            </div>
            <div className="p-2.5 rounded-lg border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold text-[#5C645E]">Saison vérifiée</div>
              <div className="text-base font-extrabold text-[#0EA652] mt-0.5">{state.lifecycle.verifiedSeason}</div>
            </div>
            <div className="p-2.5 rounded-lg border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold text-[#5C645E]">En attente</div>
              <div className="text-base font-extrabold text-[#F27D16] mt-0.5">{state.lifecycle.pending}</div>
            </div>
            <div className="p-2.5 rounded-lg border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold text-[#5C645E]">Divergentes</div>
              <div className="text-base font-extrabold text-[#E53935] mt-0.5">{state.lifecycle.divergent}</div>
            </div>
            <div className="p-2.5 rounded-lg border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold text-[#5C645E]">Rejetées</div>
              <div className="text-base font-extrabold text-[#E53935] mt-0.5">{state.lifecycle.rejected}</div>
            </div>
            <div className="p-2.5 rounded-lg border border-[#0EA652]/30 bg-[#0EA652]/6">
              <div className="text-[11px] font-bold text-[#003A1F]">Éligibles publication</div>
              <div className="text-base font-extrabold text-[#0EA652] mt-0.5">{state.lifecycle.publishEligible}</div>
            </div>
            <div className="p-2.5 rounded-lg border border-[#F27D16]/30 bg-[#F27D16]/8">
              <div className="text-[11px] font-bold text-[#9A4A00]">Bloquées</div>
              <div className="text-base font-extrabold text-[#9A4A00] mt-0.5">{state.lifecycle.blocked}</div>
            </div>
          </div>

          <div className="border-t border-[rgba(20,23,21,0.08)] pt-3">
            <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E] mb-2">
              Motifs de blocage ({state.lifecycle.blockingReasons.length})
            </div>
            {state.lifecycle.blockingReasons.length > 0 ? (
              <div className="divide-y divide-[rgba(20,23,21,0.07)] border border-[rgba(20,23,21,0.08)] rounded-lg bg-white">
                {state.lifecycle.blockingReasons.map((reason) => {
                  const targetTab =
                    reason.code === 'PENDING_CLUB_ALIAS'
                      ? 'clubs'
                      : reason.code.startsWith('PLAYER_') || reason.entityTypes.includes('player') && reason.entityTypes.length === 1
                        ? 'players'
                        : reason.entityTypes.includes('match')
                          ? 'arbitration'
                          : 'sources'
                  return (
                    <div
                      key={reason.code}
                      className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div>
                          <span className="font-semibold text-[#141715]">{reason.label}</span>{' '}
                          <span className="text-[11px] text-[#5C645E]">
                            ({reason.entityTypes.join(', ')})
                          </span>
                        </div>
                        {reason.unlockCondition && (
                          <div className="text-[11px] text-[#5C645E] mt-0.5">
                            Condition de déblocage : <span className="text-[#141715]">{reason.unlockCondition}</span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <strong className="text-[#E53935]">{reason.count} bloqué(s)</strong>
                        <button
                          type="button"
                          onClick={() => onNavigate(targetTab)}
                          className="min-h-[30px] px-2.5 py-1 rounded border border-[rgba(20,23,21,0.14)] text-[11px] font-semibold hover:bg-[#F5F7F6]"
                        >
                          Examiner
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="text-xs text-[#0EA652] font-semibold">
                Aucun blocage détecté sur les données évaluées.
              </div>
            )}
          </div>

          {/* Centre de publication (simulation uniquement) */}
          <div className="border-t border-[rgba(20,23,21,0.08)] pt-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="section-kicker">CENTRE DE PUBLICATION · SIMULATION STAGING</span>
                <h3 className="text-sm font-bold text-[#141715] mt-0.5">
                  État d&apos;éligibilité publication (aucun transfert automatique vers Production)
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-[#003A1F] inline-flex items-center gap-1">
                <Lock size={12} /> Barrière Production active
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
              <div className="p-3 rounded-lg border border-[#0EA652]/30 bg-[#0EA652]/6">
                <div className="font-bold text-[#003A1F]">Validées &amp; éligibles</div>
                <div className="text-lg font-extrabold text-[#0EA652] mt-0.5">
                  {state.lifecycle.publishEligible}
                </div>
                <div className="text-[11px] text-[#5C645E]">
                  Saison confirmée + zéro divergence ouverte + validation humaine
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[#F27D16]/30 bg-[#F27D16]/8">
                <div className="font-bold text-[#9A4A00]">En attente / Divergentes</div>
                <div className="text-lg font-extrabold text-[#F27D16] mt-0.5">
                  {state.lifecycle.pending + state.lifecycle.divergent}
                </div>
                <div className="text-[11px] text-[#5C645E]">
                  Requiert arbitrage éditorial, preuve saison ou validation d&apos;alias
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[#E53935]/30 bg-[#E53935]/6">
                <div className="font-bold text-[#9B1C1C]">Rejetées / Quarantaine</div>
                <div className="text-lg font-extrabold text-[#E53935] mt-0.5">
                  {state.lifecycle.rejected}
                </div>
                <div className="text-[11px] text-[#5C645E]">
                  Exclues hors périmètre ou bloquées par garde-fou club / saison
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Phase 3.17 Protected Invariants */}
      <section className="section-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <span className="section-kicker">INVARIANTS PHASE 3.17 · LECTURE PROTÉGÉE</span>
            <h2 className="section-title text-base mt-0.5">Décisions éditoriales de référence</h2>
          </div>
          <span className="text-xs font-semibold text-[#003A1F] inline-flex items-center gap-1">
            <Lock size={13} /> Aucune écriture Production · J2 &amp; J5 verrouillés
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {j2 && (
            <div className="p-3.5 rounded-lg border border-[#0EA652]/30 bg-[#0EA652]/6 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#003A1F]">J2 · ASEC Mimosas – Stella Club</div>
                <div className="text-sm font-bold text-[#141715] mt-0.5 tabular-nums">
                  {j2.homeScore}–{j2.awayScore} · Terminé · Validé
                </div>
                <div className="text-[11px] text-[#5C645E] mt-0.5">Décision Phase 3.16B verrouillée</div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatchArbitration(j2.id)}
                className="min-h-[38px] px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6]"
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
                  {j5.homeScore}–{j5.awayScore} · En attente (10NAMIC 1–1 vs AFAD 1–2)
                </div>
                <div className="text-[11px] text-[#5C645E] mt-0.5">Maintenu en attente (aucune validation auto)</div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatchArbitration(j5.id)}
                className="min-h-[38px] px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6]"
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
                className="btn-green min-h-[38px] text-xs py-1.5 px-3"
              >
                Traiter dans Clubs
              </button>
            </div>
          ))}
          {urgentAnomalies.slice(0, 4).map((anom) => {
            const sev = getAnomalySeverity(anom)
            return (
              <div key={anom.proposalId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase text-[#5C645E] tabular-nums">
                    <span className={sev.color}>{sev.level}</span> · {ANOMALY_LABELS[anom.anomalyType]} · Confiance{' '}
                    {Math.round(anom.confidence * 100)}%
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
                  className="min-h-[38px] px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] text-xs font-semibold hover:bg-[#F5F7F6]"
                >
                  Examiner
                </button>
              </div>
            )
          })}
          {pendingAliases.length === 0 && urgentAnomalies.length === 0 && (
            <div className="py-4 text-xs text-[#5C645E]">
              Aucune proposition d&apos;alias ou anomalie en attente immédiate. Utilisez le scanner Python dans Sources et collectes pour détecter de nouvelles anomalies.
            </div>
          )}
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
          <span>Supervision des joueurs ({players.length})</span>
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
              <th className="py-2.5 px-3">Prévalidation publication</th>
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
                    <span className="text-[#F27D16] font-semibold">
                      {p.seasonStatus === 'conflicting'
                        ? 'Contradictoire'
                        : p.seasonStatus === 'inferred'
                          ? 'Inférée'
                          : 'Non vérifiée'}
                    </span>
                  )}
                </td>
                <td className="py-3 px-3">
                  <div className="font-bold text-[11px] text-[#141715]">
                    {p.validationStatus === 'validated'
                      ? 'Validé'
                      : p.validationStatus === 'rejected'
                        ? 'Quarantaine / rejeté'
                        : 'En attente'}
                  </div>
                  {p.quarantineReason && <div className="text-[11px] text-[#5C645E] mt-0.5">{p.quarantineReason}</div>}
                </td>
                <td className="py-3 px-3">
                  {p.publishEligible ? (
                    <span className="text-[#0EA652] font-bold">Éligible (simulation)</span>
                  ) : (
                    <div>
                      <div className="font-bold text-[#E53935]">Bloqué</div>
                      {p.blockingReasons && p.blockingReasons.length > 0 && (
                        <div className="text-[11px] text-[#5C645E] mt-0.5">
                          {p.blockingReasons.join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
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
  recentRuns?: IngestRunSummaryItem[]
  anomalies: AnomalyProposalItem[]
  summary?: AdminGovernanceState['summary']
  cadencePolicies?: CadencePolicySummary[]
  freshnessSummary?: FreshnessSummaryItem
  sourceAlerts?: SourceFailureAlertItem[]
  lastDryRunSummary: Record<string, unknown> | null
  lastStagingReport?: Record<string, unknown> | null
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}

function formatRunStatusLabel(status: string): { label: string; color: string } {
  switch (status) {
    case 'completed':
      return { label: 'Terminé', color: 'text-[#0EA652]' }
    case 'completed_with_warnings':
      return { label: 'Avec avertissements', color: 'text-[#F27D16]' }
    case 'failed':
      return { label: 'Échec', color: 'text-[#E53935]' }
    case 'running':
      return { label: 'En cours', color: 'text-[#145BDB]' }
    default:
      return { label: status, color: 'text-[#5C645E]' }
  }
}

export function SourcesAndAnomaliesPanel({
  sources,
  recentRuns = [],
  anomalies,
  summary,
  cadencePolicies = [],
  freshnessSummary,
  sourceAlerts = [],
  lastDryRunSummary,
  lastStagingReport = null,
  busy,
  onAction,
}: SourcesAndAnomaliesPanelProps) {
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_review' | 'processed'>('all')
  const [probeLabel, setProbeLabel] = useState('')
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({})
  const [pendingDecision, setPendingDecision] = useState<{
    proposalId: string
    decision: 'accept' | 'reject' | 'dismiss'
    title: string
  } | null>(null)

  const filteredAnomalies = anomalies.filter((a) => {
    if (typeFilter !== 'all' && a.anomalyType !== typeFilter) return false
    if (statusFilter === 'pending_review' && a.proposalStatus !== 'pending_review') return false
    if (statusFilter === 'processed' && a.proposalStatus === 'pending_review') return false
    return true
  })

  async function handleStagingCheck() {
    await onAction({ action: 'check_staging_readonly' })
  }

  async function confirmAnomalyDecision() {
    if (!pendingDecision) return
    const reason = (reviewReasons[pendingDecision.proposalId] ?? '').trim()
    if (reason.length < 4) return
    const ok = await onAction({
      action: 'review_anomaly',
      proposalId: pendingDecision.proposalId,
      decision: pendingDecision.decision,
      justification: reason,
    })
    if (ok) {
      setPendingDecision(null)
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
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6] disabled:opacity-50"
            >
              <Database size={14} />
              <span>Tester STAGING (lecture seule)</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction({ action: 'run_dry_collection', season: '2026-2027' })}
              className="btn-green min-h-[40px] text-xs py-2 px-3.5 disabled:opacity-50"
            >
              <Play size={14} />
              <span>Relancer collecte gratuite --dry-run</span>
            </button>
          </div>
        </div>

        {sourceAlerts.length > 0 && (
          <div className="p-3 rounded-lg border border-[#E53935]/35 bg-[#E53935]/6 flex flex-col gap-1.5 text-xs">
            <div className="font-bold text-[#9B1C1C] flex items-center gap-1.5">
              <AlertTriangle size={14} />
              <span>Alertes d&apos;échec prolongé ({sourceAlerts.length})</span>
            </div>
            {sourceAlerts.map((al) => (
              <div key={`${al.source}-${al.scope}`} className="text-[#141715]">
                <strong>{al.source}</strong> ({al.scope}) : {al.messageFr}{' '}
                {al.lastSuccessAt && (
                  <span className="text-[#5C645E]">
                    · Dernier succès conservé : {formatFrenchDate(al.lastSuccessAt)}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {summary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">
                Collectés / Normalisés
              </div>
              <div className="text-lg font-extrabold font-display text-[#141715] mt-0.5 tabular-nums">
                {summary.collectedRecordsCount ?? 0} / {summary.normalizedRecordsCount ?? 0}
              </div>
              <div className="text-[11px] text-[#5C645E]">Actifs staging vs non rejetés</div>
            </div>
            <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">
                Saison non confirmée
              </div>
              <div
                className={`text-lg font-extrabold font-display mt-0.5 tabular-nums ${
                  (summary.unverifiedSeasonCount ?? 0) > 0 ? 'text-[#F27D16]' : 'text-[#0EA652]'
                }`}
              >
                {summary.unverifiedSeasonCount ?? 0}
              </div>
              <div className="text-[11px] text-[#5C645E]">Bloqués hors promotion</div>
            </div>
            <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">
                Divergences multi-sources
              </div>
              <div
                className={`text-lg font-extrabold font-display mt-0.5 tabular-nums ${
                  (summary.openDiscrepanciesCount ?? 0) > 0 ? 'text-[#E53935]' : 'text-[#141715]'
                }`}
              >
                {summary.openDiscrepanciesCount ?? 0}
              </div>
              <div className="text-[11px] text-[#5C645E]">Anomalies : {summary.openAnomaliesCount}</div>
            </div>
            <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">
                Attente arbitrage humain
              </div>
              <div className="text-lg font-extrabold font-display text-[#141715] mt-0.5 tabular-nums">
                {summary.pendingArbitrationCount ??
                  summary.proposedAliasesCount + summary.openAnomaliesCount + summary.pendingOrDivergentMatchesCount}
              </div>
              <div className="text-[11px] text-[#5C645E]">Matchs + alias + anomalies</div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {sources.map((src) => {
            const fresh = formatFreshnessLabel(src.freshnessStatus)
            return (
              <div key={src.source} className="p-3.5 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9] flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm text-[#141715]">{src.label}</strong>
                  <span
                    className={`text-[11px] font-bold shrink-0 ${
                      src.healthStatus === 'healthy'
                        ? 'text-[#0EA652]'
                        : src.healthStatus === 'blocked'
                          ? 'text-[#E53935]'
                          : 'text-[#F27D16]'
                    }`}
                  >
                    {src.healthStatus === 'healthy'
                      ? '· Opérationnel'
                      : src.healthStatus === 'blocked'
                        ? '· Bloqué'
                        : '· Alerte'}
                  </span>
                </div>
                <div className="text-xs text-[#5C645E] tabular-nums">
                  HTTP : {src.lastHttpStatus ?? 'N/A'} · Robots : {src.robotsAllowed ? 'Autorisé' : 'Bloqué'} · Fraîcheur :{' '}
                  <strong className={fresh.color}>{fresh.label}</strong>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[#5C645E] bg-white px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.06)] tabular-nums">
                  <span>
                    Observations : <strong className="text-[#141715]">{src.observationsCount ?? 0}</strong>
                  </span>
                  <span>
                    Normalisés :{' '}
                    <strong className="text-[#141715]">{src.normalizedCount ?? src.observationsCount ?? 0}</strong>
                  </span>
                  <span>
                    Saison non conf. :{' '}
                    <strong className={(src.unverifiedSeasonCount ?? 0) > 0 ? 'text-[#F27D16]' : 'text-[#141715]'}>
                      {src.unverifiedSeasonCount ?? 0}
                    </strong>
                  </span>
                  <span>
                    Écarts ouverts :{' '}
                    <strong className={(src.discrepanciesCount ?? 0) > 0 ? 'text-[#F27D16]' : 'text-[#141715]'}>
                      {src.discrepanciesCount ?? 0}
                    </strong>
                  </span>
                  <span>
                    Reprises (retries) : <strong className="text-[#141715]">{src.retryCount ?? 0}</strong>
                  </span>
                  <span>
                    Erreurs récentes :{' '}
                    <strong className={(src.errorsCount ?? 0) > 0 ? 'text-[#E53935]' : 'text-[#141715]'}>
                      {src.errorsCount ?? 0}
                    </strong>
                  </span>
                  <span>
                    Échecs consécutifs :{' '}
                    <strong className={(src.consecutiveFailures ?? 0) >= 3 ? 'text-[#E53935]' : 'text-[#141715]'}>
                      {src.consecutiveFailures ?? 0}
                    </strong>
                  </span>
                  <span>
                    Poids autorité :{' '}
                    <strong className="text-[#141715]">
                      {src.authorityWeight !== undefined ? src.authorityWeight.toFixed(2) : '—'}
                    </strong>
                  </span>
                  <span>
                    Durée :{' '}
                    <strong className="text-[#141715]">
                      {src.lastDurationMs !== null && src.lastDurationMs !== undefined
                        ? `${Math.round(src.lastDurationMs)} ms`
                        : '—'}
                    </strong>
                  </span>
                </div>
                <div className="text-[11px] text-[#5C645E] tabular-nums">
                  Dernière trace : <strong className="text-[#141715]">{formatFrenchDate(src.lastCollectedAt)}</strong>
                  {src.lastSuccessAt && (
                    <span> · Dernier succès : {formatFrenchDate(src.lastSuccessAt)}</span>
                  )}
                </div>
                <p className="text-xs text-[#141715] break-words">{src.note}</p>
              </div>
            )
          })}
        </div>

        {cadencePolicies.length > 0 && (
          <div className="border-t border-[rgba(20,23,21,0.08)] pt-4 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="section-kicker">CADENCE ADAPTATIVE &amp; FRAÎCHEUR · BUDGET 0 FCFA</span>
                <h3 className="text-sm font-bold text-[#141715] mt-0.5">
                  Politiques de rafraîchissement des collecteurs
                </h3>
              </div>
              {freshnessSummary && (
                <span className="text-[11px] font-semibold text-[#5C645E] tabular-nums">
                  Fenêtre jour de match : {freshnessSummary.matchdayWindowActive ? 'Active' : 'Normale'} · Fraîches :{' '}
                  {freshnessSummary.sourcesByFreshness.fresh ?? 0}/{freshnessSummary.sourcesTotal}
                </span>
              )}
            </div>
            <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAF9] text-[#5C645E] uppercase tracking-wider border-b border-[rgba(20,23,21,0.09)]">
                    <th className="py-2 px-3">Périmètre</th>
                    <th className="py-2 px-3">État</th>
                    <th className="py-2 px-3">Cadence normale</th>
                    <th className="py-2 px-3">Jour de match</th>
                    <th className="py-2 px-3">Seuil périmé</th>
                    <th className="py-2 px-3">Règle appliquée</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white tabular-nums">
                  {cadencePolicies.map((pol) => (
                    <tr key={pol.scope}>
                      <td className="py-2 px-3 font-semibold text-[#141715]">{pol.labelFr}</td>
                      <td className="py-2 px-3 font-bold">
                        {pol.enabled ? (
                          <span className="text-[#0EA652]">Actif</span>
                        ) : (
                          <span className="text-[#9A4A00]">Désactivé (sans flux direct)</span>
                        )}
                      </td>
                      <td className="py-2 px-3">{formatDurationFr(pol.normalIntervalSeconds)}</td>
                      <td className="py-2 px-3">{formatDurationFr(pol.matchdayIntervalSeconds)}</td>
                      <td className="py-2 px-3">{formatDurationFr(pol.staleAfterSeconds)}</td>
                      <td className="py-2 px-3 text-[#5C645E]">{pol.noteFr}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {(lastStagingReport || lastDryRunSummary) && (
          <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-white text-xs text-[#141715]">
            <div className="font-bold uppercase tracking-wider text-[11px] text-[#5C645E] mb-1">
              Dernier résultat serveur (sans aucune écriture STAGING / Production)
            </div>
            <pre className="overflow-x-auto text-[11px] leading-relaxed text-[#141715]">
              {JSON.stringify(lastStagingReport ?? lastDryRunSummary, null, 2)}
            </pre>
          </div>
        )}
      </section>

      {/* Ingestion Runs History */}
      <section className="section-card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="section-kicker">TRAÇABILITÉ D&apos;INGESTION · INGEST_RUNS</span>
            <h2 className="section-title text-lg mt-0.5">Journal des exécutions récentes ({recentRuns.length})</h2>
          </div>
          <span className="text-[11px] font-semibold text-[#5C645E]">
            Relevés réels enregistrés dans STAGING (aucune donnée simulée)
          </span>
        </div>

        {recentRuns.length > 0 ? (
          <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAF9] text-[#5C645E] uppercase tracking-wider border-b border-[rgba(20,23,21,0.09)]">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Sources</th>
                  <th className="py-2.5 px-3">Statut</th>
                  <th className="py-2.5 px-3">Captures</th>
                  <th className="py-2.5 px-3">Staging</th>
                  <th className="py-2.5 px-3">Écarts</th>
                  <th className="py-2.5 px-3">Anomalies</th>
                  <th className="py-2.5 px-3">Erreurs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white tabular-nums">
                {recentRuns.map((run) => {
                  const st = formatRunStatusLabel(run.status)
                  return (
                    <tr key={run.id}>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[#141715]">
                        {formatFrenchDate(run.finishedAt ?? run.startedAt)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#141715] break-all">{run.source}</td>
                      <td className={`py-2.5 px-3 font-bold whitespace-nowrap ${st.color}`}>{st.label}</td>
                      <td className="py-2.5 px-3">{run.rawSnapshotsCount}</td>
                      <td className="py-2.5 px-3">{run.stagedRecordsCount}</td>
                      <td className="py-2.5 px-3">{run.discrepanciesCount}</td>
                      <td className="py-2.5 px-3">{run.anomaliesCount ?? '—'}</td>
                      <td className={`py-2.5 px-3 font-semibold ${run.errorsCount > 0 ? 'text-[#E53935]' : 'text-[#141715]'}`}>
                        {run.errorsCount}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9] text-xs text-[#5C645E]">
            Aucune exécution <code>ingest_runs</code> disponible dans cet environnement.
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
              className="min-h-[38px] px-2.5 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction({ action: 'run_anomaly_scan', probeClubLabel: probeLabel.trim() || undefined })}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0EA652] bg-white text-xs font-semibold text-[#003A1F] hover:bg-[#0EA652]/10 disabled:opacity-50"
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
            className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            aria-label="Filtrer par catégorie d'anomalie"
          >
            <option value="all">Toutes les catégories (9 types)</option>
            {Object.entries(ANOMALY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pending_review' | 'processed')}
            className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            aria-label="Filtrer par statut de traitement"
          >
            <option value="all">Tous les statuts</option>
            <option value="pending_review">À examiner</option>
            <option value="processed">Traitées (acceptées / rejetées / écartées)</option>
          </select>

          <span className="text-xs text-[#5C645E]">
            La détection automatique génère uniquement des propositions (jamais une validation éditoriale).
          </span>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
          {filteredAnomalies.map((anom) => {
            const reason = reviewReasons[anom.proposalId] ?? ''
            const sev = getAnomalySeverity(anom)
            const statusFmt = formatProposalStatus(anom.proposalStatus)
            const confirmingThis = pendingDecision?.proposalId === anom.proposalId
            return (
              <div key={anom.proposalId} className="p-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tabular-nums">
                      <span className={`inline-flex items-center gap-1 ${sev.color}`}>
                        <AlertTriangle size={12} /> Gravité {sev.level}
                      </span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#141715]">{ANOMALY_LABELS[anom.anomalyType]}</span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#141715]">Confiance {Math.round(anom.confidence * 100)}%</span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#5C645E]">Source : {anom.source}</span>
                    </div>
                    <h3 className="text-sm font-bold text-[#141715] mt-0.5 break-words">{anom.title}</h3>
                    <p className="text-xs text-[#5C645E] mt-1 break-words">{anom.description}</p>
                  </div>
                  <span className={`text-[11px] font-bold shrink-0 ${statusFmt.color}`}>{statusFmt.label}</span>
                </div>

                {anom.evidence.length > 0 && (
                  <div className="text-[11px] text-[#5C645E] bg-[#F8FAF9] px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.06)] overflow-x-auto">
                    Preuves : <code>{JSON.stringify(anom.evidence)}</code>
                  </div>
                )}

                {anom.proposalStatus === 'pending_review' ? (
                  <div className="flex flex-col gap-2 pt-1">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReviewReasons((prev) => ({ ...prev, [anom.proposalId]: e.target.value }))}
                        placeholder="Justification humaine obligatoire (≥ 4 caractères)…"
                        className="flex-1 min-h-[38px] px-2.5 py-1.5 text-xs rounded border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
                      />
                      <div className="flex flex-wrap gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busy || reason.trim().length < 4}
                          onClick={() =>
                            setPendingDecision({
                              proposalId: anom.proposalId,
                              decision: 'accept',
                              title: anom.title,
                            })
                          }
                          className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0EA652] text-white text-xs font-semibold disabled:opacity-45"
                        >
                          <CheckCircle2 size={12} />
                          <span>Accepter</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy || reason.trim().length < 4}
                          onClick={() =>
                            setPendingDecision({
                              proposalId: anom.proposalId,
                              decision: 'reject',
                              title: anom.title,
                            })
                          }
                          className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[rgba(229,57,53,0.35)] text-[#E53935] bg-white text-xs font-semibold disabled:opacity-45"
                        >
                          <XCircle size={12} />
                          <span>Rejeter</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy || reason.trim().length < 4}
                          onClick={() =>
                            setPendingDecision({
                              proposalId: anom.proposalId,
                              decision: 'dismiss',
                              title: anom.title,
                            })
                          }
                          className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[rgba(20,23,21,0.18)] text-[#5C645E] bg-white text-xs font-semibold disabled:opacity-45"
                        >
                          <MinusCircle size={12} />
                          <span>Écarter</span>
                        </button>
                      </div>
                    </div>

                    {confirmingThis && pendingDecision && (
                      <div className="p-2.5 rounded-lg border border-[#F27D16]/35 bg-[#F27D16]/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <span className="text-[#141715]">
                          Confirmer la décision{' '}
                          <strong>
                            {pendingDecision.decision === 'accept'
                              ? 'Accepter'
                              : pendingDecision.decision === 'reject'
                                ? 'Rejeter'
                                : 'Écarter'}
                          </strong>{' '}
                          sur « {pendingDecision.title} » ?
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={confirmAnomalyDecision}
                            className="btn-green min-h-[36px] text-xs py-1 px-3"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setPendingDecision(null)}
                            className="min-h-[36px] px-2.5 py-1 rounded border border-[rgba(20,23,21,0.16)] bg-white text-xs font-semibold"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#5C645E] tabular-nums">
                    Statué par {anom.reviewedBy} le {formatFrenchDate(anom.reviewedAt)} — « {anom.reviewReason} »
                  </div>
                )}
              </div>
            )
          })}

          {filteredAnomalies.length === 0 && (
            <div className="p-6 text-center text-xs text-[#5C645E]">
              Aucune proposition d&apos;anomalie ne correspond aux filtres sélectionnés. Lancez le scanner Python pour inspecter de nouvelles anomalies.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

export function AuditHistoryPanel({
  auditLogs,
  environmentMode = 'local_sandbox_non_destructive',
}: {
  auditLogs: AdminAuditEntry[]
  environmentMode?: AdminGovernanceState['environmentMode']
}) {
  const isStaging = environmentMode === 'staging_supabase'
  const [search, setSearch] = useState('')
  const [targetFilter, setTargetFilter] = useState<'all' | 'club' | 'match' | 'anomaly' | 'system'>('all')

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase()
    return auditLogs.filter((entry) => {
      if (targetFilter === 'club' && entry.targetType !== 'club' && entry.targetType !== 'club_alias') {
        return false
      }
      if (targetFilter === 'match' && entry.targetType !== 'match') return false
      if (
        targetFilter === 'anomaly' &&
        entry.targetType !== 'anomaly_proposal' &&
        entry.targetType !== 'anomaly_scanner'
      ) {
        return false
      }
      if (targetFilter === 'system' && entry.targetType !== 'pipeline' && entry.actorRole !== 'system') {
        return false
      }
      if (!q) return true
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.targetType.toLowerCase().includes(q) ||
        entry.targetId.toLowerCase().includes(q) ||
        (entry.actorEmail ?? entry.actorId).toLowerCase().includes(q) ||
        entry.justification.toLowerCase().includes(q)
      )
    })
  }, [auditLogs, search, targetFilter])

  return (
    <div className="flex flex-col gap-5">
      <section className="section-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="section-kicker">
              {isStaging
                ? 'PERSISTANCE SUPABASE STAGING ACTIVE · rolpapzbszmfdhrfqkfy'
                : 'SANDBOX LOCAL · MIGRATIONS STAGING VERSIONNÉES'}
            </span>
            <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
              <FileCode2 size={18} className="text-[#0EA652]" />
              <span>
                {isStaging
                  ? 'Gouvernance SQL STAGING & garde-fous RLS actifs'
                  : 'Planification SQL & garde-fous RLS'}
              </span>
            </h2>
            <p className="text-xs text-[#5C645E] mt-1">
              {isStaging
                ? 'Le back-office écrit exclusivement dans les tables admin_* et RPC atomiques du projet Supabase STAGING (aucune écriture Production).'
                : 'Les migrations versionnées sous supabase/migrations/ sont prêtes ; le serveur fonctionne actuellement en mode sandbox local isolé.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#003A1F]">
            <ShieldCheck size={14} /> Journal immuable (append-only)
          </span>
        </div>
        <ul className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#141715]">
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Migrations STAGING :</strong>{' '}
            <code>20261217000000..03</code> + <code>20261220000000..01</code>
          </li>
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Contrôles RLS & RPC :</strong>{' '}
            <code>admin_rpc_*</code> (<code>SECURITY INVOKER</code>, exécution serveur uniquement)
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

      <section className="section-card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="section-kicker">TRAÇABILITÉ IMMUABLE · LECTURE SEULE</span>
            <h2 className="section-title text-lg mt-0.5 tabular-nums">
              Historique et audit des décisions ({filteredLogs.length} / {auditLogs.length})
            </h2>
          </div>
          <span className="text-[11px] font-semibold text-[#5C645E] inline-flex items-center gap-1">
            <Lock size={12} /> Modification & suppression interdites par trigger SQL
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <label className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5C645E]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher par acteur, action, identifiant ou justification…"
              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            />
          </label>
          <select
            value={targetFilter}
            onChange={(e) => setTargetFilter(e.target.value as 'all' | 'club' | 'match' | 'anomaly' | 'system')}
            aria-label="Filtrer le journal d'audit par entité"
            className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
          >
            <option value="all">Toutes les entités</option>
            <option value="club">Clubs &amp; alias</option>
            <option value="match">Matchs &amp; arbitrages</option>
            <option value="anomaly">Anomalies &amp; scanner</option>
            <option value="system">Système &amp; invariants</option>
          </select>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
          {filteredLogs.map((entry) => (
            <div key={entry.id} className="p-3 text-xs flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <div className="font-bold text-[#141715] break-all">
                  {entry.action} · <code className="font-normal">{entry.targetType}:{entry.targetId}</code>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[11px]">
                  <span className="font-semibold text-[#0EA652]">· Enregistré</span>
                  <span className="text-[#5C645E]">{formatFrenchDate(entry.createdAt)}</span>
                </div>
              </div>
              <div className="text-[11px] text-[#5C645E]">
                Acteur : <strong className="text-[#141715]">{entry.actorEmail ?? entry.actorId}</strong> ({entry.actorRole})
              </div>
              <div className="text-xs text-[#141715] break-words">{entry.justification}</div>
              {(entry.beforeState || entry.afterState) && (
                <div className="text-[11px] text-[#5C645E] bg-[#F8FAF9] px-2 py-1 rounded overflow-x-auto">
                  {entry.beforeState && <span>Avant : {JSON.stringify(entry.beforeState)} · </span>}
                  {entry.afterState && <span>Après : {JSON.stringify(entry.afterState)}</span>}
                </div>
              )}
            </div>
          ))}
          {filteredLogs.length === 0 && (
            <div className="p-4 text-xs text-[#5C645E] flex items-center gap-2">
              <AlertCircle size={14} /> Aucune entrée d&apos;audit ne correspond à ce filtre.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
