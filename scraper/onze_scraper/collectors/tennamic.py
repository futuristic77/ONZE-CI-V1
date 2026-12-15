"""Independent 10NAMIC collector (https://10namic.ci/competitions/ligue-1) for fixtures, results, and standings."""

from __future__ import annotations

import re

from onze_scraper.canonical import (
    compute_payload_hash,
    make_club_dedupe_key,
    make_match_dedupe_key,
    make_standing_dedupe_key,
    normalize_club_name,
    parse_optional_int,
    strip_accents_and_punct,
)
from onze_scraper.collectors.base import BaseCollector
from onze_scraper.contracts import (
    ClubRecord,
    CollectionBundle,
    ErrorLogRecord,
    MatchRecord,
    SourcePriority,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.html_adapter import parse_html
from onze_scraper.http_client import PoliteHttpClient


STATUS_MAP: dict[str, str] = {
    "termine": "finished",
    "terminee": "finished",
    "ft": "finished",
    "score final": "finished",
    "a venir": "scheduled",
    "programme": "scheduled",
    "reporte": "postponed",
    "reportee": "postponed",
    "suspendu": "suspended",
    "annule": "cancelled",
    "en direct": "live",
    "live": "live",
}


class TennamicCollector(BaseCollector):
    """Collects Ligue 1 results, calendar/fixtures, and standings from 10NAMIC SSR HTML."""

    source_name = "10namic"
    provider_mode = "scraper"
    priority = SourcePriority.LEAGUE_COMPETITION_HUB

    def __init__(
        self,
        http_client: PoliteHttpClient | None = None,
        *,
        competition_url: str = "https://10namic.ci/competitions/ligue-1",
    ) -> None:
        super().__init__(http_client=http_client)
        self.competition_url = competition_url

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)

        response, snapshot = self.fetch_and_snapshot(bundle, self.competition_url)
        if response is None or snapshot is None:
            return bundle

        standings, clubs, matches = self.parse_competition_html(
            response.body,
            url=self.competition_url,
            season=season,
            snapshot_hash=snapshot.content_hash,
            errors_out=bundle.errors,
        )
        bundle.standings.extend(standings)
        bundle.clubs.extend(clubs)
        bundle.matches.extend(matches)
        return bundle

    @staticmethod
    def _normalize_match_status(raw_status: str | None) -> str:
        if not raw_status:
            return "unknown"
        key = strip_accents_and_punct(raw_status)
        return STATUS_MAP.get(key, "unknown")

    def parse_competition_html(
        self,
        html: str,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> tuple[list[StandingRecord], list[ClubRecord], list[MatchRecord]]:
        doc = parse_html(html)
        standings: list[StandingRecord] = []
        clubs_by_slug: dict[str, ClubRecord] = {}
        matches: list[MatchRecord] = []

        # 1. Standings table
        tables = doc.find_all("table")
        if tables:
            for row in tables[0].find_all("tr"):
                cells = row.find_all("td")
                if len(cells) < 10:
                    continue
                rank = parse_optional_int(cells[0].get_text())
                raw_club = cells[1].get_text()
                if not raw_club:
                    continue
                club_slug, canonical_name = normalize_club_name(raw_club)
                played = parse_optional_int(cells[2].get_text())
                won = parse_optional_int(cells[3].get_text())
                drawn = parse_optional_int(cells[4].get_text())
                lost = parse_optional_int(cells[5].get_text())
                goals_for = parse_optional_int(cells[6].get_text())
                goals_against = parse_optional_int(cells[7].get_text())
                goal_diff = parse_optional_int(cells[8].get_text())
                points = parse_optional_int(cells[9].get_text())

                payload = {
                    "club_slug": club_slug,
                    "rank": rank,
                    "played": played,
                    "won": won,
                    "drawn": drawn,
                    "lost": lost,
                    "goals_for": goals_for,
                    "goals_against": goals_against,
                    "goal_diff": goal_diff,
                    "points": points,
                }
                standings.append(
                    StandingRecord(
                        source=self.source_name,
                        url=url,
                        season=season,
                        club_slug=club_slug,
                        club_name=canonical_name,
                        dedupe_key=make_standing_dedupe_key(season, club_slug),
                        payload_hash=compute_payload_hash(payload),
                        rank=rank,
                        played=played,
                        won=won,
                        drawn=drawn,
                        lost=lost,
                        goals_for=goals_for,
                        goals_against=goals_against,
                        goal_diff=goal_diff,
                        points=points,
                        validation_status=ValidationStatus.PENDING,
                        raw_snapshot_hash=snapshot_hash,
                    )
                )
                if club_slug not in clubs_by_slug:
                    clubs_by_slug[club_slug] = ClubRecord(
                        source=self.source_name,
                        url=url,
                        season=season,
                        canonical_slug=club_slug,
                        name=canonical_name,
                        dedupe_key=make_club_dedupe_key(season, club_slug),
                        payload_hash=compute_payload_hash({"canonical_slug": club_slug, "name": canonical_name}),
                        validation_status=ValidationStatus.PENDING,
                        raw_snapshot_hash=snapshot_hash,
                    )
        elif errors_out is not None:
            errors_out.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=url,
                    stage="parse",
                    error_type="StandingsTableMissing",
                    error_message="No standings table found on 10NAMIC Ligue 1 page",
                )
            )

        # 2. Fixtures & Results sections (`<section aria-labelledby="journee-...">`)
        sections = doc.find_all("section")
        for section in sections:
            aria = section.get("aria-labelledby") or ""
            heading = section.find("h3")
            heading_text = heading.get_text() if heading else aria
            md_match = re.search(r"(\d+)", heading_text)
            if not aria.startswith("journee-") and "journee" not in strip_accents_and_punct(heading_text):
                continue
            matchday = int(md_match.group(1)) if md_match else None

            for li in section.find_all("li"):
                spans = [s for s in li.find_all("span") if s.get_text()]
                # Outer grid has: home span, center wrapper span (score/time + status), away span
                # Let's safely inspect direct/structural elements:
                direct_children = [
                    ch for ch in getattr(li, "children", []) if not isinstance(ch, str)
                ]
                # Fallback if BS4NodeAdapter is used:
                if not direct_children and hasattr(li, "tag_obj"):
                    from onze_scraper.html_adapter import BS4NodeAdapter

                    direct_children = [
                        BS4NodeAdapter(ch)
                        for ch in getattr(li.tag_obj, "find_all", lambda *a, **k: [])("span", recursive=False)
                    ]

                if len(direct_children) < 3:
                    continue

                raw_home = direct_children[0].get_text()
                center_node = direct_children[1]
                raw_away = direct_children[2].get_text()
                if not raw_home or not raw_away:
                    continue

                home_slug, home_name = normalize_club_name(raw_home)
                away_slug, away_name = normalize_club_name(raw_away)

                center_spans = center_node.find_all("span")
                center_primary = center_spans[0].get_text() if center_spans else center_node.get_text()
                raw_status = center_spans[1].get_text() if len(center_spans) > 1 else ""
                status = self._normalize_match_status(raw_status)

                home_score: int | None = None
                away_score: int | None = None
                kickoff_time_label: str | None = None

                score_match = re.fullmatch(r"(\d+)\s*[-–:]\s*(\d+)", center_primary)
                if score_match and (":" not in center_primary or status == "finished" or status == "live"):
                    # Distinguish "1 - 1" from "15:30"
                    if ":" in center_primary and not re.search(r"\s+:\s+", center_primary):
                        kickoff_time_label = center_primary
                    else:
                        home_score = int(score_match.group(1))
                        away_score = int(score_match.group(2))
                elif re.fullmatch(r"\d{1,2}:\d{2}", center_primary):
                    kickoff_time_label = center_primary
                elif center_primary and center_primary not in {"-", "—"}:
                    kickoff_time_label = center_primary

                if status == "unknown":
                    if home_score is not None and away_score is not None:
                        status = "finished"
                    elif kickoff_time_label is not None:
                        status = "scheduled"

                dedupe_key = make_match_dedupe_key(season, matchday, home_slug, away_slug)
                payload = {
                    "matchday": matchday,
                    "home_club_slug": home_slug,
                    "away_club_slug": away_slug,
                    "status": status,
                    "home_score": home_score,
                    "away_score": away_score,
                    "kickoff_time_label": kickoff_time_label,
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
                        status=status,
                        home_score=home_score,
                        away_score=away_score,
                        kickoff_time_label=kickoff_time_label,
                        dedupe_key=dedupe_key,
                        payload_hash=compute_payload_hash(payload),
                        validation_status=ValidationStatus.PENDING,
                        raw_snapshot_hash=snapshot_hash,
                    )
                )

                for slug, cname in ((home_slug, home_name), (away_slug, away_name)):
                    if slug not in clubs_by_slug:
                        clubs_by_slug[slug] = ClubRecord(
                            source=self.source_name,
                            url=url,
                            season=season,
                            canonical_slug=slug,
                            name=cname,
                            dedupe_key=make_club_dedupe_key(season, slug),
                            payload_hash=compute_payload_hash({"canonical_slug": slug, "name": cname}),
                            validation_status=ValidationStatus.PENDING,
                            raw_snapshot_hash=snapshot_hash,
                        )

        return standings, list(clubs_by_slug.values()), matches
