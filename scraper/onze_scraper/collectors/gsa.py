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
    normalize_position,
    parse_optional_int,
    split_player_name,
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
    r'data-section-id="(gsa-(?:goals|assists|goal_involvements|penalty_goals))"[^>]*>(.*?)(?=data-section-id="|\Z)',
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
_TOP_PLAYER_ITEM_START_RE = re.compile(
    r'<div[^>]*class="[^"]*gsa-match-competition-top-players__content-table__body-item[^"]*"[^>]*>',
    re.IGNORECASE,
)
_SQUAD_ROW_SPLIT_RE = re.compile(
    r'<div[^>]+class="[^"]*gsa-comp-table__row(?:\s+[^"]*)?"[^>]*>',
    re.IGNORECASE,
)
_SQUAD_NO_RE = re.compile(r'gsa-comp-table__row-no[^>]*>(.*?)</div>', re.IGNORECASE | re.DOTALL)
_SQUAD_POS_RE = re.compile(r'gsa-comp-table__row-position[^>]*>(.*?)</div>', re.IGNORECASE | re.DOTALL)
_SQUAD_PLAYER_RE = re.compile(
    r'<a\s*href="([^"]*/en/soccer/athlete/[^"]+)"[^>]*class="[^"]*gsa-comp-table__row-player[^"]*"[^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
_SQUAD_NATION_RE = re.compile(
    r'gsa-comp-table__row-nation[^>]*>.*?<div[^>]*>([^<]+)</div>',
    re.IGNORECASE | re.DOTALL,
)
_SQUAD_ITEM_RE = re.compile(r'<div[^>]+class="[^"]*gsa-comp-table__row-item[^"]*"[^>]*>(.*?)</div>', re.IGNORECASE | re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")

_GSA_COUNTRY_LABELS: dict[str, str] = {
    "CIV": "Côte d’Ivoire",
    "BFA": "Burkina Faso",
    "MLI": "Mali",
    "GHA": "Ghana",
    "NGA": "Nigeria",
    "TOG": "Togo",
    "BEN": "Bénin",
    "SEN": "Sénégal",
    "GIN": "Guinée",
    "CMR": "Cameroun",
    "NIG": "Niger",
    "COD": "RD Congo",
    "CGO": "Congo",
    "GAB": "Gabon",
    "LBR": "Libéria",
    "SLE": "Sierra Leone",
    "GAM": "Gambie",
    "CTA": "Centrafrique",
    "FRA": "France",
    "MAR": "Maroc",
    "TUN": "Tunisie",
}


def _extract_competition_id(url: str) -> str | None:
    m = re.search(r"/(\d+)/?(?:[?#].*)?$", url.strip())
    return m.group(1) if m else None


def _normalize_gsa_country(code: str | None) -> str | None:
    if not code:
        return None
    cleaned = _clean_text(code).upper()
    if not cleaned or cleaned in {"-", "N/A"}:
        return None
    return _GSA_COUNTRY_LABELS.get(cleaned, cleaned)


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
        collect_squads: bool = False,
        squad_targets: list[tuple[str, str, str]] | None = None,
    ) -> None:
        super().__init__(http_client=http_client)
        self.competition_url = competition_url
        self.collect_squads = collect_squads
        self.squad_targets = squad_targets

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
        discovered_squads: list[tuple[str, str, str]] = []
        self._parse_standings_and_clubs(
            html_body,
            bundle,
            snapshot.content_hash,
            season_verified=season_verified,
            detected_season=detected_season,
            season_status=season_status,
            provenance=provenance,
            seen_clubs=seen_clubs,
            squad_targets_out=discovered_squads,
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
        players_by_key: dict[str, PlayerRecord] = {}
        self._parse_top_scorers(
            html_body,
            bundle,
            snapshot.content_hash,
            season_verified=season_verified,
            detected_season=detected_season,
            season_status=season_status,
            provenance=provenance,
            players_by_key=players_by_key,
        )
        if self.collect_squads:
            comp_id = _extract_competition_id(self.competition_url) or "81742"
            targets = self.squad_targets if self.squad_targets is not None else discovered_squads
            for club_slug, club_name, squad_url in targets:
                sq_resp, sq_snap = self.fetch_and_snapshot(bundle, squad_url)
                if sq_resp is None or sq_snap is None:
                    continue
                self.parse_squad_html(
                    sq_resp.body or "",
                    club_slug=club_slug,
                    club_name=club_name,
                    squad_url=squad_url,
                    bundle=bundle,
                    snap_hash=sq_snap.content_hash,
                    competition_id=comp_id,
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=season_status,
                    provenance=provenance,
                    players_by_key=players_by_key,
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
        squad_targets_out: list[tuple[str, str, str]] | None = None,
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
                if squad_targets_out is not None and "/en/soccer/team/" in club_href:
                    base_team_url = (
                        club_href if club_href.startswith("http") else f"https://globalsportsarchive.com{club_href}"
                    ).rstrip("/")
                    squad_url = base_team_url if base_team_url.endswith("/squad") else f"{base_team_url}/squad"
                    squad_targets_out.append((slug, canonical_name or club_name, squad_url))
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

    def _extract_top_player_stats(self, row_html: str, default_key: str) -> dict[str, int]:
        extracted: dict[str, int] = {}
        tag_re = re.compile(r"<(/?)div\b[^>]*>", re.IGNORECASE)
        label_re = re.compile(r"<(?:div|span)[^>]*>(.*?)</(?:div|span)>", re.IGNORECASE | re.DOTALL)
        for m in _TOP_PLAYER_ITEM_START_RE.finditer(row_html):
            tail = row_html[m.end() : m.end() + 400]
            depth = 1
            end_idx = len(tail)
            for tm in tag_re.finditer(tail):
                is_close = tm.group(1) == "/"
                depth += -1 if is_close else 1
                if depth <= 0:
                    end_idx = tm.start()
                    break
            inner = tail[:end_idx]
            label_texts = [_clean_text(lm.group(1)).lower() for lm in label_re.finditer(inner)]
            stripped = label_re.sub(" ", inner)
            val_text = _clean_text(stripped)
            num_m = re.search(r"\b(\d+)\b", val_text)
            if not num_m:
                continue
            val = parse_optional_int(num_m.group(1))
            if val is None or val < 0:
                continue
            joined_label = " ".join(label_texts)
            if "involvement" in joined_label or "total" in joined_label:
                stat_key = "goal_involvements"
            elif "pen" in joined_label:
                stat_key = "penalty_goals"
            elif "assist" in joined_label:
                stat_key = "assists"
            elif "goal" in joined_label:
                stat_key = "goals"
            else:
                stat_key = default_key
            if stat_key not in extracted:
                extracted[stat_key] = val
        return extracted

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
        players_by_key: dict[str, PlayerRecord] | None = None,
    ) -> None:
        section_stat_map = {
            "gsa-goals": "goals",
            "gsa-assists": "assists",
            "gsa-goal_involvements": "goal_involvements",
            "gsa-penalty_goals": "penalty_goals",
        }
        if players_by_key is None:
            players_by_key = {}
        for sec_m in _TOP_PLAYERS_SECTION_RE.finditer(html_body):
            section_id = sec_m.group(1).lower()
            default_stat_key = section_stat_map.get(section_id, "goals")
            section_html = sec_m.group(2)
            for body_m in _TOP_PLAYER_BODY_RE.finditer(section_html):
                row_html = body_m.group(1)[:2200]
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
                extracted_stats = self._extract_top_player_stats(row_html, default_stat_key)
                link_m = _TOP_PLAYER_LINK_RE.search(row_html)
                player_url = html_lib.unescape(link_m.group(1)) if link_m else self.competition_url
                if player_url.startswith("/"):
                    player_url = f"https://globalsportsarchive.com{player_url}"

                dedupe_key = make_player_dedupe_key(bundle.season, club_slug, full_name)
                existing = players_by_key.get(dedupe_key)
                if existing is not None:
                    for k, v in extracted_stats.items():
                        existing.stats_json.setdefault(k, v)
                    if extracted_stats:
                        existing.stats_json["source_stats_verified"] = True
                    existing.payload_hash = compute_payload_hash(
                        {
                            "season": bundle.season,
                            "club_slug": club_slug,
                            "full_name": strip_accents_and_punct(full_name),
                            "stats": existing.stats_json,
                        }
                    )
                    continue

                stats_json: dict[str, Any] = dict(extracted_stats)
                if extracted_stats:
                    stats_json["source_stats_verified"] = True

                # Never copy player photo URLs from third-party CDNs without rights.
                # Keep club_ownership_verified=False because GSA is a competition aggregator, not the club's official site.
                rec = PlayerRecord(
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
                            "stats": stats_json,
                        }
                    ),
                    portrait_url=None,
                    profile_url=player_url,
                    stats_json=stats_json,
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
                players_by_key[dedupe_key] = rec
                bundle.players.append(rec)

    def parse_squad_html(
        self,
        html_body: str,
        *,
        club_slug: str,
        club_name: str,
        squad_url: str,
        bundle: CollectionBundle,
        snap_hash: str,
        competition_id: str = "81742",
        season_verified: bool = True,
        detected_season: str | None = None,
        season_status: str = "verified",
        provenance: dict[str, Any] | None = None,
        players_by_key: dict[str, PlayerRecord] | None = None,
    ) -> list[PlayerRecord]:
        """
        Parse ONLY the competition-scoped section `data-section-id="gsa-{competition_id}"`
        on a GSA team `/squad` page.
        Strictly omits unpopulated placeholder 0s (App=0, B=0, Min=0, Ast=0, YC=0, 2YC=0, RC=0)
        and third-party avatar URLs (`portrait_url=None`), keeping `club_ownership_verified=False`.
        """
        if players_by_key is None:
            players_by_key = {}
        marker = f'data-section-id="gsa-{competition_id}"'
        start = html_body.find(marker)
        if start < 0:
            marker_sq = f"data-section-id='gsa-{competition_id}'"
            start = html_body.find(marker_sq)
        if start < 0:
            return []

        next_sec = html_body.find('data-section-id="gsa-', start + len(marker))
        next_sec_sq = html_body.find("data-section-id='gsa-", start + len(marker))
        candidates = [idx for idx in (next_sec, next_sec_sq) if idx > start]
        end = min(candidates) if candidates else len(html_body)
        section_html = html_body[start:end]

        header_region = html_body[max(0, start - 900) : start]
        header_items = [
            _clean_text(m).lower()
            for m in re.findall(r'gsa-comp-table__header-item[^>]*>(.*?)</div>', header_region, re.IGNORECASE | re.DOTALL)
        ]
        if not header_items:
            header_items = ["age", "app", "b", "min", "g", "ast", "yc", "2yc", "rc"]

        parts = _SQUAD_ROW_SPLIT_RE.split(section_html)
        parsed_records: list[PlayerRecord] = []
        for chunk in parts[1:]:
            row_html = chunk[:3200]
            player_m = _SQUAD_PLAYER_RE.search(row_html)
            if not player_m:
                continue
            athlete_href = html_lib.unescape(player_m.group(1).strip())
            player_url = (
                athlete_href
                if athlete_href.startswith("http")
                else f"https://globalsportsarchive.com{athlete_href}"
            )
            inner_player = player_m.group(2)
            full_span = re.search(r'gsa-d-sm-md-none[^>]*>(.*?)</div>', inner_player, re.IGNORECASE | re.DOTALL)
            full_name = _clean_text(full_span.group(1) if full_span else inner_player)
            if not full_name:
                continue

            no_m = _SQUAD_NO_RE.search(row_html)
            shirt_number = parse_optional_int(_clean_text(no_m.group(1))) if no_m else None

            pos_m = _SQUAD_POS_RE.search(row_html)
            raw_pos = _clean_text(pos_m.group(1)) if pos_m else None
            pos_code, pos_label = normalize_position(raw_pos)

            nat_m = _SQUAD_NATION_RE.search(row_html)
            nationality = _normalize_gsa_country(nat_m.group(1)) if nat_m else None

            raw_items = [_clean_text(x) for x in _SQUAD_ITEM_RE.findall(row_html)]
            col_values: dict[str, int | None] = {}
            for idx, col_label in enumerate(header_items):
                if idx < len(raw_items):
                    col_values[col_label] = parse_optional_int(raw_items[idx])

            age_val = col_values.get("age")
            age = age_val if age_val is not None and 14 <= age_val <= 55 else None
            app_val = col_values.get("app")
            min_val = col_values.get("min")
            g_val = col_values.get("g")
            ast_val = col_values.get("ast")
            yc_val = col_values.get("yc")
            second_yc_val = col_values.get("2yc")
            rc_val = col_values.get("rc")

            has_real_match_tracking = (app_val is not None and app_val > 0) or (
                min_val is not None and min_val > 0
            )
            stats_json: dict[str, Any] = {
                "stats_provenance": "gsa_competition_squad_table",
            }
            if age is not None:
                stats_json["age"] = age
            if has_real_match_tracking:
                if app_val is not None:
                    stats_json["appearances"] = app_val
                if min_val is not None and min_val > 0:
                    stats_json["minutes"] = min_val
                if g_val is not None:
                    stats_json["goals"] = g_val
                if ast_val is not None and ast_val > 0:
                    stats_json["assists"] = ast_val
                if yc_val is not None:
                    stats_json["yellow_cards"] = yc_val
                if second_yc_val is not None:
                    stats_json["second_yellow_cards"] = second_yc_val
                if rc_val is not None:
                    stats_json["red_cards"] = rc_val
                stats_json["source_stats_verified"] = True
            elif g_val is not None and g_val > 0:
                stats_json["goals"] = g_val
                stats_json["source_stats_verified"] = True

            first_name, last_name = split_player_name(full_name)
            dedupe_key = make_player_dedupe_key(bundle.season, club_slug, full_name)
            existing = players_by_key.get(dedupe_key)
            if existing is not None:
                if existing.shirt_number is None and shirt_number is not None:
                    existing.shirt_number = shirt_number
                if existing.position_code is None and pos_code is not None:
                    existing.position_code = pos_code
                    existing.position_label = pos_label
                if existing.nationality is None and nationality is not None:
                    existing.nationality = nationality
                if existing.first_name is None and first_name is not None:
                    existing.first_name = first_name
                if existing.last_name is None and last_name is not None:
                    existing.last_name = last_name
                for k, v in stats_json.items():
                    existing.stats_json.setdefault(k, v)
                existing.payload_hash = compute_payload_hash(
                    {
                        "season": bundle.season,
                        "club_slug": club_slug,
                        "full_name": strip_accents_and_punct(existing.full_name),
                        "position_code": existing.position_code,
                        "nationality": existing.nationality,
                        "stats": existing.stats_json,
                    }
                )
                parsed_records.append(existing)
                continue

            rec = PlayerRecord(
                source=self.source_name,
                url=player_url,
                season=bundle.season,
                club_slug=club_slug,
                club_name=club_name,
                full_name=full_name,
                first_name=first_name,
                last_name=last_name,
                shirt_number=shirt_number,
                position_code=pos_code,
                position_label=pos_label,
                nationality=nationality,
                dedupe_key=dedupe_key,
                payload_hash=compute_payload_hash(
                    {
                        "season": bundle.season,
                        "club_slug": club_slug,
                        "full_name": strip_accents_and_punct(full_name),
                        "position_code": pos_code,
                        "nationality": nationality,
                        "stats": stats_json,
                    }
                ),
                portrait_url=None,
                profile_url=player_url,
                stats_json=stats_json,
                club_ownership_verified=False,
                ownership_note=f"Effectif GSA ({squad_url}) : vérification club/éditoriale requise.",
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
                    else "Vérification officielle club requise avant publication joueur."
                ),
            )
            players_by_key[dedupe_key] = rec
            bundle.players.append(rec)
            parsed_records.append(rec)
        return parsed_records
