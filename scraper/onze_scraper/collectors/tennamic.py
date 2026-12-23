"""Independent 10NAMIC collector (https://10namic.ci/competitions/ligue-1) for fixtures, results, and standings."""

from __future__ import annotations

from datetime import datetime
import json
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
    SeasonProvenance,
    SourcePriority,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.html_adapter import BS4NodeAdapter, parse_html
from onze_scraper.http_client import PoliteHttpClient
from onze_scraper.validation import apply_page_season_verification, extract_html_season_info


STATUS_MAP: dict[str, str] = {
    "termine": "finished",
    "terminee": "finished",
    "fin": "finished",
    "ft": "finished",
    "score final": "finished",
    "a venir": "scheduled",
    "programme": "scheduled",
    "programmee": "scheduled",
    "reporte": "postponed",
    "reportee": "postponed",
    "ajourne": "postponed",
    "ajournee": "postponed",
    "suspendu": "suspended",
    "suspendue": "suspended",
    "interrompu": "interrupted",
    "interrompue": "interrupted",
    "arrete": "interrupted",
    "arretee": "interrupted",
    "annule": "cancelled",
    "annulee": "cancelled",
    "forfait": "cancelled",
    "en direct": "live",
    "en cours": "live",
    "mi temps": "live",
    "mt": "live",
    "live": "live",
}

_INDICATOR_ARIA_KEYWORDS = (
    "retard",
    "mouvement",
    "progression",
    "classement",
    "penalit",
    "handicap",
    "evolution",
)


def _iter_dom_children(node: object) -> list[object]:
    if hasattr(node, "tag_obj"):
        return [
            BS4NodeAdapter(ch) if getattr(ch, "name", None) else str(ch)
            for ch in getattr(node.tag_obj, "children", [])
        ]
    return list(getattr(node, "children", []))


def _is_standing_indicator_span(node: object) -> bool:
    if isinstance(node, str) or getattr(node, "tag", "") != "span":
        return False
    aria = (node.get("aria-label") or "").lower()
    title = (node.get("title") or "").lower()
    if any(kw in aria or kw in title for kw in _INDICATOR_ARIA_KEYWORDS):
        return True
    # Only classify an isolated leaf span whose entire content is a signed delta badge (e.g. "-1", "+2")
    if not node.find_all("span"):
        txt = node.get_text()
        if re.fullmatch(r"(?:[▲▼↑↓]\s*)?[+\-]\d+", txt):
            return True
    return False


def extract_club_name_and_indicator(cell: object) -> tuple[str, str | None]:
    """
    Separate club display name from sibling standing indicator spans (such as
    `<span aria-label="1 match en retard">-1</span>`) at DOM level without regex-stripping
    legitimate numbers from club names.
    """
    name_parts: list[str] = []
    indicators: list[str] = []

    def _walk(node: object) -> None:
        if isinstance(node, str):
            cleaned = re.sub(r"\s+", " ", node).strip()
            if cleaned:
                name_parts.append(cleaned)
            return
        tag = getattr(node, "tag", "")
        if tag in {"script", "style", "img"}:
            return
        if _is_standing_indicator_span(node):
            ind_txt = node.get_text()
            if ind_txt:
                indicators.append(ind_txt)
            return
        for ch in _iter_dom_children(node):
            _walk(ch)

    _walk(cell)
    club_name = re.sub(r"\s+", " ", " ".join(name_parts)).strip()
    # Unescape HTML entities when BS4 is absent
    import html as html_lib

    club_name = html_lib.unescape(club_name).strip()
    indicator = " ".join(indicators).strip() or None
    return club_name, indicator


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
        detection = extract_html_season_info(response.body, url=self.competition_url)
        apply_page_season_verification(
            bundle,
            url=self.competition_url,
            requested_season=season,
            detection=detection,
            records=[*standings, *clubs, *matches],
        )
        self.apply_provenance_metadata(
            [*standings, *clubs, *matches],
            source_published_at=self.extract_source_published_at(response),
            last_verified_at=None,
        )
        bundle.standings.extend(standings)
        bundle.clubs.extend(clubs)
        bundle.matches.extend(matches)
        return bundle

    @staticmethod
    def _is_valid_kickoff_time(label: str | None) -> bool:
        if not label:
            return False
        m = re.fullmatch(r"(\d{1,2}):(\d{2})", label.strip())
        if not m:
            return False
        hh, mm = int(m.group(1)), int(m.group(2))
        return 0 <= hh <= 23 and 0 <= mm <= 59

    @staticmethod
    def _normalize_match_status(raw_status: str | None, *, kickoff_only_label: str | None = None) -> str:
        if raw_status:
            key = strip_accents_and_punct(raw_status)
            return STATUS_MAP.get(key, "unknown")
        # Only normalize empty status to 'scheduled' when the center cell is strictly a valid kickoff time (no score)
        if TennamicCollector._is_valid_kickoff_time(kickoff_only_label):
            return "scheduled"
        return "unknown"

    @staticmethod
    def _extract_rsc_match_metadata(html: str) -> dict[tuple[int | None, str, str], dict[str, str]]:
        """
        Extract verifiable ISO `kickoff_at` timestamps from embedded Next.js RSC `"matches":[...]`
        payloads when present in SSR HTML, without ever inventing missing timestamps.
        """
        meta: dict[tuple[int | None, str, str], dict[str, str]] = {}
        if '"matches":[' not in html and '\\"matches\\":[' not in html:
            return meta
        unescaped = html.replace('\\"', '"')
        decoder = json.JSONDecoder()
        for match_arr in re.finditer(r'"matches":\[', unescaped):
            try:
                arr, _ = decoder.raw_decode(unescaped, match_arr.end() - 1)
            except (json.JSONDecodeError, ValueError):
                continue
            if not isinstance(arr, list):
                continue
            for item in arr:
                if not isinstance(item, dict):
                    continue
                comp = item.get("competition")
                if isinstance(comp, dict) and comp.get("slug") and comp.get("slug") != "ligue-1":
                    continue
                home_obj = item.get("home")
                away_obj = item.get("away")
                if not isinstance(home_obj, dict) or not isinstance(away_obj, dict):
                    continue
                raw_home = str(home_obj.get("name") or "").strip()
                raw_away = str(away_obj.get("name") or "").strip()
                if not raw_home or not raw_away:
                    continue
                home_slug, _ = normalize_club_name(raw_home)
                away_slug, _ = normalize_club_name(raw_away)
                md_val = item.get("matchday")
                matchday = int(md_val) if isinstance(md_val, int) else parse_optional_int(md_val)
                raw_kickoff = item.get("kickoff_at")
                if isinstance(raw_kickoff, str) and raw_kickoff.strip():
                    candidate_dt = raw_kickoff.strip()
                    try:
                        datetime.fromisoformat(candidate_dt.replace("Z", "+00:00"))
                    except ValueError:
                        continue
                    meta[(matchday, home_slug, away_slug)] = {"kickoff_at": candidate_dt}
        return meta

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
        detection = extract_html_season_info(html, url=url)
        season_verified = (
            len(detection.found_seasons) == 1 and detection.detected_season == season
        )
        detected_season = detection.detected_season
        page_season_status = (
            detection.verification_status
            if detected_season == season
            else ("conflicting" if detection.found_seasons else "unknown")
        )
        page_season_prov = SeasonProvenance(
            normalized_season=detected_season,
            source=self.source_name,
            evidence=(detection.evidence[0].get("source") if detection.evidence else "no_season_metadata"),
            confidence=detection.confidence,
            verification_status=page_season_status,
        ).to_dict()
        rsc_match_meta = self._extract_rsc_match_metadata(html)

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
                raw_club, standing_indicator = extract_club_name_and_indicator(cells[1])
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
                        standing_indicator=standing_indicator,
                        validation_status=ValidationStatus.PENDING,
                        raw_snapshot_hash=snapshot_hash,
                        season_verified=season_verified,
                        detected_season=detected_season,
                        season_status=page_season_status,
                        season_provenance=page_season_prov,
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
                        season_verified=season_verified,
                        detected_season=detected_season,
                        season_status=page_season_status,
                        season_provenance=page_season_prov,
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
        found_matchday_sections = 0
        for section in sections:
            aria = (section.get("aria-labelledby") or "").strip()
            # Never parse an outer wrapper <section> that encloses child matchday sections
            nested_matchday_sections = [
                sub for sub in section.find_all("section")
                if sub is not section and (sub.get("aria-labelledby") or "").startswith("journee-")
            ]
            if nested_matchday_sections and not aria.startswith("journee-"):
                continue

            heading = section.find("h3")
            heading_text = heading.get_text() if heading else aria
            if not aria.startswith("journee-") and "journee" not in strip_accents_and_punct(heading_text):
                continue

            found_matchday_sections += 1
            aria_md = re.match(r"^journee-(\d+)$", aria)
            md_match = aria_md or re.search(r"(\d+)", heading_text)
            matchday = int(md_match.group(1)) if md_match else None

            for li in section.find_all("li"):
                direct_children = [
                    ch for ch in getattr(li, "children", []) if not isinstance(ch, str)
                ]
                if not direct_children and hasattr(li, "tag_obj"):
                    direct_children = [
                        BS4NodeAdapter(ch)
                        for ch in getattr(li.tag_obj, "find_all", lambda *a, **k: [])("span", recursive=False)
                    ]

                if len(direct_children) < 3:
                    continue

                raw_home, _ = extract_club_name_and_indicator(direct_children[0])
                center_node = direct_children[1]
                raw_away, _ = extract_club_name_and_indicator(direct_children[2])
                if not raw_home or not raw_away:
                    continue

                home_slug, home_name = normalize_club_name(raw_home)
                away_slug, away_name = normalize_club_name(raw_away)

                center_spans = center_node.find_all("span")
                center_primary = center_spans[0].get_text() if center_spans else center_node.get_text()
                raw_status = center_spans[1].get_text() if len(center_spans) > 1 else ""

                home_score: int | None = None
                away_score: int | None = None
                kickoff_time_label: str | None = None

                is_pure_kickoff_time = self._is_valid_kickoff_time(center_primary)
                status = self._normalize_match_status(
                    raw_status,
                    kickoff_only_label=center_primary if is_pure_kickoff_time else None,
                )

                score_match = re.fullmatch(r"(\d+)\s*[-–:]\s*(\d+)", center_primary)
                if score_match and (":" not in center_primary or status in {"finished", "live", "interrupted"}):
                    if ":" in center_primary and not re.search(r"\s+:\s+", center_primary):
                        kickoff_time_label = center_primary
                    else:
                        home_score = int(score_match.group(1))
                        away_score = int(score_match.group(2))
                elif is_pure_kickoff_time:
                    kickoff_time_label = center_primary.strip()
                elif center_primary and center_primary not in {"-", "—"}:
                    kickoff_time_label = center_primary

                rsc_info = rsc_match_meta.get((matchday, home_slug, away_slug), {})
                kickoff_at = rsc_info.get("kickoff_at")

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
                if kickoff_at is not None:
                    payload["kickoff_at"] = kickoff_at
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
                        kickoff_time_label=kickoff_time_label,
                        dedupe_key=dedupe_key,
                        payload_hash=compute_payload_hash(payload),
                        validation_status=ValidationStatus.PENDING,
                        raw_snapshot_hash=snapshot_hash,
                        season_verified=season_verified,
                        detected_season=detected_season,
                        season_status=detection.verification_status if detected_season == season else ("conflicting" if detection.found_seasons else "unknown"),
                        season_provenance=SeasonProvenance(
                            normalized_season=detected_season,
                            source=self.source_name,
                            evidence=(detection.evidence[0].get("source") if detection.evidence else "no_season_metadata"),
                            confidence=detection.confidence,
                            verification_status=detection.verification_status,
                        ).to_dict(),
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
                            season_verified=season_verified,
                            detected_season=detected_season,
                            season_status=page_season_status,
                            season_provenance=page_season_prov,
                        )

        if found_matchday_sections == 0 and errors_out is not None:
            errors_out.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=url,
                    stage="parse",
                    error_type="MatchesSectionMissing",
                    error_message="No Ligue 1 matchday sections found on 10NAMIC page",
                )
            )

        return standings, list(clubs_by_slug.values()), matches
