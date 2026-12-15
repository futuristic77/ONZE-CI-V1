"""Secondary non-priority control collector for API-Football (Ligue 1 Ivoirienne)."""

from __future__ import annotations

import json
import os

from onze_scraper.canonical import (
    compute_payload_hash,
    make_match_dedupe_key,
    make_standing_dedupe_key,
    normalize_club_name,
    parse_optional_int,
)
from onze_scraper.collectors.base import BaseCollector
from onze_scraper.contracts import (
    CollectionBundle,
    ErrorLogRecord,
    MatchRecord,
    SourcePriority,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.http_client import PoliteHttpClient


class ApiFootballControlCollector(BaseCollector):
    """
    Secondary verification collector backed by API-Football.

    Marked `SourcePriority.SECONDARY_CONTROL_API` so it NEVER overrides primary
    local sources (official club sites, 10NAMIC, AFAD). Divergences are logged
    into `ingest_discrepancies` for human validation.
    """

    source_name = "api_football"
    provider_mode = "api_provider"
    priority = SourcePriority.SECONDARY_CONTROL_API

    def __init__(
        self,
        http_client: PoliteHttpClient | None = None,
        *,
        league_id: int = 386,  # Ivory Coast Ligue 1 in API-Football
        base_url: str = "https://v3.football.api-sports.io",
        api_key: str | None = None,
    ) -> None:
        super().__init__(http_client=http_client)
        self.league_id = league_id
        self.base_url = base_url.rstrip("/")
        # Never hardcode API keys; read strictly from environment unless injected in tests.
        self._api_key = api_key if api_key is not None else os.environ.get("APIFOOTBALL_API_KEY", "")

    @staticmethod
    def _season_start_year(season: str) -> int:
        digits = "".join(ch for ch in season.split("-")[0] if ch.isdigit())
        return int(digits) if digits else 2025

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)

        if not self._api_key:
            bundle.errors.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=self.base_url,
                    stage="fetch",
                    error_type="ApiKeyNotConfigured",
                    error_message="APIFOOTBALL_API_KEY not set; secondary control source skipped.",
                    retryable=False,
                )
            )
            return bundle

        year = self._season_start_year(season)
        headers = {"x-apisports-key": self._api_key}

        standings_url = f"{self.base_url}/standings?league={self.league_id}&season={year}"
        resp = self.http.fetch(
            source=self.source_name,
            url=standings_url,
            headers=headers,
            errors_out=bundle.errors,
        )
        if resp is not None:
            try:
                payload = json.loads(resp.body)
                snap = self.build_raw_snapshot(
                    source=self.source_name,
                    url=standings_url,
                    season=season,
                    response=resp,
                    raw_json=payload,
                )
                bundle.snapshots.append(snap)
                bundle.standings.extend(
                    self.parse_standings_json(
                        payload,
                        url=standings_url,
                        season=season,
                        snapshot_hash=snap.content_hash,
                    )
                )
            except Exception as exc:
                bundle.errors.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url=standings_url,
                        stage="parse",
                        error_type=type(exc).__name__,
                        error_message=str(exc),
                    )
                )

        fixtures_url = f"{self.base_url}/fixtures?league={self.league_id}&season={year}"
        f_resp = self.http.fetch(
            source=self.source_name,
            url=fixtures_url,
            headers=headers,
            errors_out=bundle.errors,
        )
        if f_resp is not None:
            try:
                payload = json.loads(f_resp.body)
                snap = self.build_raw_snapshot(
                    source=self.source_name,
                    url=fixtures_url,
                    season=season,
                    response=f_resp,
                    raw_json=payload,
                )
                bundle.snapshots.append(snap)
                bundle.matches.extend(
                    self.parse_fixtures_json(
                        payload,
                        url=fixtures_url,
                        season=season,
                        snapshot_hash=snap.content_hash,
                    )
                )
            except Exception as exc:
                bundle.errors.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url=fixtures_url,
                        stage="parse",
                        error_type=type(exc).__name__,
                        error_message=str(exc),
                    )
                )

        return bundle

    def parse_standings_json(
        self,
        payload: dict,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
    ) -> list[StandingRecord]:
        records: list[StandingRecord] = []
        response_items = payload.get("response") or []
        for entry in response_items:
            league = entry.get("league") or {}
            for group in league.get("standings") or []:
                for row in group:
                    team = row.get("team") or {}
                    raw_name = team.get("name")
                    if not raw_name:
                        continue
                    club_slug, club_name = normalize_club_name(raw_name)
                    all_stats = row.get("all") or {}
                    goals = all_stats.get("goals") or {}
                    rec_payload = {
                        "club_slug": club_slug,
                        "rank": parse_optional_int(row.get("rank")),
                        "played": parse_optional_int(all_stats.get("played")),
                        "won": parse_optional_int(all_stats.get("win")),
                        "drawn": parse_optional_int(all_stats.get("draw")),
                        "lost": parse_optional_int(all_stats.get("lose")),
                        "goals_for": parse_optional_int(goals.get("for")),
                        "goals_against": parse_optional_int(goals.get("against")),
                        "goal_diff": parse_optional_int(row.get("goalsDiff")),
                        "points": parse_optional_int(row.get("points")),
                    }
                    records.append(
                        StandingRecord(
                            source=self.source_name,
                            url=url,
                            season=season,
                            club_slug=club_slug,
                            club_name=club_name,
                            dedupe_key=make_standing_dedupe_key(season, club_slug),
                            payload_hash=compute_payload_hash(rec_payload),
                            rank=rec_payload["rank"],
                            played=rec_payload["played"],
                            won=rec_payload["won"],
                            drawn=rec_payload["drawn"],
                            lost=rec_payload["lost"],
                            goals_for=rec_payload["goals_for"],
                            goals_against=rec_payload["goals_against"],
                            goal_diff=rec_payload["goal_diff"],
                            points=rec_payload["points"],
                            validation_status=ValidationStatus.PENDING,
                            raw_snapshot_hash=snapshot_hash,
                        )
                    )
        return records

    def parse_fixtures_json(
        self,
        payload: dict,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
    ) -> list[MatchRecord]:
        matches: list[MatchRecord] = []
        status_map = {
            "FT": "finished",
            "AET": "finished",
            "PEN": "finished",
            "NS": "scheduled",
            "TBD": "scheduled",
            "PST": "postponed",
            "SUSP": "suspended",
            "CANC": "cancelled",
            "1H": "live",
            "2H": "live",
            "HT": "live",
        }
        for item in payload.get("response") or []:
            fixture = item.get("fixture") or {}
            league = item.get("league") or {}
            teams = item.get("teams") or {}
            goals = item.get("goals") or {}
            home_raw = (teams.get("home") or {}).get("name")
            away_raw = (teams.get("away") or {}).get("name")
            if not home_raw or not away_raw:
                continue
            home_slug, home_name = normalize_club_name(home_raw)
            away_slug, away_name = normalize_club_name(away_raw)

            round_str = str(league.get("round") or "")
            matchday = parse_optional_int("".join(c for c in round_str if c.isdigit())) if any(c.isdigit() for c in round_str) else None
            short_status = ((fixture.get("status") or {}).get("short") or "").upper()
            status = status_map.get(short_status, "unknown")
            home_score = parse_optional_int(goals.get("home"))
            away_score = parse_optional_int(goals.get("away"))
            kickoff_at = fixture.get("date")
            venue = (fixture.get("venue") or {}).get("name")

            rec_payload = {
                "matchday": matchday,
                "home_club_slug": home_slug,
                "away_club_slug": away_slug,
                "status": status,
                "home_score": home_score,
                "away_score": away_score,
                "kickoff_at": kickoff_at,
                "venue": venue,
            }
            matches.append(
                MatchRecord(
                    source=self.source_name,
                    url=url,
                    season=season,
                    matchday=matchday,
                    home_club_slug=home_slug,
                    home_club_name=home_name,
                    away_club_slug=away_slug,
                    away_club_name=away_name,
                    kickoff_at=kickoff_at,
                    status=status,
                    home_score=home_score,
                    away_score=away_score,
                    venue=venue,
                    dedupe_key=make_match_dedupe_key(season, matchday, home_slug, away_slug),
                    payload_hash=compute_payload_hash(rec_payload),
                    validation_status=ValidationStatus.PENDING,
                    raw_snapshot_hash=snapshot_hash,
                )
            )
        return matches
