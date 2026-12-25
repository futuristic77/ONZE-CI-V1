"""Dedicated collector for ASEC Mimosas official portal (https://www.asec.ci/)."""

from __future__ import annotations

import html as html_lib
import re
from datetime import datetime, timezone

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
from onze_scraper.collectors.afad import AfadCollector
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
from onze_scraper.html_adapter import parse_html
from onze_scraper.http_client import PoliteHttpClient
from onze_scraper.validation import (
    SeasonDetectionResult,
    apply_page_season_verification,
    extract_html_season_info,
    infer_season_from_kickoff_dates,
)

_FR_EN_MONTHS: dict[str, int] = {
    "jan": 1,
    "janv": 1,
    "janvier": 1,
    "january": 1,
    "fev": 2,
    "fevr": 2,
    "fevrier": 2,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "mars": 3,
    "march": 3,
    "avr": 4,
    "avril": 4,
    "apr": 4,
    "april": 4,
    "mai": 5,
    "may": 5,
    "juin": 6,
    "jun": 6,
    "june": 6,
    "juil": 7,
    "juillet": 7,
    "jul": 7,
    "july": 7,
    "aou": 8,
    "aout": 8,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "septembre": 9,
    "september": 9,
    "oct": 10,
    "octobre": 10,
    "october": 10,
    "nov": 11,
    "novembre": 11,
    "november": 11,
    "dec": 12,
    "decembre": 12,
    "december": 12,
}


def _parse_asec_date(raw_date: str | None) -> str | None:
    if not raw_date:
        return None
    stripped = raw_date.strip()
    m_iso = re.match(r"^((?:19|20)\d{2})-(\d{2})-(\d{2})$", stripped)
    if m_iso:
        try:
            dt = datetime(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)), tzinfo=timezone.utc)
            return dt.isoformat().replace("+00:00", "Z")
        except ValueError:
            return None
    m_slash = re.match(r"^(\d{1,2})/(\d{1,2})/((?:19|20)\d{2})$", stripped)
    if m_slash:
        try:
            dt = datetime(int(m_slash.group(3)), int(m_slash.group(2)), int(m_slash.group(1)), tzinfo=timezone.utc)
            return dt.isoformat().replace("+00:00", "Z")
        except ValueError:
            return None
    norm = strip_accents_and_punct(raw_date)
    m = re.search(r"\b(\d{1,2})\s+([a-z]+)\s+((?:19|20)\d{2})\b", norm)
    if not m:
        return None
    day = int(m.group(1))
    month = _FR_EN_MONTHS.get(m.group(2))
    year = int(m.group(3))
    if not month:
        return None
    try:
        dt = datetime(year, month, day, tzinfo=timezone.utc)
        return dt.isoformat().replace("+00:00", "Z")
    except ValueError:
        return None


def _extract_active_asec_heading_season(html: str) -> SeasonDetectionResult:
    """
    On www.asec.ci/season/ranking, the season dropdown contains archive links
    (`saison-2022-2023`, etc.) while `<h1>`/`<h2>` displays the active page season
    (`Ligue 1 : SAISON 2026-2027`). Inspect active headings first before falling back
    to generic HTML season extraction.
    """
    doc = parse_html(html)
    found: list[str] = []
    evidence: list[dict[str, str]] = []
    for tag in doc.find_all(["h1", "h2", "h3", "h4"]):
        txt = tag.get_text()
        if not txt or len(txt) > 140:
            continue
        for m in re.finditer(r"\b(20\d{2})\s*[-/]\s*(20\d{2})\b", txt):
            y1, y2 = int(m.group(1)), int(m.group(2))
            if y2 == y1 + 1:
                cand = f"{y1}-{y2}"
                if cand not in found:
                    found.append(cand)
                evidence.append({"source": f"asec:{tag.tag}", "season": cand, "text": txt[:120]})
    if found:
        return SeasonDetectionResult(
            detected_season=found[0] if len(found) == 1 else None,
            found_seasons=found,
            evidence=evidence,
        )
    return extract_html_season_info(html)


class AsecCollector(BaseCollector):
    """
    Collects Ligue 1 standings, ASEC Mimosas Ligue 1 results, and ASEC Mimosas squad
    exclusively from https://www.asec.ci/, strictly enforcing robots.txt and competition
    filtering (CAF Champions League and cups are excluded).
    """

    source_name = "asec"
    provider_mode = "scraper"
    priority = SourcePriority.OFFICIAL_CLUB_SITE

    def __init__(
        self,
        http_client: PoliteHttpClient | None = None,
        *,
        ranking_url: str = "https://www.asec.ci/season/ranking",
        results_url: str = "https://www.asec.ci/season/results",
        team_url: str | None = "https://www.asec.ci/season/team",
        collect_player_profiles: bool = False,
    ) -> None:
        super().__init__(http_client=http_client)
        self.ranking_url = ranking_url
        self.results_url = results_url
        self.team_url = team_url
        self.collect_player_profiles = collect_player_profiles

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)

        if self.ranking_url:
            rank_resp, rank_snap = self.fetch_and_snapshot(bundle, self.ranking_url)
            if rank_resp is not None and rank_snap is not None:
                standings, clubs = self.parse_ranking_html(
                    rank_resp.body,
                    url=self.ranking_url,
                    season=season,
                    snapshot_hash=rank_snap.content_hash,
                    errors_out=bundle.errors,
                )
                detection = _extract_active_asec_heading_season(rank_resp.body)
                apply_page_season_verification(
                    bundle,
                    url=self.ranking_url,
                    requested_season=season,
                    detection=detection,
                    records=[*standings, *clubs],
                )
                self.apply_provenance_metadata(
                    [*standings, *clubs],
                    source_published_at=self.extract_source_published_at(rank_resp),
                    last_verified_at=None,
                )
                bundle.standings.extend(standings)
                bundle.clubs.extend(clubs)

        if self.results_url:
            res_resp, res_snap = self.fetch_and_snapshot(bundle, self.results_url)
            if res_resp is not None and res_snap is not None:
                matches = self.parse_results_html(
                    res_resp.body,
                    url=self.results_url,
                    season=season,
                    snapshot_hash=res_snap.content_hash,
                    errors_out=bundle.errors,
                )
                res_detection = _extract_active_asec_heading_season(res_resp.body)
                if not res_detection.found_seasons and matches:
                    inferred = infer_season_from_kickoff_dates(
                        [m.kickoff_at for m in matches],
                        season,
                        source_tag="asec:kickoff_dates",
                    )
                    if inferred.found_seasons:
                        res_detection = inferred
                apply_page_season_verification(
                    bundle,
                    url=self.results_url,
                    requested_season=season,
                    detection=res_detection,
                    records=matches,
                )
                self.apply_provenance_metadata(
                    matches,
                    source_published_at=self.extract_source_published_at(res_resp),
                    last_verified_at=None,
                )
                bundle.matches.extend(matches)

        if self.team_url:
            team_resp, team_snap = self.fetch_and_snapshot(bundle, self.team_url)
            if team_resp is not None and team_snap is not None:
                players = self.parse_team_html(
                    team_resp.body,
                    url=self.team_url,
                    season=season,
                    snapshot_hash=team_snap.content_hash,
                    errors_out=bundle.errors,
                )
                team_detection = _extract_active_asec_heading_season(team_resp.body)
                apply_page_season_verification(
                    bundle,
                    url=self.team_url,
                    requested_season=season,
                    detection=team_detection,
                    records=players,
                )
                if self.collect_player_profiles:
                    for p in players:
                        if not p.profile_url or "/player/" not in p.profile_url:
                            continue
                        prof_resp, _ = self.fetch_and_snapshot(bundle, p.profile_url)
                        if prof_resp is None or not prof_resp.body:
                            continue
                        bio = self.parse_player_profile_html(prof_resp.body)
                        if bio.get("shirt_number") is not None and p.shirt_number is None:
                            p.shirt_number = bio["shirt_number"]
                        if bio.get("nationality") and not p.nationality:
                            p.nationality = str(bio["nationality"])
                        if bio.get("date_of_birth") and not p.date_of_birth:
                            p.date_of_birth = str(bio["date_of_birth"])
                        if bio.get("height"):
                            p.stats_json["height"] = bio["height"]
                        if bio.get("weight"):
                            p.stats_json["weight"] = bio["weight"]
                        if bio:
                            p.payload_hash = compute_payload_hash(
                                {
                                    "club_slug": p.club_slug,
                                    "full_name": p.full_name,
                                    "shirt_number": p.shirt_number,
                                    "position_code": p.position_code,
                                    "nationality": p.nationality,
                                    "date_of_birth": p.date_of_birth,
                                    "stats": p.stats_json,
                                }
                            )
                self.apply_provenance_metadata(
                    players,
                    source_published_at=self.extract_source_published_at(team_resp),
                    last_verified_at=None,
                )
                bundle.players.extend(players)

        return bundle

    @staticmethod
    def parse_player_profile_html(html: str) -> dict[str, object]:
        doc = parse_html(html)
        bio: dict[str, object] = {}
        h1 = doc.find("h1")
        if h1:
            m_no = re.match(r"^\s*(\d{1,2})\.\s+", h1.get_text())
            if m_no:
                no = parse_optional_int(m_no.group(1))
                if no is not None and 1 <= no <= 99:
                    bio["shirt_number"] = no
        for box in doc.find_all("div", class_="box-content"):
            title_el = box.find("h4")
            val_el = box.find("p")
            if not title_el or not val_el:
                continue
            label = strip_accents_and_punct(title_el.get_text())
            value = html_lib.unescape(val_el.get_text()).strip()
            if not value or value in {"-", "N/A", "N/C"}:
                continue
            if "nationalite" in label:
                bio["nationality"] = value
            elif "date de naissance" in label:
                iso_dob = _parse_asec_date(value)
                if iso_dob:
                    bio["date_of_birth"] = iso_dob[:10]
            elif "poids" in label:
                bio["weight"] = value
            elif "taille" in label:
                bio["height"] = value
        return bio

    def parse_ranking_html(
        self,
        html: str,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> tuple[list[StandingRecord], list[ClubRecord]]:
        doc = parse_html(html)
        detection = _extract_active_asec_heading_season(html)
        season_verified = (
            len(detection.found_seasons) == 1 and detection.detected_season == season
        )
        detected_season = detection.detected_season
        rank_season_status = (
            detection.verification_status
            if detected_season == season
            else ("conflicting" if detection.found_seasons else "unknown")
        )
        rank_season_prov = SeasonProvenance(
            normalized_season=detected_season,
            source=self.source_name,
            evidence=(detection.evidence[0].get("source") if detection.evidence else "no_season_metadata"),
            confidence=detection.confidence,
            verification_status=rank_season_status,
        ).to_dict()

        tables = [
            t
            for t in doc.find_all("table")
            if "pos" in t.get_text().lower() and "pts" in t.get_text().lower()
        ]
        if not tables:
            if errors_out is not None:
                errors_out.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url=url,
                        stage="parse",
                        error_type="StandingsTableMissing",
                        error_message="No Ligue 1 ranking table found on asec.ci page",
                    )
                )
            return [], []

        standings: list[StandingRecord] = []
        clubs: list[ClubRecord] = []
        for row in tables[0].find_all("tr"):
            cells = row.find_all("td")
            if len(cells) < 10:
                continue

            rank = parse_optional_int(cells[0].get_text())
            raw_club = html_lib.unescape(cells[1].get_text()).strip()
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

            if rank is None and points is None and played is None:
                continue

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
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=rank_season_status,
                    season_provenance=rank_season_prov,
                )
            )

            crest_img = cells[1].find("img")
            crest_url = crest_img.get("src") if crest_img else None
            club_payload = {"canonical_slug": club_slug, "name": canonical_name, "crest_url": crest_url}
            clubs.append(
                ClubRecord(
                    source=self.source_name,
                    url=url,
                    season=season,
                    canonical_slug=club_slug,
                    name=canonical_name,
                    dedupe_key=make_club_dedupe_key(season, club_slug),
                    payload_hash=compute_payload_hash(club_payload),
                    crest_url=crest_url,
                    official_website="https://www.asec.ci/" if club_slug == "asec-mimosas" else None,
                    validation_status=ValidationStatus.PENDING,
                    raw_snapshot_hash=snapshot_hash,
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=rank_season_status,
                    season_provenance=rank_season_prov,
                )
            )

        return standings, clubs

    def parse_results_html(
        self,
        html: str,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> list[MatchRecord]:
        """
        Parse Ligue 1 fixtures/results cards from `https://www.asec.ci/season/results`.
        Strictly excludes CAF Champions League & cups and deduplicates repeated banners.
        """
        doc = parse_html(html)
        detection = _extract_active_asec_heading_season(html)
        season_verified = (
            len(detection.found_seasons) == 1 and detection.detected_season == season
        )
        detected_season = detection.detected_season

        matches: list[MatchRecord] = []
        seen_keys: set[str] = set()

        result_cards = doc.find_all("div", class_="card")
        if not result_cards and errors_out is not None:
            errors_out.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=url,
                    stage="parse",
                    error_type="ResultsCardsMissing",
                    error_message="No result card containers found on asec.ci/season/results",
                )
            )

        for card in result_cards:
            hdr = card.find(class_="card-header")
            if not hdr:
                continue

            header_spans = hdr.find_all("span")
            comp_raw = html_lib.unescape(header_spans[0].get_text() if header_spans else hdr.get_text()).strip()
            comp_norm = strip_accents_and_punct(comp_raw)

            if not comp_norm.startswith("ligue 1"):
                continue

            md_match = re.search(r"journee\s+(\d+)", comp_norm)
            matchday = int(md_match.group(1)) if md_match else None

            date_raw = header_spans[1].get_text() if len(header_spans) > 1 else ""
            kickoff_at = _parse_asec_date(date_raw)

            body = card.find(class_="card-body")
            if not body:
                continue

            team_cols = [col for col in body.find_all("div", class_="col-lg-4") if col.find("img")]
            if len(team_cols) < 2:
                continue

            def _extract_team_name(col: object) -> str:
                span_el = col.find("span")
                if span_el and span_el.get_text():
                    return html_lib.unescape(span_el.get_text()).strip()
                img_el = col.find("img")
                if img_el:
                    return html_lib.unescape(img_el.get("alt") or img_el.get("title") or "").strip()
                return ""

            raw_home = _extract_team_name(team_cols[0])
            raw_away = _extract_team_name(team_cols[1])
            if not raw_home or not raw_away:
                continue

            home_slug, home_name = normalize_club_name(raw_home)
            away_slug, away_name = normalize_club_name(raw_away)

            score_boxes = body.find_all(class_="feature-box-icon")
            home_score = parse_optional_int(score_boxes[0].get_text()) if len(score_boxes) >= 2 else None
            away_score = parse_optional_int(score_boxes[1].get_text()) if len(score_boxes) >= 2 else None

            kickoff_time_label: str | None = None
            if home_score is not None and away_score is not None:
                status = "finished"
            else:
                body_text = body.get_text()
                m_time = re.search(r"\b(\d{1,2})[:h](\d{2})\b", body_text, re.IGNORECASE)
                if m_time:
                    status = "scheduled"
                    kickoff_time_label = f"{int(m_time.group(1)):02d}:{m_time.group(2)}"
                else:
                    status = "unknown"

            venue_el = body.find(class_="feature-box-info")
            venue_txt = html_lib.unescape(venue_el.get_text()).strip() if venue_el else ""
            venue = venue_txt or None

            dedupe_key = make_match_dedupe_key(season, matchday, home_slug, away_slug)
            if dedupe_key in seen_keys:
                continue
            seen_keys.add(dedupe_key)

            payload = {
                "matchday": matchday,
                "home_club_slug": home_slug,
                "away_club_slug": away_slug,
                "status": status,
                "home_score": home_score,
                "away_score": away_score,
            }
            matches.append(
                MatchRecord(
                    source=self.source_name,
                    url=url,
                    season=season,
                    competition="Ligue 1",
                    matchday=matchday,
                    home_club_slug=home_slug,
                    home_club_name=home_name,
                    away_club_slug=away_slug,
                    away_club_name=away_name,
                    kickoff_at=kickoff_at,
                    kickoff_time_label=kickoff_time_label,
                    status=status,
                    home_score=home_score,
                    away_score=away_score,
                    venue=venue,
                    dedupe_key=dedupe_key,
                    payload_hash=compute_payload_hash(payload),
                    validation_status=ValidationStatus.PENDING,
                    raw_snapshot_hash=snapshot_hash,
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=detection.verification_status if detected_season == season else ("conflicting" if detection.found_seasons else "unknown"),
                )
            )

        if not detection.found_seasons and matches:
            inferred = infer_season_from_kickoff_dates(
                [m.kickoff_at for m in matches],
                season,
                source_tag="asec:kickoff_dates",
            )
            if inferred.verification_status == "inferred":
                prov = SeasonProvenance(
                    normalized_season=inferred.detected_season,
                    source=self.source_name,
                    evidence=inferred.evidence[0].get("text") if inferred.evidence else "asec:kickoff_dates",
                    confidence=inferred.confidence,
                    verification_status="inferred",
                ).to_dict()
                for m in matches:
                    m.detected_season = inferred.detected_season
                    m.season_status = "inferred"
                    m.season_verified = False
                    m.season_provenance = prov
            elif inferred.verification_status == "conflicting":
                prov = SeasonProvenance(
                    normalized_season=inferred.detected_season,
                    source=self.source_name,
                    evidence=inferred.evidence[0].get("text") if inferred.evidence else "asec:kickoff_dates",
                    confidence=inferred.confidence,
                    verification_status="conflicting",
                ).to_dict()
                for m in matches:
                    m.detected_season = inferred.detected_season
                    m.season_status = "conflicting"
                    m.season_verified = False
                    m.season_provenance = prov
                    m.validation_status = ValidationStatus.REJECTED

        return matches

    def parse_team_html(
        self,
        html: str,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> list[PlayerRecord]:
        """
        Parse ASEC Mimosas squad strictly scoped to `club_slug = 'asec-mimosas'`.
        Staff roles are excluded and `season_verified` is never fabricated when absent.
        """
        doc = parse_html(html)
        detection = _extract_active_asec_heading_season(html)
        season_verified = (
            len(detection.found_seasons) == 1 and detection.detected_season == season
        )
        detected_season = detection.detected_season

        players: list[PlayerRecord] = []
        for card in doc.find_all("div", class_="isotope-item"):
            name_el = card.find(class_="thumb-info-inner")
            role_el = card.find(class_="thumb-info-type")
            full_name = html_lib.unescape(name_el.get_text() if name_el else "").strip()
            raw_pos = html_lib.unescape(role_el.get_text() if role_el else "").strip() or None
            if not full_name:
                continue
            if AfadCollector._is_staff_role(raw_pos):
                continue

            link_el = card.find("a")
            img_el = card.find("img")
            profile_url = link_el.get("href") if link_el else None
            portrait_url = img_el.get("src") if img_el else None

            first_name, last_name = split_player_name(full_name)
            pos_code, pos_label = normalize_position(raw_pos)
            payload = {
                "club_slug": "asec-mimosas",
                "full_name": full_name,
                "position_code": pos_code,
                "position_label": pos_label,
                "profile_url": profile_url,
            }
            players.append(
                PlayerRecord(
                    source=self.source_name,
                    url=url,
                    season=season,
                    club_slug="asec-mimosas",
                    club_name="ASEC Mimosas",
                    full_name=full_name,
                    first_name=first_name,
                    last_name=last_name,
                    position_code=pos_code,
                    position_label=pos_label,
                    portrait_url=portrait_url,
                    profile_url=profile_url,
                    club_ownership_verified=True,
                    ownership_note=(
                        f"Official club site for ASEC Mimosas ({url})"
                        + (f" [snapshot:{snapshot_hash[:12]}]" if snapshot_hash else "")
                    ),
                    dedupe_key=make_player_dedupe_key(season, "asec-mimosas", full_name),
                    payload_hash=compute_payload_hash(payload),
                    validation_status=ValidationStatus.PENDING,
                    raw_snapshot_hash=snapshot_hash,
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=(
                        detection.verification_status
                        if detected_season == season
                        else ("conflicting" if detection.found_seasons else "unknown")
                    ),
                    season_provenance=SeasonProvenance(
                        normalized_season=detected_season,
                        source=self.source_name,
                        evidence=(detection.evidence[0].get("source") if detection.evidence else "no_season_metadata"),
                        confidence=detection.confidence,
                        verification_status=(
                            detection.verification_status
                            if detected_season == season
                            else ("conflicting" if detection.found_seasons else "unknown")
                        ),
                    ).to_dict(),
                )
            )

        if not players and errors_out is not None:
            errors_out.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=url,
                    stage="parse",
                    error_type="SquadNotFound",
                    error_message="No ASEC player cards parsed from asec.ci/season/team",
                )
            )

        return players
