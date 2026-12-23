"""Adaptive refresh cadence policies, freshness evaluation, and prolonged failure alerts (Phase 3.31)."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from typing import Any, Mapping, Sequence

from onze_scraper.contracts import utc_now_iso


def parse_iso_utc(value: str | None) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def format_iso_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


@dataclass(frozen=True, slots=True)
class CadencePolicy:
    scope: str
    label_fr: str
    enabled: bool
    mode: str
    normal_interval_seconds: int | None
    matchday_interval_seconds: int | None
    stale_after_seconds: int
    supports_live_feed: bool = False
    note_fr: str = ""

    def interval_for(self, *, matchday_active: bool) -> int | None:
        if not self.enabled:
            return None
        if matchday_active and self.matchday_interval_seconds is not None:
            return self.matchday_interval_seconds
        return self.normal_interval_seconds

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


DEFAULT_CADENCE_POLICIES: dict[str, CadencePolicy] = {
    "live_match": CadencePolicy(
        scope="live_match",
        label_fr="Suivi match en direct",
        enabled=False,
        mode="disabled_no_realtime_source",
        normal_interval_seconds=None,
        matchday_interval_seconds=None,
        stale_after_seconds=900,
        supports_live_feed=False,
        note_fr=(
            "Désactivé honnêtement : aucune source gratuite ne fournit de flux temps réel "
            "minute-par-minute fiable pour la Ligue 1 ivoirienne."
        ),
    ),
    "calendar": CadencePolicy(
        scope="calendar",
        label_fr="Calendrier et journées",
        enabled=True,
        mode="adaptive",
        normal_interval_seconds=21600,     # 6h
        matchday_interval_seconds=3600,    # 1h
        stale_after_seconds=86400,         # 24h
        note_fr="Actualisation toutes les 6h hors journée, resserrée à 1h en fenêtre de journée.",
    ),
    "results": CadencePolicy(
        scope="results",
        label_fr="Résultats et scores finaux",
        enabled=True,
        mode="adaptive",
        normal_interval_seconds=14400,     # 4h
        matchday_interval_seconds=900,     # 15min
        stale_after_seconds=21600,         # 6h
        note_fr="Actualisation toutes les 4h hors journée, resserrée à 15min les jours de match.",
    ),
    "standings": CadencePolicy(
        scope="standings",
        label_fr="Classement Ligue 1",
        enabled=True,
        mode="adaptive",
        normal_interval_seconds=21600,     # 6h
        matchday_interval_seconds=1800,    # 30min
        stale_after_seconds=43200,         # 12h
        note_fr="Actualisation toutes les 6h hors journée, resserrée à 30min après les rencontres.",
    ),
    "players_stats": CadencePolicy(
        scope="players_stats",
        label_fr="Effectifs et statistiques joueurs",
        enabled=True,
        mode="periodic",
        normal_interval_seconds=86400,     # 24h
        matchday_interval_seconds=43200,   # 12h
        stale_after_seconds=172800,        # 48h
        note_fr="Actualisation quotidienne (24h) des pages officielles clubs et effectifs.",
    ),
}

ENTITY_TYPE_TO_SCOPE: dict[str, str] = {
    "match": "results",
    "standing": "standings",
    "player": "players_stats",
    "club": "calendar",
}


@dataclass(frozen=True, slots=True)
class FreshnessEvaluation:
    scope: str
    reference_timestamp: str | None
    age_seconds: int | None
    stale_after_seconds: int
    freshness_status: str  # fresh | aging | stale | unknown
    is_stale: bool
    reason_fr: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def evaluate_record_freshness(
    *,
    fetched_at: str | None,
    source_published_at: str | None = None,
    event_scheduled_at: str | None = None,
    scope: str = "results",
    stale_after_seconds: int | None = None,
    now: str | datetime | None = None,
) -> FreshnessEvaluation:
    """
    Evaluate data freshness honestly from genuine timestamps (`fetched_at` / `source_published_at`).
    Never fabricates missing dates. Marks `aging` above 75% of TTL and `stale` above 100% of TTL.
    """
    policy = DEFAULT_CADENCE_POLICIES.get(scope, DEFAULT_CADENCE_POLICIES["results"])
    ttl = stale_after_seconds if stale_after_seconds is not None else policy.stale_after_seconds

    now_dt = (
        now.astimezone(timezone.utc)
        if isinstance(now, datetime)
        else parse_iso_utc(now) or datetime.now(timezone.utc)
    )
    fetched_dt = parse_iso_utc(fetched_at)
    pub_dt = parse_iso_utc(source_published_at)
    event_dt = parse_iso_utc(event_scheduled_at)

    anchor_dt = fetched_dt or pub_dt
    anchor_iso = format_iso_utc(anchor_dt) if anchor_dt else None
    if anchor_dt is None:
        return FreshnessEvaluation(
            scope=scope,
            reference_timestamp=None,
            age_seconds=None,
            stale_after_seconds=ttl,
            freshness_status="unknown",
            is_stale=False,
            reason_fr="Horodatage de collecte absent.",
        )

    age = max(0, int((now_dt - anchor_dt).total_seconds()))

    # Tighten staleness check for overdue scheduled matches when kickoff date was already provided
    if scope == "results" and event_dt is not None and now_dt > event_dt + timedelta(hours=6):
        effective_ttl = min(ttl, 10800)
    else:
        effective_ttl = ttl

    if age > effective_ttl:
        return FreshnessEvaluation(
            scope=scope,
            reference_timestamp=anchor_iso,
            age_seconds=age,
            stale_after_seconds=effective_ttl,
            freshness_status="stale",
            is_stale=True,
            reason_fr=f"Dernière collecte vieille de {age}s (> seuil {effective_ttl}s).",
        )
    if age >= int(effective_ttl * 0.75):
        return FreshnessEvaluation(
            scope=scope,
            reference_timestamp=anchor_iso,
            age_seconds=age,
            stale_after_seconds=effective_ttl,
            freshness_status="aging",
            is_stale=False,
            reason_fr=f"Actualisation recommandée sous peu ({age}s / {effective_ttl}s).",
        )
    return FreshnessEvaluation(
        scope=scope,
        reference_timestamp=anchor_iso,
        age_seconds=age,
        stale_after_seconds=effective_ttl,
        freshness_status="fresh",
        is_stale=False,
        reason_fr=f"Donnée fraîche ({age}s / seuil {effective_ttl}s).",
    )


@dataclass(frozen=True, slots=True)
class SourceProlongedFailureAlert:
    source: str
    scope: str
    consecutive_failures: int
    last_error: str | None
    last_success_at: str | None
    last_run_at: str | None
    alert_level: str
    message_fr: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class SourceScopeState:
    source: str
    scope: str
    last_run_at: str | None = None
    last_success_at: str | None = None
    consecutive_failures: int = 0
    last_error: str | None = None
    last_http_status: int | None = None
    last_duration_ms: float | None = None
    last_records_count: int = 0
    freshness_status: str = "unknown"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "SourceScopeState":
        return cls(
            source=str(data.get("source") or ""),
            scope=str(data.get("scope") or "results"),
            last_run_at=data.get("last_run_at"),
            last_success_at=data.get("last_success_at"),
            consecutive_failures=int(data.get("consecutive_failures") or 0),
            last_error=data.get("last_error"),
            last_http_status=int(data["last_http_status"]) if data.get("last_http_status") is not None else None,
            last_duration_ms=float(data["last_duration_ms"]) if data.get("last_duration_ms") is not None else None,
            last_records_count=int(data.get("last_records_count") or 0),
            freshness_status=str(data.get("freshness_status") or "unknown"),
        )


class AdaptiveRefreshScheduler:
    """
    Manages adaptive collection cadence per `(source, scope)`, deduplicates redundant runs
    within cooldown windows, tracks prolonged failure streaks, and preserves clean recovery.
    """

    def __init__(
        self,
        *,
        policies: Mapping[str, CadencePolicy] | None = None,
        state_file: str | Path | None = None,
        failure_alert_threshold: int = 3,
    ) -> None:
        self.policies: dict[str, CadencePolicy] = dict(policies or DEFAULT_CADENCE_POLICIES)
        self.state_file = Path(state_file) if state_file is not None else None
        self.failure_alert_threshold = max(1, failure_alert_threshold)
        self._states: dict[tuple[str, str], SourceScopeState] = {}
        if self.state_file is not None and self.state_file.exists():
            self._load()

    def _load(self) -> None:
        if self.state_file is None or not self.state_file.exists():
            return
        try:
            raw = json.loads(self.state_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(raw, dict):
            return
        for item in raw.get("states", []):
            if isinstance(item, Mapping) and item.get("source") and item.get("scope"):
                st = SourceScopeState.from_dict(item)
                self._states[(st.source, st.scope)] = st

    def save(self) -> None:
        if self.state_file is None:
            return
        self.state_file.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "updated_at": utc_now_iso(),
            "states": [
                st.to_dict()
                for _, st in sorted(self._states.items(), key=lambda kv: kv[0])
            ],
        }
        self.state_file.write_text(
            json.dumps(payload, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def get_policy(self, scope: str) -> CadencePolicy:
        return self.policies.get(scope, DEFAULT_CADENCE_POLICIES["results"])

    def get_state(self, source: str, scope: str) -> SourceScopeState:
        key = (source, scope)
        if key not in self._states:
            self._states[key] = SourceScopeState(source=source, scope=scope)
        return self._states[key]

    @staticmethod
    def is_matchday_window(
        match_kickoffs: Sequence[str | None] = (),
        *,
        now: str | datetime | None = None,
        window_hours_before: int = 2,
        window_hours_after: int = 6,
    ) -> bool:
        now_dt = (
            now.astimezone(timezone.utc)
            if isinstance(now, datetime)
            else parse_iso_utc(now) or datetime.now(timezone.utc)
        )
        for raw_ko in match_kickoffs:
            ko_dt = parse_iso_utc(raw_ko)
            if ko_dt is None:
                continue
            if (ko_dt - timedelta(hours=window_hours_before)) <= now_dt <= (ko_dt + timedelta(hours=window_hours_after)):
                return True
        return False

    def should_run_scope(
        self,
        source: str,
        scope: str,
        *,
        now: str | datetime | None = None,
        matchday_active: bool = False,
        force: bool = False,
    ) -> tuple[bool, str, str | None]:
        policy = self.get_policy(scope)
        if not policy.enabled:
            return False, policy.note_fr or "Scope désactivé sans source temps réel.", None

        if force:
            return True, "Exécution forcée demandée.", None

        interval = policy.interval_for(matchday_active=matchday_active)
        if interval is None:
            return False, "Intervalle non défini pour ce scope.", None

        now_dt = (
            now.astimezone(timezone.utc)
            if isinstance(now, datetime)
            else parse_iso_utc(now) or datetime.now(timezone.utc)
        )
        st = self.get_state(source, scope)
        last_dt = parse_iso_utc(st.last_run_at)
        if last_dt is None:
            return True, "Aucune exécution précédente enregistrée.", format_iso_utc(now_dt)

        next_due = last_dt + timedelta(seconds=interval)
        if now_dt >= next_due:
            return True, f"Fenêtre échue ({interval}s).", format_iso_utc(next_due)

        remaining = int((next_due - now_dt).total_seconds())
        return (
            False,
            f"Déduplication cadence active : prochaine exécution dans {remaining}s.",
            format_iso_utc(next_due),
        )

    def record_success(
        self,
        source: str,
        scope: str,
        *,
        now: str | datetime | None = None,
        records_count: int = 0,
        http_status: int | None = None,
        duration_ms: float | None = None,
        freshness_status: str = "fresh",
    ) -> SourceScopeState:
        now_dt = (
            now.astimezone(timezone.utc)
            if isinstance(now, datetime)
            else parse_iso_utc(now) or datetime.now(timezone.utc)
        )
        now_iso = format_iso_utc(now_dt)
        st = self.get_state(source, scope)
        st.last_run_at = now_iso
        st.last_success_at = now_iso
        st.consecutive_failures = 0
        st.last_error = None
        st.last_http_status = http_status
        st.last_duration_ms = round(duration_ms, 1) if duration_ms is not None else None
        st.last_records_count = records_count
        st.freshness_status = freshness_status
        self.save()
        return st

    def record_failure(
        self,
        source: str,
        scope: str,
        error_message: str,
        *,
        now: str | datetime | None = None,
        http_status: int | None = None,
        duration_ms: float | None = None,
    ) -> SourceScopeState:
        now_dt = (
            now.astimezone(timezone.utc)
            if isinstance(now, datetime)
            else parse_iso_utc(now) or datetime.now(timezone.utc)
        )
        now_iso = format_iso_utc(now_dt)
        st = self.get_state(source, scope)
        st.last_run_at = now_iso
        # Never overwrite last_success_at on failure
        st.consecutive_failures += 1
        st.last_error = error_message[:300]
        if http_status is not None:
            st.last_http_status = http_status
        if duration_ms is not None:
            st.last_duration_ms = round(duration_ms, 1)
        eval_res = evaluate_record_freshness(
            fetched_at=st.last_success_at,
            scope=scope,
            now=now_dt,
        )
        st.freshness_status = eval_res.freshness_status
        self.save()
        return st

    def get_alerts(self) -> list[SourceProlongedFailureAlert]:
        alerts: list[SourceProlongedFailureAlert] = []
        for (source, scope), st in sorted(self._states.items(), key=lambda kv: kv[0]):
            if st.consecutive_failures >= self.failure_alert_threshold:
                level = "critical" if st.consecutive_failures >= self.failure_alert_threshold + 2 else "warning"
                alerts.append(
                    SourceProlongedFailureAlert(
                        source=source,
                        scope=scope,
                        consecutive_failures=st.consecutive_failures,
                        last_error=st.last_error,
                        last_success_at=st.last_success_at,
                        last_run_at=st.last_run_at,
                        alert_level=level,
                        message_fr=(
                            f"Source '{source}' ({scope}) en échec prolongé : "
                            f"{st.consecutive_failures} échec(s) consécutif(s)."
                        ),
                    )
                )
        return alerts

    def summarize_schedule(
        self,
        *,
        now: str | datetime | None = None,
        matchday_active: bool = False,
    ) -> dict[str, Any]:
        alerts = [a.to_dict() for a in self.get_alerts()]
        return {
            "matchday_active": matchday_active,
            "policies": {k: v.to_dict() for k, v in self.policies.items()},
            "states": [
                st.to_dict()
                for _, st in sorted(self._states.items(), key=lambda kv: kv[0])
            ],
            "alerts": alerts,
            "alerts_count": len(alerts),
        }
