"""Independent Global Sports Archive collector (public HTML only, robots.txt enforced).

Strictly collects factual public sports data (season metadata, standings, fixtures/results,
club names, and top-scorer names/counts). Never copies third-party logos or player photos
and never bypasses technical protections or rate limits.
"""

from __future__ import annotations

from datetime import datetime, timezone
import html as html_lib
import json
import re
from typing import Any

from onze_scraper.canonical import (
    compute_payload_hash,
    make_club_dedupe_key,
    make_match_dedupe_key,
    make_player_dedupe_key,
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
    PlayerRecord,
    SeasonProvenance,
    SourcePriority,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.http_client import PoliteHttpClient

DEFAULT_GSA_COMPETITION_URL = (
    "https://globalsportsarchive.com/en/soccer/competition/lonaci-ligue-1-2026-2027/81742"
)

_LD_JSON_RE = re.compile(
    r'<script[^>]+type\s*=\s*["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
_STANDING_ROW_SPLIT_RE = re.compile(
    r'<div[^>]+class="[^"]*gsa-comp-table__row(?:\s+[^"]*)?"[^>]*>',
    re.IGNORECASE,
)
_MATCH_ROW_RE = re.compile(
    r'<(?:a|div)[^>]+class="[^"]*gsa-match-row\b[^"]*"[^>]*data-match_id="(\d+)"[^>]*>(.*?)(?=</(?:a|div)>\s*(?:<(?:a|div)[^>]+class="[^"]*gsa-match-row\b|</div>\s*</div>\s*<div|\Z))',
    re.IGNORECASE | re.DOTALL,
)
_MATCH_DATE_RE = re.compile(r'class="[^"]*gsa-match-row__date[^"]*"[^>]*>(.*?)</p>', re.IGNORECASE | re.DOTALL)
_TEAM_A_NAME_RE = re.compile(
    r'gsa-match-row__team--a[^>]*>.*?gsa-match-row__name--full[^>]*>(.*?)</span>',
    re.IGNORECASE | re.DOTALL,
)
_TEAM_B_NAME_RE = re.compile(
    r'gsa-match-row__team--b[^>]*>.*?gsa-match-row__name--full[^>]*>(.*?)</span>',
    re.IGNORECASE | re.DOTALL,
)
_SCORE_BLOCK_RE = re.compile(r'gsa-match-row__score[^>]*>(.*?)gsa-match-row__team--b', re.IGNORECASE | re.DOTALL)
_SCORE_NUM_RE = re.compile(r'>\s*(\d{1,2})\s*<')
_TEAM_LINK_RE = re.compile(
    r'<a[^>]+href="([^"]*/en/soccer/team/[^"]+)"[^>]*class="[^"]*gsa-comp-table__row-team[^"]*"[^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
_RANK_RE = re.compile(r'gsa-comp-table__row-ranking[^>]*>\s*(\d+)\s*<', re.IGNORECASE)
_STAT_RE_TEMPLATE = r'gsa-comp-table__stat-{field}[^>]*>\s*(-?\d+)\s*<'
_DATA_CURRENT_RE = re.compile(r'data-current="\d+_(\d+)"', re.IGNORECASE)
_DATA_WEEKS_RE = re.compile(r'data-weeks="([^"]+)"', re.IGNORECASE)
_TOP_PLAYERS_SECTION_RE = re.compile(
    r'data-section-id="gsa-goals"[^>]*>(.*?)(?=data-section-id="|\Z)',
    re.IGNORECASE | re.DOTALL,
)
_TOP_PLAYER_BODY_RE = re.compile(
    r'class="[^"]*gsa-match-competition-top-players__content-table__body(?:\s+[^"]*)?"[^>]*>(.*?)(?=class="[^"]*gsa-match-competition-top-players__content-table__body(?:\s+[^"]*)?"|\Z)',
    re.IGNORECASE | re.DOTALL,
)
_TOP_PLAYER_NAME_RE = re.compile(
    r'gsa-match-competition-top-players__content-table__body-player"[^>]*>\s*<a[^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
_TOP_PLAYER_CLUB_ALT_RE = re.compile(
    r'gsa-match-competition-top-players__content-table__body-team-logo[^>]*alt="logo of ([^"]+)"',
    re.IGNORECASE,
)
_TOP_PLAYER_LINK_RE = re.compile(
    r'gsa-match-competition-top-players__content-table__body-player"[^>]*>\s*<a[^>]+href="([^"]+)"',
    re.IGNORECASE | re.DOTALL,
)
_TOP_PLAYER_GOALS_RE = re.compile(
    r'gsa-match-competition-top-players__content-table__body-item[^>]*>\s*(\d+)\s*<',
    re.IGNORECASE,
)
_TAG_RE = re.compile(r"<[^>]+>")


def _clean_text(raw: str | None) -> str:
    if not raw:
        return ""
    text = html_lib.unescape(_TAG_RE.sub(" ", raw))
    text = text.replace("\xa0", " ")
    text = re.sub(r"\([A-Z]\)", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _parse_gsa_date(raw_date: str) -> str | None:
    cleaned = _clean_text(raw_date)
    m = re.search(r"\b(\d{2})\.(\d{2})\.(\d{4})\b", cleaned)
    if not m:
        return None
    day, month, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        dt = datetime(year, month, day, tzinfo=timezone.utc)
        return dt.strftime("%Y-%m-%dT00:00:00Z")
    except ValueError:
        return None


def _extract_ld_json_season(page_html: str) -> tuple[str | None, dict[str, Any] | None]:
    for match in _LD_JSON_RE.finditer(page_html):
        raw_json = match.group(1).strip()
        try:
            parsed = json.loads(raw_json)
        except json.JSONDecodeError:
            continue
        items = parsed if isinstance(parsed, list) else [parsed]
        for obj in items:
            if not isinstance(obj, dict):
                continue
            start_date = str(obj.get("startDate") or "")
            end_date = str(obj.get("endDate") or "")
            name = str(obj.get("name") or "")
            if len(start_date) >= 4 and len(end_date) >= 4:
                sy, ey = start_date[:4], end_date[:4]
                if sy.isdigit() and ey.isdigit() and int(ey) == int(sy) + 1:
                    return f"{sy}-{ey}", {
                        "name": name,
                        "start_date": start_date,
                        "end_date": end_date,
                        "url": obj.get("url"),
                    }
    title_match = re.search(r"<title[^>]*>(.*?)</title>", page_html, re.IGNORECASE | re.DOTALL)
    title_text = _clean_text(title_match.group(1)) if title_match else ""
    season_match = re.search(r"\b(20\d{2})[/-](20\d{2})\b", title_text)
    if season_match:
        return f"{season_match.group(1)}-{season_match.group(2)}", {"name": title_text}
    return None, None


class GsaCollector(BaseCollector):
    """Polite public-HTML collector for Global Sports Archive (LONACI Ligue 1)."""

    source_name = "gsa"
    provider_mode = "scraper"
    priority = SourcePriority.LEAGUE_COMPETITION_HUB

    def __init__(
        self,
        http_client: PoliteHttpClient | None = None,
        *,
        competition_url: str = DEFAULT_GSA_COMPETITION_URL,
    ) -> None:
        super().__init__(http_client=http_client)
        self.competition_url = competition_url

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(
            source=self.source_name,
            season=season,
            provider_mode=self.provider_mode,
        )
        response, snapshot = self.fetch_and_snapshot(bundle, self.competition_url)
        if response is None or snapshot is None:
            bundle.season_verification_status = "unknown"
            bundle.season_governance_status = "unverified"
            return bundle

        html_body = response.body or ""
        source_published_at = self.extract_source_published_at(response)
        detected_season, season_meta = _extract_ld_json_season(html_body)
        if detected_season == season:
            season_verified = True
            season_status = "verified"
            bundle.season_verification_status = "verified"
            bundle.season_governance_status = "verified"
            evidence = f"JSON-LD/title Global Sports Archive confirmed {detected_season}"
        elif detected_season and detected_season != season:
            season_verified = False
            season_status = "conflicting"
            bundle.season_verification_status = "contradictory"
            bundle.season_governance_status = "conflicting"
            evidence = f"Page reports season {detected_season}, requested {season}"
            bundle.errors.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=self.competition_url,
                    stage="parse",
                    error_type="SeasonMismatchQuarantine",
                    error_message=evidence,
                )
            )
        else:
            season_verified = False
            season_status = "unknown"
            bundle.season_verification_status = "unknown"
            bundle.season_governance_status = "unverified"
            evidence = "Season metadata missing from GSA public HTML"
            bundle.errors.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=self.competition_url,
                    stage="parse",
                    error_type="SeasonUnverified",
                    error_message=evidence,
                )
            )

        provenance = SeasonProvenance(
            normalized_season=detected_season,
            source=self.source_name,
            evidence=evidence,
            confidence=0.95 if season_verified else (0.1 if season_status == "conflicting" else 0.0),
            verification_status=season_status,
        ).to_dict()

        seen_clubs: set[str] = set()
        self._parse_standings_and_clubs(
            html_body,
            bundle,
            snapshot.content_hash,
            season_verified=season_verified,
            detected_season=detected_season,
            season_status=season_status,
            provenance=provenance,
            seen_clubs=seen_clubs,
        )
        self._parse_matches(
            html_body,
            bundle,
            snapshot.content_hash,
            season_verified=season_verified,
            detected_season=detected_season,
            season_status=season_status,
            provenance=provenance,
            seen_clubs=seen_clubs,
        )
        self._parse_top_scorers(
            html_body,
            bundle,
            snapshot.content_hash,
            season_verified=season_verified,
            detected_season=detected_season,
            season_status=season_status,
            provenance=provenance,
        )

        # Detect DOM structure drift transparently
        if not bundle.standings and not bundle.matches:
            bundle.errors.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=self.competition_url,
                    stage="parse",
                    error_type="GsaStructureChanged",
                    error_message="No standings or match rows found in Global Sports Archive public HTML.",
                    context={"season_meta": season_meta or {}},
                )
            )

        all_records = [*bundle.clubs, *bundle.players, *bundle.matches, *bundle.standings]
        self.apply_provenance_metadata(
            all_records,
            source_published_at=source_published_at,
            last_verified_at=snapshot.collected_at if season_verified else None,
        )
        return bundle

    def _parse_standings_and_clubs(
        self,
        html_body: str,
        bundle: CollectionBundle,
        snap_hash: str,
        *,
        season_verified: bool,
        detected_season: str | None,
        season_status: str,
        provenance: dict[str, Any],
        seen_clubs: set[str],
    ) -> None:
        parts = _STANDING_ROW_SPLIT_RE.split(html_body)
        if len(parts) < 2:
            return
        for chunk in parts[1:]:
            row_html = chunk[:3500]
            rank_m = _RANK_RE.search(row_html)
            team_m = _TEAM_LINK_RE.search(row_html)
            if not rank_m or not team_m:
                continue
            rank = parse_optional_int(rank_m.group(1))
            club_href = html_lib.unescape(team_m.group(1).strip())
            team_inner = team_m.group(2)
            full_div = re.search(r'gsa-d-sm-md-none[^>]*>(.*?)</div>', team_inner, re.IGNORECASE | re.DOTALL)
            short_div = re.search(r'gsa-d-sm-md-block[^>]*>(.*?)</div>', team_inner, re.IGNORECASE | re.DOTALL)
            club_name = _clean_text(full_div.group(1) if full_div else team_inner)
            short_name = _clean_text(short_div.group(1)) if short_div else None
            if not club_name or rank is None:
                continue

            def _stat(name: str) -> int | None:
                m = re.search(_STAT_RE_TEMPLATE.format(field=name), row_html, re.IGNORECASE)
                return parse_optional_int(m.group(1)) if m else None

            played = _stat("matches_total")
            won = _stat("matches_won")
            drawn = _stat("matches_draw")
            lost = _stat("matches_lost")
            goals_for = _stat("score_for")
            goals_against = _stat("score_against")
            goal_diff = _stat("score_difference")
            points = _stat("points")
            if None in {played, won, drawn, lost, goals_for, goals_against, points}:
                continue

            slug, canonical_name = normalize_club_name(club_name)
            if not slug:
                continue
            if slug not in seen_clubs:
                seen_clubs.add(slug)
                # Intentionally omit external logo URLs (no unauthorized image reuse).
                club_dedupe = make_club_dedupe_key(bundle.season, slug)
                bundle.clubs.append(
                    ClubRecord(
                        source=self.source_name,
                        url=club_href if club_href.startswith("http") else self.competition_url,
                        season=bundle.season,
                        canonical_slug=slug,
                        name=canonical_name or club_name,
                        short_name=short_name or None,
                        crest_url=None,
                        dedupe_key=club_dedupe,
                        payload_hash=compute_payload_hash(
                            {"slug": slug, "name": canonical_name or club_name, "season": bundle.season}
                        ),
                        raw_snapshot_hash=snap_hash,
                        validation_status=(
                            ValidationStatus.REJECTED if season_status == "conflicting" else ValidationStatus.PENDING
                        ),
                        season_verified=season_verified,
                        detected_season=detected_season,
                        season_status=season_status,
                        season_provenance=provenance,
                        quarantine_reason=(
                            f"Season mismatch: {detected_season} vs {bundle.season}"
                            if season_status == "conflicting"
                            else None
                        ),
                    )
                )

            st_dedupe = make_standing_dedupe_key(bundle.season, slug)
            bundle.standings.append(
                StandingRecord(
                    source=self.source_name,
                    url=self.competition_url,
                    season=bundle.season,
                    club_slug=slug,
                    club_name=club_name,
                    dedupe_key=st_dedupe,
                    payload_hash=compute_payload_hash(
                        {
                            "season": bundle.season,
                            "club_slug": slug,
                            "rank": rank,
                            "played": played,
                            "won": won,
                            "drawn": drawn,
                            "lost": lost,
                            "gf": goals_for,
                            "ga": goals_against,
                            "pts": points,
                        }
                    ),
                    rank=rank,
                    played=played or 0,
                    won=won or 0,
                    drawn=drawn or 0,
                    lost=lost or 0,
                    goals_for=goals_for or 0,
                    goals_against=goals_against or 0,
                    goal_diff=(goal_diff if goal_diff is not None else ((goals_for or 0) - (goals_against or 0))),
                    points=points or 0,
                    raw_snapshot_hash=snap_hash,
                    validation_status=(
                        ValidationStatus.REJECTED if season_status == "conflicting" else ValidationStatus.PENDING
                    ),
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=season_status,
                    season_provenance=provenance,
                    quarantine_reason=(
                        f"Season mismatch: {detected_season} vs {bundle.season}"
                        if season_status == "conflicting"
                        else None
                    ),
                )
            )

    def _parse_matches(
        self,
        html_body: str,
        bundle: CollectionBundle,
        snap_hash: str,
        *,
        season_verified: bool,
        detected_season: str | None,
        season_status: str,
        provenance: dict[str, Any],
        seen_clubs: set[str],
    ) -> None:
        current_md_match = _DATA_CURRENT_RE.search(html_body)
        current_matchday = parse_optional_int(current_md_match.group(1)) if current_md_match else None

        # Match rows inside the rendered gameweek block
        row_starts = list(re.finditer(r'class="[^"]*gsa-match-row\b[^"]*"[^>]*data-match_id="(\d+)"', html_body, re.IGNORECASE))
        for i, m_start in enumerate(row_starts):
            start_pos = m_start.start()
            end_pos = row_starts[i + 1].start() if i + 1 < len(row_starts) else min(len(html_body), start_pos + 3200)
            row_html = html_body[start_pos:min(end_pos, start_pos + 3200)]
            home_m = _TEAM_A_NAME_RE.search(row_html)
            away_m = _TEAM_B_NAME_RE.search(row_html)
            if not home_m or not away_m:
                continue
            home_name = _clean_text(home_m.group(1))
            away_name = _clean_text(away_m.group(1))
            if not home_name or not away_name:
                continue

            date_m = _MATCH_DATE_RE.search(row_html)
            kickoff_at = _parse_gsa_date(date_m.group(1)) if date_m else None

            score_m = _SCORE_BLOCK_RE.search(row_html)
            home_score: int | None = None
            away_score: int | None = None
            status = "scheduled"
            if score_m:
                score_html = score_m.group(1)
                nums = _SCORE_NUM_RE.findall(score_html)
                if "gsa-match-played" in score_html and len(nums) >= 2:
                    home_score = int(nums[0])
                    away_score = int(nums[1])
                    status = "finished"
                elif re.search(r"postp|susp|canc", score_html, re.IGNORECASE):
                    status = "postponed"
                elif re.search(r"vs|:", score_html, re.IGNORECASE):
                    status = "scheduled"

            home_slug, _ = normalize_club_name(home_name)
            away_slug, _ = normalize_club_name(away_name)
            if not home_slug or not away_slug:
                continue

            dedupe_key = make_match_dedupe_key(bundle.season, current_matchday, home_slug, away_slug)
            href_m = re.search(r'href="([^"]*/en/soccer/match/[^"]+)"', html_body[max(0, start_pos - 220):start_pos + 200])
            match_url = html_lib.unescape(href_m.group(1)) if href_m else self.competition_url
            if match_url.startswith("/"):
                match_url = f"https://globalsportsarchive.com{match_url}"

            bundle.matches.append(
                MatchRecord(
                    source=self.source_name,
                    url=match_url,
                    season=bundle.season,
                    matchday=current_matchday,
                    home_club_slug=home_slug,
                    home_club_name=home_name,
                    away_club_slug=away_slug,
                    away_club_name=away_name,
                    dedupe_key=dedupe_key,
                    payload_hash=compute_payload_hash(
                        {
                            "season": bundle.season,
                            "matchday": current_matchday,
                            "home": home_slug,
                            "away": away_slug,
                            "hs": home_score,
                            "as": away_score,
                            "status": status,
                            "kickoff_at": kickoff_at,
                        }
                    ),
                    kickoff_at=kickoff_at,
                    status=status,
                    home_score=home_score,
                    away_score=away_score,
                    raw_snapshot_hash=snap_hash,
                    validation_status=(
                        ValidationStatus.REJECTED if season_status == "conflicting" else ValidationStatus.PENDING
                    ),
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=season_status,
                    season_provenance=provenance,
                    quarantine_reason=(
                        f"Season mismatch: {detected_season} vs {bundle.season}"
                        if season_status == "conflicting"
                        else None
                    ),
                )
            )

    def _parse_top_scorers(
        self,
        html_body: str,
        bundle: CollectionBundle,
        snap_hash: str,
        *,
        season_verified: bool,
        detected_season: str | None,
        season_status: str,
        provenance: dict[str, Any],
    ) -> None:
        sec_m = _TOP_PLAYERS_SECTION_RE.search(html_body)
        if not sec_m:
            return
        section_html = sec_m.group(1)
        for body_m in _TOP_PLAYER_BODY_RE.finditer(section_html):
            row_html = body_m.group(1)[:1800]
            name_m = _TOP_PLAYER_NAME_RE.search(row_html)
            if not name_m:
                continue
            raw_name_inner = name_m.group(1)
            full_span = re.search(
                r'gsa-d-sm-md-none[^>]*>(.*?)</(?:div|span)>',
                raw_name_inner,
                re.IGNORECASE | re.DOTALL,
            )
            full_name = _clean_text(full_span.group(1) if full_span else raw_name_inner)
            if not full_name:
                continue
            club_m = _TOP_PLAYER_CLUB_ALT_RE.search(row_html)
            club_name = _clean_text(club_m.group(1)) if club_m else ""
            if not club_name:
                continue
            club_slug, canonical_club_name = normalize_club_name(club_name)
            if not club_slug:
                continue
            goals_m = _TOP_PLAYER_GOALS_RE.search(row_html)
            goals_val = parse_optional_int(goals_m.group(1)) if goals_m else None
            link_m = _TOP_PLAYER_LINK_RE.search(row_html)
            player_url = html_lib.unescape(link_m.group(1)) if link_m else self.competition_url
            if player_url.startswith("/"):
                player_url = f"https://globalsportsarchive.com{player_url}"

            dedupe_key = make_player_dedupe_key(bundle.season, club_slug, full_name)
            # Never copy player photo URLs from third-party CDNs without rights.
            # Keep club_ownership_verified=False because GSA is a competition aggregator, not the club's official site.
            bundle.players.append(
                PlayerRecord(
                    source=self.source_name,
                    url=player_url,
                    season=bundle.season,
                    club_slug=club_slug,
                    club_name=canonical_club_name or club_name,
                    full_name=full_name,
                    dedupe_key=dedupe_key,
                    payload_hash=compute_payload_hash(
                        {
                            "season": bundle.season,
                            "club_slug": club_slug,
                            "full_name": strip_accents_and_punct(full_name),
                            "goals": goals_val,
                        }
                    ),
                    portrait_url=None,
                    club_ownership_verified=False,
                    ownership_note="Compétition tierce GSA : vérifier l'appartenance auprès du club officiel.",
                    raw_snapshot_hash=snap_hash,
                    validation_status=ValidationStatus.PENDING,
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=season_status,
                    season_provenance=provenance,
                    quarantine_reason="Vérification officielle club requise avant publication joueur.",
                )
            )
