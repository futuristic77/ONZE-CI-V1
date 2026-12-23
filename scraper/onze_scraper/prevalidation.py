"""Lifecycle transition governance and dry-run/simulation prevalidation gate for ONZE CI.

Strict invariants:
- No automatic publication to Production.
- All 4 season verification states (`verified | inferred | unknown | conflicting`) preserved.
- Incomplete, contradictory, quarantined, ownership-unverified, alias-ambiguous,
  mathematically invalid, or human-unvalidated records are strictly blocked with
  explicit machine codes and French labels.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any, Iterable, Mapping, Sequence

from onze_scraper.canonical import (
    CANONICAL_CLUBS,
    DynamicAliasRegistry,
    strip_accents_and_punct,
)
from onze_scraper.contracts import (
    ClubRecord,
    DiscrepancyRecord,
    MatchRecord,
    PlayerRecord,
    StandingRecord,
    ValidationStatus,
    resolve_governance_state,
    resolve_season_status,
)
from onze_scraper.validation import validate_match_records, validate_standing_records

AnyStagedRecord = ClubRecord | PlayerRecord | MatchRecord | StandingRecord

LIFECYCLE_STAGES: tuple[str, ...] = (
    "raw_collected",
    "normalized",
    "reconciled_pending",
    "divergent",
    "rejected_quarantined",
    "validated",
    "editorial_arbitrated",
    "publish_eligible",
)

ALLOWED_LIFECYCLE_TRANSITIONS: dict[str, frozenset[str]] = {
    "raw_collected": frozenset({"normalized", "rejected_quarantined"}),
    "normalized": frozenset({"reconciled_pending", "divergent", "rejected_quarantined"}),
    "reconciled_pending": frozenset(
        {"validated", "editorial_arbitrated", "divergent", "rejected_quarantined"}
    ),
    "divergent": frozenset(
        {"editorial_arbitrated", "reconciled_pending", "rejected_quarantined"}
    ),
    # A quarantined/rejected record can ONLY leave quarantine via an explicit human editorial decision.
    "rejected_quarantined": frozenset({"editorial_arbitrated"}),
    "validated": frozenset({"publish_eligible", "divergent", "rejected_quarantined"}),
    "editorial_arbitrated": frozenset({"publish_eligible", "divergent", "rejected_quarantined"}),
    "publish_eligible": frozenset({"divergent", "rejected_quarantined"}),
}

BLOCKING_REASON_LABELS: dict[str, str] = {
    "REJECTED_STATUS": "Statut rejeté",
    "QUARANTINED_RECORD": "Enregistrement en quarantaine",
    "SEASON_CONFLICTING": "Saison contradictoire",
    "SEASON_INFERRED_UNCONFIRMED": "Saison inférée non confirmée",
    "SEASON_UNKNOWN": "Saison inconnue / non vérifiée",
    "OPEN_DISCREPANCY": "Divergence multi-sources ouverte",
    "IGNORED_BLOCKING_DISCREPANCY": "Divergence bloquante ignorée sans arbitrage",
    "DIVERGENT_UNARBITRATED": "Divergence non arbitrée",
    "NOT_VALIDATED_PENDING": "Validation éditoriale humaine requise",
    "PLAYER_OWNERSHIP_UNVERIFIED": "Appartenance club du joueur non vérifiée",
    "PLAYER_CROSS_CLUB_CONFLICT": "Conflit d'identité joueur multi-clubs",
    "MATCH_AMBIGUOUS_IDENTITY": "Identité de rencontre ambiguë (journée manquante)",
    "MATCH_CONSISTENCY_INVALID": "Incohérence structurelle ou de statut de match",
    "STANDING_MATH_INVALID": "Incohérence mathématique du classement",
    "PENDING_CLUB_ALIAS": "Alias de club en attente de validation humaine",
    "OPEN_BLOCKING_ANOMALY": "Anomalie éditoriale ouverte non résolue",
    "UNKNOWN_CANONICAL_CLUB": "Slug de club canonique non reconnu",
    "STALE_DATA": "Donnée périmée / obsolète nécessitant un rafraîchissement",
}


class LifecycleTransitionError(ValueError):
    """Raised when an illegal lifecycle state transition is attempted."""

    def __init__(self, message: str, *, code: str = "ILLEGAL_LIFECYCLE_TRANSITION") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True, slots=True)
class BlockingReason:
    code: str
    label_fr: str
    detail: str

    def to_dict(self) -> dict[str, str]:
        return asdict(self)


@dataclass(frozen=True, slots=True)
class PrevalidationDecision:
    canonical_id: str
    entity_type: str
    source: str
    provenance: dict[str, Any]
    lifecycle_stage: str
    validation_status: str
    season_status: str
    open_discrepancies: list[str]
    editorial_decision_id: str | None
    publish_eligible: bool
    blocking_reasons: list[BlockingReason] = field(default_factory=list)
    unlock_conditions: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "canonical_id": self.canonical_id,
            "entity_type": self.entity_type,
            "source": self.source,
            "provenance": dict(self.provenance),
            "lifecycle_stage": self.lifecycle_stage,
            "validation_status": self.validation_status,
            "season_status": self.season_status,
            "open_discrepancies": list(self.open_discrepancies),
            "editorial_decision_id": self.editorial_decision_id,
            "publish_eligible": self.publish_eligible,
            "blocking_reasons": [b.to_dict() for b in self.blocking_reasons],
            "unlock_conditions": list(self.unlock_conditions),
        }


@dataclass(frozen=True, slots=True)
class PrevalidationSummary:
    decisions: list[PrevalidationDecision]
    lifecycle_counts: dict[str, int]
    season_status_counts: dict[str, int]
    blocking_reasons_counts: dict[str, int]
    eligible_count: int
    blocked_count: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "lifecycle_counts": dict(self.lifecycle_counts),
            "season_status_counts": dict(self.season_status_counts),
            "blocking_reasons_counts": dict(self.blocking_reasons_counts),
            "eligible_count": self.eligible_count,
            "blocked_count": self.blocked_count,
            "total_evaluated": len(self.decisions),
        }


def _entity_type_for_record(record: AnyStagedRecord) -> str:
    if isinstance(record, MatchRecord):
        return "match"
    if isinstance(record, PlayerRecord):
        return "player"
    if isinstance(record, StandingRecord):
        return "standing"
    return "club"


def _matching_blocking_discrepancies(
    record: AnyStagedRecord,
    discrepancies: Sequence[DiscrepancyRecord],
) -> list[DiscrepancyRecord]:
    matched: list[DiscrepancyRecord] = []
    for diff in discrepancies:
        if (
            diff.dedupe_key == record.dedupe_key
            and diff.season == record.season
            and diff.blocks_publication
            and (
                diff.resolution_status == "open"
                or (diff.severity == "blocking" and diff.resolution_status == "ignored")
            )
        ):
            matched.append(diff)
    return matched


def validate_lifecycle_transition(
    from_stage: str,
    to_stage: str,
    *,
    record: AnyStagedRecord | None = None,
    discrepancies: Sequence[DiscrepancyRecord] = (),
    derived_from_standings_only: bool = False,
    editorial_decision_id: str | None = None,
) -> None:
    """
    Validate an explicit transition along the ONZE CI governance lifecycle graph.
    Raises `LifecycleTransitionError` on any forbidden jump or invariant violation.
    """
    if from_stage not in ALLOWED_LIFECYCLE_TRANSITIONS:
        raise LifecycleTransitionError(
            f"Unknown source lifecycle stage '{from_stage}'.",
            code="UNKNOWN_LIFECYCLE_STAGE",
        )
    if to_stage not in LIFECYCLE_STAGES:
        raise LifecycleTransitionError(
            f"Unknown target lifecycle stage '{to_stage}'.",
            code="UNKNOWN_LIFECYCLE_STAGE",
        )
    if from_stage == to_stage:
        return

    allowed = ALLOWED_LIFECYCLE_TRANSITIONS[from_stage]
    if to_stage not in allowed:
        raise LifecycleTransitionError(
            f"Forbidden lifecycle transition: '{from_stage}' -> '{to_stage}'.",
            code="FORBIDDEN_TRANSITION",
        )

    if derived_from_standings_only and to_stage in {"validated", "editorial_arbitrated", "publish_eligible"}:
        raise LifecycleTransitionError(
            "Match validation derived from standings arithmetic alone is strictly forbidden.",
            code="STANDINGS_AUTO_VALIDATE_FORBIDDEN",
        )

    effective_decision_id = editorial_decision_id or (
        getattr(record, "editorial_decision_id", None) if record is not None else None
    )

    if to_stage == "editorial_arbitrated" and not effective_decision_id:
        raise LifecycleTransitionError(
            "Transition to 'editorial_arbitrated' requires an explicit editorial_decision_id.",
            code="MISSING_EDITORIAL_DECISION",
        )

    if record is not None and to_stage in {"validated", "publish_eligible"}:
        season_st = resolve_season_status(record)
        if not getattr(record, "season_verified", False) or season_st != "verified":
            raise LifecycleTransitionError(
                f"Cannot transition to '{to_stage}' while season_status is '{season_st}'.",
                code="UNVERIFIED_SEASON_FORBIDDEN",
            )
        if getattr(record, "quarantine_reason", None) or record.validation_status == ValidationStatus.REJECTED:
            raise LifecycleTransitionError(
                f"Cannot transition quarantined/rejected record {record.dedupe_key} to '{to_stage}'.",
                code="QUARANTINED_RECORD_FORBIDDEN",
            )
        blocking_diffs = _matching_blocking_discrepancies(record, discrepancies)
        if blocking_diffs:
            raise LifecycleTransitionError(
                f"Cannot transition {record.dedupe_key} to '{to_stage}' while blocking discrepancies remain open/ignored.",
                code="OPEN_DISCREPANCIES_FORBIDDEN",
            )
        if to_stage == "publish_eligible":
            decision = evaluate_record_publication_readiness(record, discrepancies)
            if not decision.publish_eligible:
                codes = ", ".join(r.code for r in decision.blocking_reasons)
                raise LifecycleTransitionError(
                    f"Record {record.dedupe_key} failed prevalidation gate: {codes}",
                    code="PREVALIDATION_GATE_FAILED",
                )


def resolve_lifecycle_stage(
    record: AnyStagedRecord,
    discrepancies: Sequence[DiscrepancyRecord] = (),
    *,
    decision: PrevalidationDecision | None = None,
) -> str:
    """Resolve current lifecycle stage cleanly without mutating the record."""
    if (
        record.validation_status == ValidationStatus.REJECTED
        or bool(getattr(record, "quarantine_reason", None))
    ):
        return "rejected_quarantined"
    if record.validation_status == ValidationStatus.DIVERGENT or _matching_blocking_discrepancies(
        record, discrepancies
    ):
        if getattr(record, "editorial_decision_id", None) and decision is not None and decision.publish_eligible:
            return "publish_eligible"
        return "divergent"
    if decision is not None and decision.publish_eligible:
        return "publish_eligible"
    if getattr(record, "editorial_decision_id", None) and record.validation_status == ValidationStatus.VALIDATED:
        return "editorial_arbitrated"
    if record.validation_status == ValidationStatus.VALIDATED:
        return "validated"
    return "reconciled_pending"


def _record_club_slugs(record: AnyStagedRecord) -> tuple[str, ...]:
    if isinstance(record, MatchRecord):
        return tuple(s for s in (record.home_club_slug, record.away_club_slug) if s)
    if isinstance(record, (StandingRecord, PlayerRecord)):
        return (record.club_slug,) if record.club_slug else ()
    return (record.canonical_slug,) if record.canonical_slug else ()


def _record_raw_labels(record: AnyStagedRecord) -> tuple[str, ...]:
    if isinstance(record, MatchRecord):
        return tuple(v for v in (record.home_club_name, record.away_club_name) if v)
    if isinstance(record, (StandingRecord, PlayerRecord)):
        return (record.club_name,) if record.club_name else ()
    return (record.name,) if record.name else ()


UNLOCK_CONDITION_BY_CODE: dict[str, str] = {
    "NOT_VALIDATED_PENDING": "Valider l'entité dans /administration > Arbitrage éditorial après vérification.",
    "PENDING_CLUB_ALIAS": "Approuver ou rejeter l'alias dynamique de club proposé dans /administration > Alias & identités.",
    "REJECTED_STATUS": "Corriger ou maintenir hors périmètre (ou lever la quarantaine via une décision éditoriale explicite).",
    "QUARANTINED_RECORD": "Confirmer si l'archive historique reste hors périmètre ou émettre une décision éditoriale tracée.",
    "SEASON_CONFLICTING": "Exclure les données d'une autre saison ou aligner la source sur la saison cible.",
    "SEASON_INFERRED_UNCONFIRMED": "Obtenir une mention explicite de saison dans la source ou confirmer manuellement la saison.",
    "SEASON_UNKNOWN": "Collecter une page portant explicitement la saison cible avant toute validation.",
    "OPEN_DISCREPANCY": "Arbitrer la divergence multi-sources dans /administration > Divergences.",
    "IGNORED_BLOCKING_DISCREPANCY": "Remplacer le statut 'ignorée' par un véritable arbitrage éditorial tracé.",
    "DIVERGENT_UNARBITRATED": "Sélectionner la source retenue dans /administration > Divergences.",
    "PLAYER_OWNERSHIP_UNVERIFIED": "Collecter la fiche joueur depuis le site officiel du club propriétaire.",
    "PLAYER_CROSS_CLUB_CONFLICT": "Trancher l'appartenance exacte du joueur entre les clubs en conflit.",
    "MATCH_AMBIGUOUS_IDENTITY": "Confirmer le numéro de journée exact de la rencontre.",
    "MATCH_CONSISTENCY_INVALID": "Corriger l'incohérence statut/score ou re-collecter la rencontre.",
    "STANDING_MATH_INVALID": "Re-collecter le classement complet et vérifier les totaux (J = V + N + D, Pts = 3V + N).",
    "OPEN_BLOCKING_ANOMALY": "Traiter et clôturer l'anomalie ouverte dans /administration > Anomalies.",
    "UNKNOWN_CANONICAL_CLUB": "Associer le libellé à un club canonique dans /administration > Alias & identités.",
    "STALE_DATA": "Relancer le collecteur de ce périmètre pour obtenir une capture fraîche.",
}


def _build_unlock_conditions(reasons: Sequence[BlockingReason]) -> list[str]:
    conditions: list[str] = []
    for reason in reasons:
        cond = UNLOCK_CONDITION_BY_CODE.get(reason.code)
        if cond and cond not in conditions:
            conditions.append(cond)
    return conditions


def evaluate_record_publication_readiness(
    record: AnyStagedRecord,
    discrepancies: Sequence[DiscrepancyRecord] = (),
    *,
    pending_alias_slugs: set[str] | frozenset[str] = frozenset(),
    pending_alias_raw_keys: set[str] | frozenset[str] = frozenset(),
    open_anomaly_keys: set[str] | frozenset[str] = frozenset(),
    ambiguous_match_keys: set[str] | frozenset[str] = frozenset(),
    ambiguous_player_keys: set[str] | frozenset[str] = frozenset(),
    reference_now: str | datetime | None = None,
    force_stale: bool = False,
) -> PrevalidationDecision:
    """
    Evaluate publication eligibility in dry-run/simulation mode WITHOUT touching Production.
    Collects ALL blocking causes rather than failing on the first one so governance tooling
    can explain every single barrier clearly.
    """
    entity_type = _entity_type_for_record(record)
    season_status = resolve_season_status(record)
    reasons: list[BlockingReason] = []

    def _add(code: str, detail: str) -> None:
        if any(r.code == code for r in reasons):
            return
        reasons.append(
            BlockingReason(
                code=code,
                label_fr=BLOCKING_REASON_LABELS.get(code, code),
                detail=detail,
            )
        )

    # 1. Quarantine / explicit rejection
    if record.validation_status == ValidationStatus.REJECTED:
        _add("REJECTED_STATUS", "Enregistrement rejeté lors du contrôle d'ingestion.")
    quarantine_reason = getattr(record, "quarantine_reason", None)
    if quarantine_reason:
        _add("QUARANTINED_RECORD", str(quarantine_reason))

    # 2. 4-state season governance (verified | inferred | unknown | conflicting)
    if season_status == "conflicting":
        det = getattr(record, "detected_season", None)
        _add(
            "SEASON_CONFLICTING",
            f"Saison détectée ({det or 'multiple'}) contradictoire avec {record.season}.",
        )
    elif season_status == "inferred":
        _add(
            "SEASON_INFERRED_UNCONFIRMED",
            f"Saison {record.season} uniquement inférée (dates/contexte) sans étiquette explicite confirmée.",
        )
    elif season_status != "verified" or not getattr(record, "season_verified", False):
        _add(
            "SEASON_UNKNOWN",
            f"Aucune confirmation de saison {record.season} dans les métadonnées ou le contenu source.",
        )

    # 3. Cross-source discrepancies
    blocking_diffs = _matching_blocking_discrepancies(record, discrepancies)
    open_disc_labels: list[str] = []
    for diff in blocking_diffs:
        open_disc_labels.append(
            f"{diff.field_name}: {diff.primary_source}={diff.primary_value} vs {diff.secondary_source}={diff.secondary_value}"
        )
        if diff.resolution_status == "open":
            _add(
                "OPEN_DISCREPANCY",
                f"Champ '{diff.field_name}' divergent entre {diff.primary_source} et {diff.secondary_source}.",
            )
        elif diff.severity == "blocking" and diff.resolution_status == "ignored":
            _add(
                "IGNORED_BLOCKING_DISCREPANCY",
                f"Divergence bloquante sur '{diff.field_name}' marquée ignorée sans arbitrage.",
            )

    if record.validation_status == ValidationStatus.DIVERGENT:
        _add(
            "DIVERGENT_UNARBITRATED",
            "Enregistrement marqué divergent entre sources sans arbitrage humain actif.",
        )
    elif record.validation_status not in {ValidationStatus.VALIDATED, ValidationStatus.REJECTED, ValidationStatus.DIVERGENT}:
        _add(
            "NOT_VALIDATED_PENDING",
            f"Statut '{record.validation_status.value}' en attente de validation humaine.",
        )

    # 4. Canonical club identity & pending dynamic aliases
    club_slugs = _record_club_slugs(record)
    for slug in club_slugs:
        if slug not in CANONICAL_CLUBS:
            _add("UNKNOWN_CANONICAL_CLUB", f"Slug de club canonique inconnu : '{slug}'.")
        if slug in pending_alias_slugs:
            _add(
                "PENDING_CLUB_ALIAS",
                f"Un alias proposé pour le club '{slug}' est toujours en attente de validation humaine.",
            )
    if pending_alias_raw_keys:
        for lbl in _record_raw_labels(record):
            if strip_accents_and_punct(lbl) in pending_alias_raw_keys:
                _add(
                    "PENDING_CLUB_ALIAS",
                    f"Le libellé '{lbl}' correspond à un alias non encore approuvé.",
                )

    # 5. Entity-specific provenance and mathematical integrity checks
    if isinstance(record, PlayerRecord):
        if not record.club_ownership_verified or not (record.ownership_note or "").strip():
            _add(
                "PLAYER_OWNERSHIP_UNVERIFIED",
                record.ownership_note or "Preuve d'appartenance club manquante.",
            )
        if record.source == "afad" and record.club_slug != "afad-plateau":
            _add(
                "PLAYER_OWNERSHIP_UNVERIFIED",
                f"La source club 'afad' ne fait pas autorité pour '{record.club_slug}'.",
            )
        if record.dedupe_key in ambiguous_player_keys:
            _add(
                "PLAYER_CROSS_CLUB_CONFLICT",
                f"Conflit d'identité multi-clubs détecté pour '{record.full_name}'.",
            )

    if isinstance(record, StandingRecord):
        scratch_errors: list = []
        validate_standing_records([record], scratch_errors)
        if scratch_errors:
            _add(
                "STANDING_MATH_INVALID",
                "; ".join(e.error_message for e in scratch_errors[:2]),
            )

    if isinstance(record, MatchRecord):
        scratch_errors = []
        validate_match_records([record], scratch_errors)
        if scratch_errors:
            _add(
                "MATCH_CONSISTENCY_INVALID",
                "; ".join(e.error_message for e in scratch_errors[:2]),
            )
        if record.dedupe_key in ambiguous_match_keys:
            _add(
                "MATCH_AMBIGUOUS_IDENTITY",
                "Rencontre sans numéro de journée confirmé présentant une ambiguïté multi-observations.",
            )

    # 6. Open editorial anomaly proposals targeting this record
    if record.dedupe_key in open_anomaly_keys:
        _add(
            "OPEN_BLOCKING_ANOMALY",
            f"Anomalie en attente de revue humaine associée à {record.dedupe_key}.",
        )

    # 7. Freshness / staleness check (only evaluated when explicitly requested via reference_now or force_stale)
    freshness_info: dict[str, Any] | None = None
    if force_stale:
        _add("STALE_DATA", "Enregistrement signalé comme obsolète par la politique de fraîcheur.")
    elif reference_now is not None:
        from onze_scraper.scheduler import ENTITY_TYPE_TO_SCOPE, evaluate_record_freshness

        scope = ENTITY_TYPE_TO_SCOPE.get(entity_type, "results")
        fresh_eval = evaluate_record_freshness(
            fetched_at=getattr(record, "collected_at", None),
            source_published_at=getattr(record, "source_published_at", None),
            event_scheduled_at=getattr(record, "kickoff_at", None),
            scope=scope,
            stale_after_seconds=getattr(record, "stale_after_seconds", None),
            now=reference_now,
        )
        freshness_info = fresh_eval.to_dict()
        if fresh_eval.is_stale:
            _add("STALE_DATA", fresh_eval.reason_fr)

    publish_eligible = len(reasons) == 0
    governance_origin = resolve_governance_state(record)
    provenance: dict[str, Any] = {
        "url": record.url,
        "raw_snapshot_hash": getattr(record, "raw_snapshot_hash", None),
        "governance_origin": governance_origin,
        "season_provenance": getattr(record, "season_provenance", None),
        "source_published_at": getattr(record, "source_published_at", None),
    }
    if freshness_info is not None:
        provenance["collected_at"] = getattr(record, "collected_at", None)
        provenance["freshness"] = freshness_info
    if isinstance(record, PlayerRecord):
        provenance["club_ownership_verified"] = record.club_ownership_verified
        provenance["ownership_note"] = record.ownership_note

    prelim_stage = "publish_eligible" if publish_eligible else resolve_lifecycle_stage(record, discrepancies)
    if not publish_eligible and prelim_stage == "publish_eligible":
        prelim_stage = "reconciled_pending"

    return PrevalidationDecision(
        canonical_id=record.dedupe_key,
        entity_type=entity_type,
        source=record.source,
        provenance=provenance,
        lifecycle_stage=prelim_stage,
        validation_status=record.validation_status.value,
        season_status=season_status,
        open_discrepancies=open_disc_labels,
        editorial_decision_id=getattr(record, "editorial_decision_id", None),
        publish_eligible=publish_eligible,
        blocking_reasons=reasons,
        unlock_conditions=_build_unlock_conditions(reasons),
    )


def evaluate_bundle_prevalidation(
    report: Any,
    *,
    anomalies: Sequence[Any] = (),
    pending_aliases: Sequence[Mapping[str, Any]] = (),
    registry: DynamicAliasRegistry | None = None,
    reference_now: str | datetime | None = None,
) -> PrevalidationSummary:
    """
    Simulate publication prevalidation across every staged record in a `ReconciliationReport`
    without performing any remote write or Production mutation.
    """
    ambiguous_match_keys: set[str] = set()
    ambiguous_player_keys: set[str] = set()
    for bundle in getattr(report, "bundles", ()):
        for err in getattr(bundle, "errors", ()):
            dk = (err.context or {}).get("dedupe_key") if isinstance(err.context, dict) else None
            if err.error_type == "MatchAmbiguousIdentity" and dk:
                ambiguous_match_keys.add(str(dk))
            elif err.error_type == "PlayerIdentityConflict" and dk:
                ambiguous_player_keys.add(str(dk))

    open_anomaly_keys: set[str] = set()
    for anom in anomalies:
        status = getattr(anom, "proposal_status", None) if not isinstance(anom, Mapping) else anom.get("proposal_status")
        dk = getattr(anom, "dedupe_key", None) if not isinstance(anom, Mapping) else anom.get("dedupe_key")
        if status == "pending_review" and dk:
            open_anomaly_keys.add(str(dk))

    pending_alias_slugs: set[str] = set()
    pending_alias_raw_keys: set[str] = set()
    for al in pending_aliases:
        st = al.get("validation_status") or al.get("status")
        if st == "proposed":
            slug = al.get("canonical_slug")
            raw_lbl = al.get("normalized_alias") or al.get("raw_alias")
            if slug:
                pending_alias_slugs.add(str(slug))
            if raw_lbl:
                pending_alias_raw_keys.add(strip_accents_and_punct(str(raw_lbl)))
    if registry is not None:
        for pk in getattr(registry, "_pending_keys", ()):
            pending_alias_raw_keys.add(str(pk))

    # Evaluate grouped by (entity_type, dedupe_key) using highest-authority or arbitrated representative
    # plus tracking per-observation counts for funnel metrics.
    all_records: list[AnyStagedRecord] = []
    for bundle in getattr(report, "bundles", ()):
        all_records.extend(bundle.clubs)
        all_records.extend(bundle.players)
        all_records.extend(bundle.matches)
        all_records.extend(bundle.standings)

    grouped: dict[tuple[str, str], list[AnyStagedRecord]] = defaultdict(list)
    for rec in all_records:
        grouped[(_entity_type_for_record(rec), rec.dedupe_key)].append(rec)

    decisions: list[PrevalidationDecision] = []
    lifecycle_counts: Counter[str] = Counter()
    season_counts: Counter[str] = Counter()
    reason_counts: Counter[str] = Counter()

    lifecycle_counts["collected"] = len(all_records)
    lifecycle_counts["normalized"] = sum(
        1 for r in all_records if r.validation_status != ValidationStatus.REJECTED
    )

    discrepancies = list(getattr(report, "discrepancies", ()))

    for (_, _), group in sorted(grouped.items(), key=lambda kv: kv[0]):
        # Prefer arbitrated/validated observation, otherwise lowest rejection risk / first observation.
        rep = sorted(
            group,
            key=lambda r: (
                0 if getattr(r, "editorial_decision_id", None) else 1,
                0 if r.validation_status == ValidationStatus.VALIDATED else 1,
                1 if r.validation_status == ValidationStatus.REJECTED else 0,
            ),
        )[0]
        decision = evaluate_record_publication_readiness(
            rep,
            discrepancies,
            pending_alias_slugs=pending_alias_slugs,
            pending_alias_raw_keys=pending_alias_raw_keys,
            open_anomaly_keys=open_anomaly_keys,
            ambiguous_match_keys=ambiguous_match_keys,
            ambiguous_player_keys=ambiguous_player_keys,
            reference_now=reference_now,
        )
        decisions.append(decision)
        lifecycle_counts[decision.lifecycle_stage] += 1
        season_counts[decision.season_status] += 1
        if decision.validation_status == ValidationStatus.PENDING.value:
            lifecycle_counts["pending"] += 1
        elif decision.validation_status == ValidationStatus.DIVERGENT.value:
            lifecycle_counts["divergent"] += 1
        elif decision.validation_status == ValidationStatus.REJECTED.value:
            lifecycle_counts["rejected"] += 1
        elif decision.validation_status == ValidationStatus.VALIDATED.value:
            lifecycle_counts["validated"] += 1
        if decision.editorial_decision_id:
            lifecycle_counts["arbitrated"] += 1
        for r in decision.blocking_reasons:
            reason_counts[r.code] += 1

    eligible_count = sum(1 for d in decisions if d.publish_eligible)
    blocked_count = len(decisions) - eligible_count
    lifecycle_counts["publish_eligible"] = eligible_count
    lifecycle_counts["blocked"] = blocked_count

    return PrevalidationSummary(
        decisions=decisions,
        lifecycle_counts=dict(lifecycle_counts),
        season_status_counts=dict(season_counts),
        blocking_reasons_counts=dict(reason_counts),
        eligible_count=eligible_count,
        blocked_count=blocked_count,
    )
