"""HTML season verification, standing math checks, and match consistency guards."""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Iterable

from onze_scraper.contracts import (
    CollectionBundle,
    ErrorLogRecord,
    MatchRecord,
    SeasonProvenance,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.html_adapter import parse_html

SEASON_PAIR_RE = re.compile(r"\b(20\d{2})\s*[-/]\s*(20\d{2})\b")
EXPLICIT_SAISON_RE = re.compile(r"(?:saison|season)\s*[:\-]?\s*(20\d{2})\s*[-/]\s*(20\d{2})\b", re.IGNORECASE)


@dataclass(slots=True)
class SeasonDetectionResult:
    detected_season: str | None
    found_seasons: list[str] = field(default_factory=list)
    evidence: list[dict[str, str]] = field(default_factory=list)
    taxonomy_seasons: list[str] = field(default_factory=list)
    verification_status: str = "unknown"  # verified | inferred | unknown | conflicting
    confidence: float = 0.0


def _valid_season_pair(start_year: str, end_year: str) -> str | None:
    y1, y2 = int(start_year), int(end_year)
    if y2 != y1 + 1:
        return None
    return f"{y1}-{y2}"


def normalize_season_label(raw: str | None) -> str | None:
    if not raw:
        return None
    m = SEASON_PAIR_RE.search(raw)
    if not m:
        return None
    return _valid_season_pair(m.group(1), m.group(2))


def season_window_for_date(iso_date: str | None) -> str | None:
    """
    Map an ISO kickoff timestamp onto its Ivorian Ligue 1 sporting calendar window
    (July YYYY through June YYYY+1). Never invents dates.
    """
    if not iso_date:
        return None
    try:
        dt = datetime.fromisoformat(iso_date.replace("Z", "+00:00"))
    except ValueError:
        return None
    start_year = dt.year if dt.month >= 7 else dt.year - 1
    return f"{start_year}-{start_year + 1}"


def infer_season_from_kickoff_dates(
    dates: Iterable[str | None],
    requested_season: str,
    *,
    source_tag: str = "kickoff_date_window",
) -> SeasonDetectionResult:
    """
    Infer season strictly from verifiable fixture kickoff timestamps when page headings
    omit an explicit YYYY-YYYY season tag.
    - Returns `inferred` (never `verified`) when >=1 valid date falls inside one window matching `requested_season`.
    - Returns `conflicting` when dates span multiple seasons or belong to a different season.
    - Returns `unknown` when no valid kickoff date is available.
    """
    valid_dates: list[str] = []
    windows: list[str] = []
    for raw_dt in dates:
        if not raw_dt:
            continue
        win = season_window_for_date(raw_dt)
        if win is None:
            continue
        valid_dates.append(raw_dt[:10])
        if win not in windows:
            windows.append(win)

    if not windows:
        return SeasonDetectionResult(
            detected_season=None,
            found_seasons=[],
            evidence=[],
            verification_status="unknown",
            confidence=0.0,
        )

    min_d, max_d = min(valid_dates), max(valid_dates)
    if len(windows) > 1:
        return SeasonDetectionResult(
            detected_season=None,
            found_seasons=windows,
            evidence=[
                {
                    "source": source_tag,
                    "season": ",".join(windows),
                    "text": f"{len(valid_dates)} date(s) spanning {windows} ({min_d}..{max_d})",
                }
            ],
            verification_status="conflicting",
            confidence=0.92,
        )

    inferred_season = windows[0]
    if inferred_season != requested_season:
        return SeasonDetectionResult(
            detected_season=inferred_season,
            found_seasons=[inferred_season],
            evidence=[
                {
                    "source": source_tag,
                    "season": inferred_season,
                    "text": f"{len(valid_dates)} date(s) in {inferred_season} ({min_d}..{max_d})",
                }
            ],
            verification_status="conflicting",
            confidence=0.92,
        )

    return SeasonDetectionResult(
        detected_season=inferred_season,
        found_seasons=[inferred_season],
        evidence=[
            {
                "source": source_tag,
                "season": inferred_season,
                "text": f"{len(valid_dates)} date(s) [{min_d}..{max_d}]",
            }
        ],
        verification_status="inferred",
        confidence=0.85,
    )


def extract_html_season_info(html: str, *, url: str = "") -> SeasonDetectionResult:
    """
    Inspect HTML metadata, headings, explicit 'Saison YYYY-YYYY' labels, and SportsPress
    taxonomy classes to verify the season genuinely displayed by the page.
    Never infers or fabricates a season when absent.
    """
    doc = parse_html(html)
    found_order: list[str] = []
    evidence: list[dict[str, str]] = []

    def _record_season(candidate: str, source_tag: str, snippet: str) -> None:
        if candidate not in found_order:
            found_order.append(candidate)
        if len(evidence) < 8:
            evidence.append({"source": source_tag, "season": candidate, "text": snippet[:120]})

    # 1. Explicit metadata tags (<title>, <meta name="description">, og:title, og:description)
    for meta in doc.find_all("meta"):
        name = (meta.get("name") or meta.get("property") or "").lower()
        if name in {"description", "og:title", "og:description", "twitter:title", "twitter:description"}:
            content = meta.get("content") or ""
            for m in SEASON_PAIR_RE.finditer(content):
                norm = _valid_season_pair(m.group(1), m.group(2))
                if norm:
                    _record_season(norm, f"meta:{name}", content)

    title = doc.find("title")
    if title:
        t_text = title.get_text()
        for m in SEASON_PAIR_RE.finditer(t_text):
            norm = _valid_season_pair(m.group(1), m.group(2))
            if norm:
                _record_season(norm, "title", t_text)

    # 2. Headings and explicit season tags
    for tag_el in doc.find_all(["h1", "h2", "h3", "h4", "caption", "div", "span", "p"]):
        txt = tag_el.get_text()
        if not txt or len(txt) > 140:
            continue
        matcher = SEASON_PAIR_RE if tag_el.tag in {"h1", "h2", "h3", "caption"} else EXPLICIT_SAISON_RE
        for m in matcher.finditer(txt):
            norm = _valid_season_pair(m.group(1), m.group(2))
            if norm:
                _record_season(norm, tag_el.tag, txt)

    # 3. SportsPress card-level taxonomy classes (e.g. `sp_season-2026-2027`)
    taxonomy_seasons: list[str] = []
    for sp_match in re.finditer(r"\bsp_season-(20\d{2})[-_](20\d{2})\b", html):
        norm = _valid_season_pair(sp_match.group(1), sp_match.group(2))
        if norm and norm not in taxonomy_seasons:
            taxonomy_seasons.append(norm)

    # 4. Competition-scoped JSON payload fallback (only if HTML elements yielded none)
    if not found_order:
        ligue1_json = re.search(
            r'"slug"\s*:\s*"ligue-1"[^\}]{0,200}"season"\s*:\s*"(20\d{2})[-/](20\d{2})"',
            html,
        )
        if ligue1_json:
            norm = _valid_season_pair(ligue1_json.group(1), ligue1_json.group(2))
            if norm:
                _record_season(norm, "json:ligue-1", ligue1_json.group(0))

    detected = found_order[0] if len(found_order) == 1 else None
    if len(found_order) > 1:
        ver_status = "conflicting"
        conf = 0.95
    elif detected is not None:
        ver_status = "verified"
        conf = 1.0
    else:
        ver_status = "unknown"
        conf = 0.0

    return SeasonDetectionResult(
        detected_season=detected,
        found_seasons=found_order,
        evidence=evidence,
        taxonomy_seasons=taxonomy_seasons,
        verification_status=ver_status,
        confidence=conf,
    )


def _summarize_evidence(detection: SeasonDetectionResult) -> str:
    if not detection.evidence:
        return "no_season_metadata"
    parts = [f"{ev.get('source', 'html')}:{ev.get('text', '')[:60]}" for ev in detection.evidence[:2]]
    return " | ".join(parts)


def apply_page_season_verification(
    bundle: CollectionBundle,
    *,
    url: str,
    requested_season: str,
    detection: SeasonDetectionResult,
    records: Iterable[object],
) -> str:
    """
    Compare detected page season against `--season`, updating record provenance
    (`verified | inferred | unknown | conflicting`), quarantining contradictions,
    and blocking auto-promotion unless `verified`.
    Returns legacy status `"verified" | "unverified" | "contradictory"` for compatibility.
    """
    rec_list = list(records)
    evidence_str = _summarize_evidence(detection)

    if len(detection.found_seasons) > 1:
        status = "contradictory"
        gov_status = "conflicting"
        reason = (
            f"Contradictory/ambiguous seasons {detection.found_seasons} detected in HTML for {url} "
            f"(requested '{requested_season}')"
        )
        for rec in rec_list:
            setattr(rec, "season_verified", False)
            setattr(rec, "detected_season", None)
            setattr(rec, "season_status", "conflicting")
            setattr(
                rec,
                "season_provenance",
                SeasonProvenance(
                    normalized_season=None,
                    source=bundle.source,
                    evidence=evidence_str,
                    confidence=detection.confidence or 0.95,
                    collected_at=getattr(rec, "collected_at", ""),
                    verification_status="conflicting",
                ).to_dict(),
            )
            setattr(rec, "validation_status", ValidationStatus.REJECTED)
            setattr(rec, "quarantine_reason", reason)
        bundle.errors.append(
            ErrorLogRecord(
                source=bundle.source,
                url=url,
                stage="parse",
                error_type="SeasonMismatchQuarantine",
                error_message=reason,
                context={
                    "requested_season": requested_season,
                    "found_seasons": detection.found_seasons,
                    "evidence": detection.evidence,
                    "season_status": "conflicting",
                    "quarantined": True,
                },
            )
        )
    elif detection.detected_season is None:
        status = "unverified"
        gov_status = "unknown"
        reason = f"No confirmable season metadata found on {url} for requested season '{requested_season}'"
        for rec in rec_list:
            # Preserve per-record conflicting/verified status when a collector tagged individual cards (e.g. AFAD)
            if getattr(rec, "season_status", "unknown") == "unknown":
                setattr(rec, "season_verified", False)
                setattr(rec, "detected_season", None)
                setattr(
                    rec,
                    "season_provenance",
                    SeasonProvenance(
                        normalized_season=None,
                        source=bundle.source,
                        evidence="no_season_metadata",
                        confidence=0.0,
                        collected_at=getattr(rec, "collected_at", ""),
                        verification_status="unknown",
                    ).to_dict(),
                )
        bundle.errors.append(
            ErrorLogRecord(
                source=bundle.source,
                url=url,
                stage="parse",
                error_type="SeasonUnverified",
                error_message=reason,
                context={
                    "requested_season": requested_season,
                    "found_seasons": [],
                    "season_status": "unknown",
                    "blocks_promotion": True,
                },
            )
        )
    elif detection.detected_season != requested_season:
        status = "contradictory"
        gov_status = "conflicting"
        reason = (
            f"Page HTML declares season '{detection.detected_season}' which contradicts "
            f"requested --season '{requested_season}'"
        )
        for rec in rec_list:
            setattr(rec, "season_verified", False)
            setattr(rec, "detected_season", detection.detected_season)
            setattr(rec, "season_status", "conflicting")
            setattr(
                rec,
                "season_provenance",
                SeasonProvenance(
                    normalized_season=detection.detected_season,
                    source=bundle.source,
                    evidence=evidence_str,
                    confidence=detection.confidence or 0.95,
                    collected_at=getattr(rec, "collected_at", ""),
                    verification_status="conflicting",
                ).to_dict(),
            )
            setattr(rec, "validation_status", ValidationStatus.REJECTED)
            setattr(rec, "quarantine_reason", reason)
        bundle.errors.append(
            ErrorLogRecord(
                source=bundle.source,
                url=url,
                stage="parse",
                error_type="SeasonMismatchQuarantine",
                error_message=reason,
                context={
                    "requested_season": requested_season,
                    "detected_season": detection.detected_season,
                    "evidence": detection.evidence,
                    "season_status": "conflicting",
                    "quarantined": True,
                },
            )
        )
    elif detection.verification_status == "inferred":
        status = "unverified"
        gov_status = "inferred"
        reason = (
            f"Season '{detection.detected_season}' inferred from factual clues on {url} "
            f"({evidence_str}); confirmation required before validation."
        )
        for rec in rec_list:
            setattr(rec, "season_verified", False)
            setattr(rec, "detected_season", detection.detected_season)
            setattr(rec, "season_status", "inferred")
            setattr(
                rec,
                "season_provenance",
                SeasonProvenance(
                    normalized_season=detection.detected_season,
                    source=bundle.source,
                    evidence=evidence_str,
                    confidence=detection.confidence or 0.85,
                    collected_at=getattr(rec, "collected_at", ""),
                    verification_status="inferred",
                ).to_dict(),
            )
        bundle.errors.append(
            ErrorLogRecord(
                source=bundle.source,
                url=url,
                stage="parse",
                error_type="SeasonInferredUnconfirmed",
                error_message=reason,
                context={
                    "requested_season": requested_season,
                    "detected_season": detection.detected_season,
                    "found_seasons": detection.found_seasons,
                    "evidence": detection.evidence,
                    "season_status": "inferred",
                    "confidence": detection.confidence or 0.85,
                    "blocks_promotion": True,
                },
            )
        )
    else:
        status = "verified"
        gov_status = "verified"
        for rec in rec_list:
            setattr(rec, "season_verified", True)
            setattr(rec, "detected_season", detection.detected_season)
            setattr(rec, "season_status", "verified")
            setattr(
                rec,
                "season_provenance",
                SeasonProvenance(
                    normalized_season=detection.detected_season,
                    source=bundle.source,
                    evidence=evidence_str,
                    confidence=detection.confidence or 1.0,
                    collected_at=getattr(rec, "collected_at", ""),
                    verification_status="verified",
                ).to_dict(),
            )

    # Roll up strictest season status on bundle
    if status == "contradictory" or bundle.season_verification_status == "contradictory":
        bundle.season_verification_status = "contradictory"
        bundle.season_governance_status = "conflicting"
        if detection.detected_season and detection.detected_season != requested_season:
            bundle.detected_season = detection.detected_season
    elif status == "unverified":
        if bundle.season_verification_status != "contradictory":
            bundle.season_verification_status = "unverified"
        if bundle.season_governance_status != "conflicting":
            if not bundle.season_diagnostics.get("pages"):
                bundle.season_governance_status = gov_status
            elif gov_status == "unknown":
                bundle.season_governance_status = "unknown"
            elif bundle.season_governance_status == "verified":
                bundle.season_governance_status = "inferred"
            if detection.detected_season and bundle.detected_season is None:
                bundle.detected_season = detection.detected_season
    else:
        if bundle.season_verification_status != "contradictory" and not bundle.season_diagnostics.get("pages"):
            bundle.season_verification_status = "verified"
            bundle.season_governance_status = "verified"
            bundle.detected_season = detection.detected_season
        elif bundle.season_verification_status == "verified":
            bundle.detected_season = detection.detected_season
            bundle.season_governance_status = "verified"

    pages = bundle.season_diagnostics.setdefault("pages", [])
    pages.append(
        {
            "url": url,
            "requested_season": requested_season,
            "detected_season": detection.detected_season,
            "found_seasons": detection.found_seasons,
            "status": status,
            "season_governance_status": gov_status,
            "confidence": detection.confidence,
            "evidence": detection.evidence,
        }
    )
    return status


def validate_standing_records(
    standings: list[StandingRecord],
    errors_out: list[ErrorLogRecord],
) -> None:
    """
    Validate standing arithmetic and uniqueness per (source, season) without
    ever altering collected numbers. Offending records are quarantined (REJECTED).
    """
    by_source_season: dict[tuple[str, str], list[StandingRecord]] = defaultdict(list)
    for rec in standings:
        by_source_season[(rec.source, rec.season)].append(rec)

    for (source, season), group in by_source_season.items():
        rank_counts = Counter(rec.rank for rec in group if rec.rank is not None)
        duplicate_ranks = {rk for rk, cnt in rank_counts.items() if cnt > 1}

        for rec in group:
            reasons: list[str] = []
            error_types: list[str] = []

            if rec.rank is not None and rec.rank < 1:
                reasons.append(f"Invalid rank {rec.rank} (< 1)")
                error_types.append("StandingNegativeOrInvalidValue")

            for field_name in ("played", "won", "drawn", "lost", "goals_for", "goals_against", "points"):
                val = getattr(rec, field_name)
                if val is not None and val < 0:
                    reasons.append(f"Impossible negative {field_name}={val}")
                    error_types.append("StandingNegativeOrInvalidValue")

            if rec.rank is not None and rec.rank in duplicate_ranks:
                reasons.append(f"Duplicate rank {rec.rank} in {source} standings ({season})")
                error_types.append("StandingDuplicateRank")

            if (
                rec.played is not None
                and rec.won is not None
                and rec.drawn is not None
                and rec.lost is not None
                and rec.played != (rec.won + rec.drawn + rec.lost)
            ):
                reasons.append(
                    f"played ({rec.played}) != won+drawn+lost ({rec.won}+{rec.drawn}+{rec.lost}={rec.won + rec.drawn + rec.lost})"
                )
                error_types.append("StandingPlayedMismatch")
            elif rec.played is not None:
                known_sum = sum(x for x in (rec.won, rec.drawn, rec.lost) if x is not None)
                if known_sum > rec.played:
                    reasons.append(f"Partial W/D/L sum ({known_sum}) exceeds played ({rec.played})")
                    error_types.append("StandingPlayedMismatch")

            if rec.points_adjustment != 0 and not (rec.points_adjustment_reason or "").strip():
                reasons.append(
                    f"Non-zero points_adjustment ({rec.points_adjustment}) requires points_adjustment_reason"
                )
                error_types.append("StandingPointsAdjustmentUnjustified")

            if (
                rec.points is not None
                and rec.won is not None
                and rec.drawn is not None
                and rec.points != (3 * rec.won + rec.drawn + rec.points_adjustment)
            ):
                expected_pts = 3 * rec.won + rec.drawn + rec.points_adjustment
                reasons.append(
                    f"points ({rec.points}) != 3*won+drawn+adjustment ({expected_pts})"
                )
                error_types.append("StandingPointsMismatch")

            if (
                rec.goal_diff is not None
                and rec.goals_for is not None
                and rec.goals_against is not None
                and rec.goal_diff != (rec.goals_for - rec.goals_against)
            ):
                reasons.append(
                    f"goal_diff ({rec.goal_diff}) != goals_for-goals_against ({rec.goals_for - rec.goals_against})"
                )
                error_types.append("StandingGoalDiffMismatch")

            if reasons:
                rec.validation_status = ValidationStatus.REJECTED
                joined = "; ".join(reasons)
                rec.quarantine_reason = (
                    f"{rec.quarantine_reason}; {joined}" if rec.quarantine_reason else joined
                )
                errors_out.append(
                    ErrorLogRecord(
                        source=rec.source,
                        url=rec.url,
                        stage="reconcile",
                        error_type=error_types[0],
                        error_message=f"Standing anomaly for {rec.dedupe_key}: {joined}",
                        context={
                            "dedupe_key": rec.dedupe_key,
                            "club_slug": rec.club_slug,
                            "error_types": sorted(set(error_types)),
                            "quarantined": True,
                        },
                    )
                )


def validate_match_records(
    matches: list[MatchRecord],
    errors_out: list[ErrorLogRecord],
) -> None:
    """
    Validate match consistency (scores vs status, teams, matchday, dates) without
    ever fabricating missing data or converting ambiguous status into confirmed.
    """
    for rec in matches:
        reasons: list[str] = []
        error_types: list[str] = []

        if not (rec.home_club_slug or "").strip() or not (rec.away_club_slug or "").strip():
            reasons.append("Missing home or away club identifier")
            error_types.append("MatchInvalidClubs")
        elif rec.home_club_slug == rec.away_club_slug:
            reasons.append(f"Home club equals away club ({rec.home_club_slug})")
            error_types.append("MatchSameTeam")

        if rec.matchday is not None and rec.matchday < 1:
            reasons.append(f"Invalid matchday {rec.matchday} (< 1)")
            error_types.append("MatchInvalidMatchday")

        if not (rec.dedupe_key or "").startswith(f"match:{rec.season}:"):
            reasons.append(f"Invalid match dedupe_key '{rec.dedupe_key}' for season '{rec.season}'")
            error_types.append("MatchInvalidKey")

        if rec.kickoff_at is not None:
            try:
                datetime.fromisoformat(rec.kickoff_at.replace("Z", "+00:00"))
            except ValueError:
                reasons.append(f"Invalid ISO kickoff_at date '{rec.kickoff_at}'")
                error_types.append("MatchInvalidDate")

        if rec.kickoff_time_label is not None and re.fullmatch(r"\d{1,2}:\d{2}", rec.kickoff_time_label):
            hh, mm = (int(x) for x in rec.kickoff_time_label.split(":"))
            if hh > 23 or mm > 59:
                reasons.append(f"Invalid kickoff time '{rec.kickoff_time_label}'")
                error_types.append("MatchInvalidDate")

        if (rec.home_score is not None and rec.home_score < 0) or (
            rec.away_score is not None and rec.away_score < 0
        ):
            reasons.append(f"Negative score ({rec.home_score}-{rec.away_score})")
            error_types.append("MatchNegativeScore")

        if (rec.home_score is None) != (rec.away_score is None):
            reasons.append(f"Partial score ({rec.home_score}-{rec.away_score})")
            error_types.append("MatchPartialScore")

        if rec.status == "finished" and (rec.home_score is None or rec.away_score is None):
            reasons.append("Finished match missing final score")
            error_types.append("MatchFinishedWithoutScore")

        if rec.status == "scheduled" and (rec.home_score is not None or rec.away_score is not None):
            reasons.append(f"Scheduled match unexpectedly has score ({rec.home_score}-{rec.away_score})")
            error_types.append("MatchScheduledWithScore")

        if rec.status in {"postponed", "cancelled"} and (
            rec.home_score is not None or rec.away_score is not None
        ):
            reasons.append(
                f"Match with status '{rec.status}' has unjustified score ({rec.home_score}-{rec.away_score})"
            )
            error_types.append("MatchPostponedOrCancelledWithScore")

        if rec.status == "unknown":
            reasons.append("Ambiguous match status 'unknown' cannot be auto-confirmed")
            error_types.append("MatchAmbiguousStatus")

        if reasons:
            rec.validation_status = ValidationStatus.REJECTED
            joined = "; ".join(reasons)
            rec.quarantine_reason = (
                f"{rec.quarantine_reason}; {joined}" if rec.quarantine_reason else joined
            )
            errors_out.append(
                ErrorLogRecord(
                    source=rec.source,
                    url=rec.url,
                    stage="reconcile",
                    error_type=error_types[0],
                    error_message=f"Match anomaly for {rec.dedupe_key}: {joined}",
                    context={
                        "dedupe_key": rec.dedupe_key,
                        "status": rec.status,
                        "error_types": sorted(set(error_types)),
                        "quarantined": True,
                    },
                )
            )


def cross_check_standings_vs_matches(
    standings: list[StandingRecord],
    matches: list[MatchRecord],
    errors_out: list[ErrorLogRecord],
) -> list[dict[str, object]]:
    """
    Non-mutating diagnostic comparing each club's standing against the full set of
    finished matches from the SAME source when `len(finished_matches) == standing.played`.
    Never alters standing values and never picks a side automatically.
    """
    diagnostics: list[dict[str, object]] = []
    finished_by_source_club: dict[tuple[str, str, str], list[MatchRecord]] = defaultdict(list)
    for m in matches:
        if m.status != "finished" or m.home_score is None or m.away_score is None:
            continue
        finished_by_source_club[(m.source, m.season, m.home_club_slug)].append(m)
        finished_by_source_club[(m.source, m.season, m.away_club_slug)].append(m)

    for st in standings:
        if not st.played or st.played <= 0:
            continue
        club_matches = finished_by_source_club.get((st.source, st.season, st.club_slug), [])
        if len(club_matches) != st.played:
            continue

        gf = ga = wins = draws = losses = 0
        for m in club_matches:
            hs = int(m.home_score or 0)
            as_ = int(m.away_score or 0)
            if m.home_club_slug == st.club_slug:
                gf += hs
                ga += as_
                if hs > as_:
                    wins += 1
                elif hs == as_:
                    draws += 1
                else:
                    losses += 1
            else:
                gf += as_
                ga += hs
                if as_ > hs:
                    wins += 1
                elif as_ == hs:
                    draws += 1
                else:
                    losses += 1

        pts = 3 * wins + draws + st.points_adjustment
        mismatches: dict[str, tuple[int | None, int]] = {}
        if st.goals_for is not None and st.goals_for != gf:
            mismatches["goals_for"] = (st.goals_for, gf)
        if st.goals_against is not None and st.goals_against != ga:
            mismatches["goals_against"] = (st.goals_against, ga)
        if st.points is not None and st.points != pts:
            mismatches["points"] = (st.points, pts)

        if mismatches:
            detail = ", ".join(
                f"{fld}: standing={vals[0]} vs matches_sum={vals[1]}"
                for fld, vals in sorted(mismatches.items())
            )
            diag = {
                "source": st.source,
                "season": st.season,
                "club_slug": st.club_slug,
                "played": st.played,
                "mismatches": mismatches,
            }
            diagnostics.append(diag)
            errors_out.append(
                ErrorLogRecord(
                    source=st.source,
                    url=st.url,
                    stage="reconcile",
                    error_type="StandingMatchArithmeticDiagnostic",
                    error_message=(
                        f"Internal source inconsistency in {st.source} for {st.club_slug} "
                        f"across {st.played} finished matches: {detail}"
                    ),
                    context=diag,
                )
            )
    return diagnostics

