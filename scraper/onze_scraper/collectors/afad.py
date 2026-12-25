"""Independent AFAD collector (https://afad.ci/) with strict AFAD-only squad ownership guard."""

from __future__ import annotations

from datetime import datetime, timezone
import html as html_lib
import re
import urllib.parse

from onze_scraper.canonical import (
    CLUB_ALIASES,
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
from onze_scraper.html_adapter import parse_html
from onze_scraper.http_client import PoliteHttpClient
from onze_scraper.validation import (
    SeasonDetectionResult,
    apply_page_season_verification,
    extract_html_season_info,
)


class AfadCollector(BaseCollector):
    """
    Collects Ligue 1 standings and AFAD Plateau's own squad from https://afad.ci/.

    IMPERATIVE GUARD:
    Never import squads of another club from an AFAD page displaying players of
    another club (e.g., https://afad.ci/club/asec-mimosas/ or opponent lists).
    """

    source_name = "afad"
    provider_mode = "scraper"
    priority = SourcePriority.AFAD_CLUB_PORTAL

    def __init__(
        self,
        http_client: PoliteHttpClient | None = None,
        *,
        home_url: str = "https://afad.ci/",
        standings_url: str | None = None,
        club_match_urls: list[str] | None = None,
        squad_urls: list[str] | None = None,
        collect_player_profiles: bool = False,
    ) -> None:
        super().__init__(http_client=http_client)
        self.home_url = home_url
        self.standings_url = standings_url
        self.club_match_urls = list(club_match_urls) if club_match_urls is not None else []
        self.squad_urls = squad_urls if squad_urls is not None else ["https://afad.ci/equipe/"]
        self.collect_player_profiles = collect_player_profiles

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)

        standings_targets: list[str] = []
        if self.standings_url:
            standings_targets.append(self.standings_url)
        if self.home_url and self.home_url not in standings_targets:
            standings_targets.append(self.home_url)

        for st_url in standings_targets:
            st_resp, st_snap = self.fetch_and_snapshot(bundle, st_url)
            if st_resp is not None and st_snap is not None:
                standings, clubs = self.parse_standings_html(
                    st_resp.body,
                    url=st_url,
                    season=season,
                    snapshot_hash=st_snap.content_hash,
                    errors_out=bundle.errors,
                )
                st_detection = extract_html_season_info(st_resp.body, url=st_url)
                apply_page_season_verification(
                    bundle,
                    url=st_url,
                    requested_season=season,
                    detection=st_detection,
                    records=[*standings, *clubs],
                )
                self.apply_provenance_metadata(
                    [*standings, *clubs],
                    source_published_at=self.extract_source_published_at(st_resp),
                    last_verified_at=None,
                )
                bundle.standings.extend(standings)
                bundle.clubs.extend(clubs)
                if standings:
                    break

        for club_url in self.club_match_urls:
            club_resp, club_snap = self.fetch_and_snapshot(bundle, club_url)
            if club_resp is not None and club_snap is not None:
                club_matches = self.parse_club_matches_html(
                    club_resp.body,
                    url=club_url,
                    season=season,
                    snapshot_hash=club_snap.content_hash,
                    errors_out=bundle.errors,
                )
                self.apply_provenance_metadata(
                    club_matches,
                    source_published_at=self.extract_source_published_at(club_resp),
                    last_verified_at=None,
                )
                bundle.matches.extend(club_matches)

        for squad_url in self.squad_urls:
            if not self.is_allowed_afad_squad_url(squad_url):
                bundle.errors.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url=squad_url,
                        stage="ownership_guard",
                        error_type="NonAfadClubUrlRejected",
                        error_message=(
                            "Refused to import squad from non-AFAD club URL on afad.ci: "
                            f"{squad_url}"
                        ),
                        retryable=False,
                    )
                )
                continue

            squad_resp, squad_snap = self.fetch_and_snapshot(bundle, squad_url)
            if squad_resp is not None and squad_snap is not None:
                players = self.parse_squad_html(
                    squad_resp.body,
                    url=squad_url,
                    season=season,
                    snapshot_hash=squad_snap.content_hash,
                    errors_out=bundle.errors,
                )
                squad_detection = extract_html_season_info(squad_resp.body, url=squad_url)
                if not squad_detection.found_seasons and len(squad_detection.taxonomy_seasons) == 1:
                    squad_detection = SeasonDetectionResult(
                        detected_season=squad_detection.taxonomy_seasons[0],
                        found_seasons=list(squad_detection.taxonomy_seasons),
                        evidence=[
                            {
                                "source": "sportspress:sp_season",
                                "season": squad_detection.taxonomy_seasons[0],
                                "text": f"sp_season-{squad_detection.taxonomy_seasons[0]}",
                            }
                        ],
                        taxonomy_seasons=squad_detection.taxonomy_seasons,
                    )
                    apply_page_season_verification(
                        bundle,
                        url=squad_url,
                        requested_season=season,
                        detection=squad_detection,
                        records=players,
                    )
                elif not squad_detection.found_seasons and len(squad_detection.taxonomy_seasons) > 1:
                    if season in squad_detection.taxonomy_seasons:
                        # Card-level season verification was already applied per sc_blogger_item in parse_squad_html.
                        if bundle.season_verification_status == "unverified" and not bundle.season_diagnostics.get("pages"):
                            bundle.season_verification_status = "verified"
                            bundle.season_governance_status = "verified"
                            bundle.detected_season = season
                        bundle.season_diagnostics.setdefault("pages", []).append(
                            {
                                "url": squad_url,
                                "requested_season": season,
                                "detected_season": season,
                                "found_seasons": squad_detection.taxonomy_seasons,
                                "status": "verified_per_card",
                                "season_governance_status": "verified",
                                "evidence": [{"source": "sportspress:sp_season_per_card", "season": season, "text": f"sp_season-{season}"}],
                            }
                        )
                    else:
                        mismatch_detection = SeasonDetectionResult(
                            detected_season=None,
                            found_seasons=list(squad_detection.taxonomy_seasons),
                            evidence=[
                                {"source": "sportspress:sp_season", "season": s, "text": f"sp_season-{s}"}
                                for s in squad_detection.taxonomy_seasons
                            ],
                            taxonomy_seasons=squad_detection.taxonomy_seasons,
                        )
                        apply_page_season_verification(
                            bundle,
                            url=squad_url,
                            requested_season=season,
                            detection=mismatch_detection,
                            records=players,
                        )
                else:
                    apply_page_season_verification(
                        bundle,
                        url=squad_url,
                        requested_season=season,
                        detection=squad_detection,
                        records=players,
                    )
                if self.collect_player_profiles:
                    for p in players:
                        if p.validation_status == ValidationStatus.REJECTED or not p.profile_url:
                            continue
                        if "/joueur/" not in p.profile_url:
                            continue
                        prof_resp, _ = self.fetch_and_snapshot(bundle, p.profile_url)
                        if prof_resp is None or not prof_resp.body:
                            continue
                        prof = self.parse_player_profile_html(prof_resp.body)
                        foreign_club = prof.get("foreign_club")
                        if foreign_club:
                            p.club_ownership_verified = False
                            p.validation_status = ValidationStatus.REJECTED
                            p.quarantine_reason = f"AFAD player profile lists foreign club '{foreign_club}'"
                            continue
                        if prof.get("nationality") and not p.nationality:
                            p.nationality = str(prof["nationality"])
                        if prof.get("current_club"):
                            p.stats_json["current_club_label"] = str(prof["current_club"])
                        if prof:
                            p.payload_hash = compute_payload_hash(
                                {
                                    "club_slug": p.club_slug,
                                    "full_name": p.full_name,
                                    "shirt_number": p.shirt_number,
                                    "position_code": p.position_code,
                                    "nationality": p.nationality,
                                    "profile_url": p.profile_url,
                                }
                            )
                self.apply_provenance_metadata(
                    players,
                    source_published_at=self.extract_source_published_at(squad_resp),
                    last_verified_at=None,
                )
                bundle.players.extend(players)

        return bundle

    @classmethod
    def parse_player_profile_html(cls, html: str) -> dict[str, str]:
        doc = parse_html(html)
        details: dict[str, str] = {}
        dl = doc.find("dl", class_="sp-player-details")
        if not dl:
            return details
        dts = dl.find_all("dt")
        dds = dl.find_all("dd")
        for dt, dd in zip(dts, dds):
            key = strip_accents_and_punct(dt.get_text())
            val = html_lib.unescape(dd.get_text()).strip()
            if not val or val in {"-", "N/A", "N/C"}:
                continue
            if "nationalite" in key:
                details["nationality"] = val
            elif "position" in key:
                details["position"] = val
            elif "equipe actuelle" in key:
                details["current_club"] = val
                foreign = cls._detect_other_club_mention(val)
                if foreign:
                    details["foreign_club"] = foreign
        return details

    @staticmethod
    def is_allowed_afad_squad_url(url: str) -> bool:
        """Only `afad.ci` `/equipe/` or `/club/afad-plateau/` is valid for AFAD squad."""
        parsed = urllib.parse.urlparse(url)
        host = parsed.netloc.lower()
        if host and host not in {"afad.ci", "www.afad.ci"}:
            return False
        path = parsed.path.lower().rstrip("/")
        if "/club/" in path:
            return path.endswith("/club/afad-plateau") or path.endswith("/club/afad")
        return True

    _STAFF_ROLE_KEYWORDS = (
        "entraineur",
        "coach",
        "intendant",
        "medecin",
        "docteur",
        "kine",
        "kinesitherapeute",
        "preparateur",
        "president",
        "directeur",
        "secretaire",
        "manager",
        "analyste",
        "staff",
        "soigneur",
        "recruteur",
        "team manager",
    )

    @classmethod
    def _is_staff_role(cls, raw_position: str | None) -> bool:
        if not raw_position:
            return False
        norm = strip_accents_and_punct(raw_position)
        return any(kw in norm for kw in cls._STAFF_ROLE_KEYWORDS)

    @staticmethod
    def _extract_card_seasons(class_attr: str | None) -> list[str]:
        if not class_attr:
            return []
        found: list[str] = []
        for y1, y2 in re.findall(r"\bsp_season-(20\d{2})[-_](20\d{2})\b", class_attr):
            if int(y2) == int(y1) + 1:
                label = f"{y1}-{y2}"
                if label not in found:
                    found.append(label)
        return found

    @staticmethod
    def _detect_other_club_mention(text: str) -> str | None:
        normalized = f" {strip_accents_and_punct(text)} "
        for alias, slug in CLUB_ALIASES.items():
            if slug == "afad-plateau":
                continue
            # Require whole-token phrase match to avoid false positives on player surnames
            if f" {alias} " in normalized and len(alias) >= 4:
                return slug
        return None

    @staticmethod
    def _parse_fr_event_date(raw_text: str | None) -> str | None:
        if not raw_text:
            return None
        fr_months = {
            "janv": 1, "janvier": 1, "jan": 1,
            "fev": 2, "fevr": 2, "fevrier": 2, "feb": 2,
            "mar": 3, "mars": 3,
            "avr": 4, "avril": 4, "apr": 4,
            "mai": 5, "may": 5,
            "juin": 6, "jun": 6,
            "juil": 7, "juillet": 7, "jul": 7,
            "aou": 8, "aout": 8, "aug": 8,
            "sep": 9, "sept": 9, "septembre": 9,
            "oct": 10, "octobre": 10,
            "nov": 11, "novembre": 11,
            "dec": 12, "decembre": 12,
        }
        norm = strip_accents_and_punct(raw_text)
        m = re.search(r"\b([a-z]+)\s+(\d{1,2})\s+(20\d{2})\b", norm)
        if m and m.group(1) in fr_months:
            month = fr_months[m.group(1)]
            day = int(m.group(2))
            year = int(m.group(3))
        else:
            m = re.search(r"\b(\d{1,2})\s+([a-z]+)\s+(20\d{2})\b", norm)
            if not m or m.group(2) not in fr_months:
                return None
            day = int(m.group(1))
            month = fr_months[m.group(2)]
            year = int(m.group(3))

        t_match = re.search(r"\b(\d{1,2})[:h](\d{2})\b", raw_text)
        hh = int(t_match.group(1)) if t_match else 0
        mm = int(t_match.group(2)) if t_match else 0
        if hh > 23 or mm > 59:
            hh, mm = 0, 0
        try:
            dt = datetime(year, month, day, hh, mm, tzinfo=timezone.utc)
            return dt.isoformat().replace("+00:00", "Z")
        except ValueError:
            return None

    def parse_standings_html(
        self,
        html: str,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> tuple[list[StandingRecord], list[ClubRecord]]:
        doc = parse_html(html)
        detection = extract_html_season_info(html, url=url)
        season_verified = (
            len(detection.found_seasons) == 1 and detection.detected_season == season
        )
        detected_season = detection.detected_season
        tables = doc.find_all("table", class_="sp-league-table")
        if not tables:
            tables = [
                t for t in doc.find_all("table")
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
                        error_message="No sp-league-table found on AFAD page",
                    )
                )
            return [], []

        table = tables[0]
        rows = table.find_all("tr")
        standings: list[StandingRecord] = []
        clubs: list[ClubRecord] = []

        for row in rows:
            cells = row.find_all("td")
            if len(cells) < 9:
                continue

            rank = parse_optional_int(cells[0].get_text())
            raw_club_name = cells[1].get_text()
            if not raw_club_name:
                continue

            club_slug, canonical_name = normalize_club_name(raw_club_name)
            played = parse_optional_int(cells[2].get_text())
            won = parse_optional_int(cells[3].get_text())
            drawn = parse_optional_int(cells[4].get_text())
            lost = parse_optional_int(cells[5].get_text())
            goals_for = parse_optional_int(cells[6].get_text())
            goals_against = parse_optional_int(cells[7].get_text())
            goal_diff = parse_optional_int(cells[8].get_text())
            points = parse_optional_int(cells[9].get_text()) if len(cells) > 9 else None

            if rank is None and points is None and played is None:
                continue

            dedupe_key = make_standing_dedupe_key(season, club_slug)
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
            ev_str = (
                detection.evidence[0].get("source")
                if detection.evidence
                else "no_season_metadata"
            )
            st_status = (
                detection.verification_status
                if detected_season == season
                else ("conflicting" if detection.found_seasons else "unknown")
            )
            st_prov = SeasonProvenance(
                normalized_season=detected_season,
                source=self.source_name,
                evidence=ev_str,
                confidence=detection.confidence,
                verification_status=st_status,
            ).to_dict()

            standings.append(
                StandingRecord(
                    source=self.source_name,
                    url=url,
                    season=season,
                    club_slug=club_slug,
                    club_name=canonical_name,
                    dedupe_key=dedupe_key,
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
                    season_status=st_status,
                    season_provenance=st_prov,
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
                    official_website="https://afad.ci/" if club_slug == "afad-plateau" else None,
                    validation_status=ValidationStatus.PENDING,
                    raw_snapshot_hash=snapshot_hash,
                    season_verified=season_verified,
                    detected_season=detected_season,
                    season_status=st_status,
                    season_provenance=st_prov,
                )
            )

        return standings, clubs

    def parse_club_matches_html(
        self,
        html: str,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> list[MatchRecord]:
        """
        Parse ONLY Ligue 1 `{season}` matches from an AFAD club page (`https://afad.ci/club/<slug>/`).
        NEVER imports players or squads from club pages (`is_allowed_afad_squad_url` stays isolated).
        """
        doc = parse_html(html)
        event_tables = doc.find_all("table", class_="sp-event-blocks")
        if not event_tables:
            if errors_out is not None:
                errors_out.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url=url,
                        stage="parse",
                        error_type="EventBlocksMissing",
                        error_message="No SportsPress sp-event-blocks table found on AFAD club page",
                    )
                )
            return []

        matches: list[MatchRecord] = []
        for table in event_tables:
            for row in table.find_all("tr", class_="sp-post"):
                league_el = row.find(class_="sp-event-league")
                season_el = row.find(class_="sp-event-season")
                league_text = strip_accents_and_punct(league_el.get_text() if league_el else "")
                season_text = (season_el.get_text() if season_el else "").strip()

                if league_text != "ligue 1":
                    continue
                if season_text != season:
                    continue

                title_el = row.find(class_="sp-event-title")
                title_text = html_lib.unescape(title_el.get_text() if title_el else "").strip()
                link_el = title_el.find("a") if title_el else None
                match_url = (link_el.get("href") if link_el else None) or url

                odd_logo = row.find(class_="logo-odd")
                even_logo = row.find(class_="logo-even")
                raw_home = html_lib.unescape(odd_logo.get("title") or "") if odd_logo else ""
                raw_away = html_lib.unescape(even_logo.get("title") or "") if even_logo else ""

                md_match = re.match(r"^\s*J\s*-?\s*(\d+)\b", title_text, re.IGNORECASE)
                matchday = int(md_match.group(1)) if md_match else None

                if (not raw_home or not raw_away) and title_text:
                    cleaned_title = re.sub(r"^\s*J\s*-?\s*\d+\s*[-–:]?\s*", "", title_text, flags=re.IGNORECASE).strip()
                    parts = re.split(r"\s+(?:vs|//)\s+", cleaned_title, maxsplit=1, flags=re.IGNORECASE)
                    if len(parts) == 2:
                        raw_home = raw_home or parts[0].strip()
                        raw_away = raw_away or parts[1].strip()

                if not raw_home or not raw_away:
                    continue

                if matchday is None:
                    if errors_out is not None:
                        errors_out.append(
                            ErrorLogRecord(
                                source=self.source_name,
                                url=match_url,
                                stage="parse",
                                error_type="MatchdayMissing",
                                error_message=f"Skipping Ligue 1 {season} AFAD club event without explicit matchday: '{title_text}'",
                            )
                        )
                    continue

                home_slug, home_name = normalize_club_name(raw_home)
                away_slug, away_name = normalize_club_name(raw_away)

                res_el = row.find(class_="sp-event-results")
                score_spans = res_el.find_all(class_="sp-result") if res_el else []
                home_score: int | None = None
                away_score: int | None = None
                kickoff_time_label: str | None = None

                if len(score_spans) >= 2:
                    home_score = parse_optional_int(score_spans[0].get_text())
                    away_score = parse_optional_int(score_spans[1].get_text())
                elif res_el:
                    res_text = res_el.get_text().strip()
                    m_score = re.search(r"(\d+)\s*[-–:]\s*(\d+)", res_text)
                    if re.fullmatch(r"\d{1,2}:\d{2}", res_text):
                        kickoff_time_label = res_text
                    elif m_score:
                        home_score = parse_optional_int(m_score.group(1))
                        away_score = parse_optional_int(m_score.group(2))

                if home_score is not None and away_score is not None:
                    status = "finished"
                elif kickoff_time_label is not None:
                    status = "scheduled"
                else:
                    status = "unknown"

                time_el = row.find("time", class_="sp-event-date")
                kickoff_at = (time_el.get("content") or "").strip() or None if time_el else None
                if kickoff_at is None and time_el:
                    kickoff_at = self._parse_fr_event_date(time_el.get_text())

                venue_el = row.find(class_="sp-event-venue")
                raw_venue = venue_el.get_text().strip() if venue_el else ""
                venue = raw_venue if raw_venue and raw_venue.upper() not in {"N/C", "NC", "-", "N/A"} else None

                dedupe_key = make_match_dedupe_key(season, matchday, home_slug, away_slug)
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
                        url=match_url,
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
                        season_verified=True,
                        detected_season=season,
                        season_status="verified",
                        season_provenance=SeasonProvenance(
                            normalized_season=season,
                            source=self.source_name,
                            evidence=f"sp-event-season:{season}",
                            confidence=1.0,
                            verification_status="verified",
                        ).to_dict(),
                    )
                )

        return matches

    def parse_squad_html(
        self,
        html: str,
        *,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> list[PlayerRecord]:
        """
        Parse AFAD squad from `https://afad.ci/equipe/` or SportsPress player blocks.

        Rejects any player/section belonging to another club so non-AFAD squads
        are NEVER imported from an AFAD page.
        """
        if not self.is_allowed_afad_squad_url(url):
            if errors_out is not None:
                errors_out.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url=url,
                        stage="ownership_guard",
                        error_type="NonAfadClubUrlRejected",
                        error_message=f"Rejected non-AFAD squad URL: {url}",
                    )
                )
            return []

        doc = parse_html(html)
        page_title_el = doc.find("h1") or doc.find("title")
        page_title = page_title_el.get_text() if page_title_el else ""
        page_other_club = self._detect_other_club_mention(page_title)
        if page_other_club is not None:
            if errors_out is not None:
                errors_out.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url=url,
                        stage="ownership_guard",
                        error_type="ForeignClubPageRejected",
                        error_message=(
                            f"AFAD page header references another club ({page_other_club}); "
                            "refusing squad import."
                        ),
                    )
                )
            return []

        players: list[PlayerRecord] = []
        cards = doc.find_all("div", class_="sc_blogger_item")

        # Also support SportsPress table fallback if used on /club/afad-plateau/
        if not cards:
            sp_tables = doc.find_all("table", class_="sp-player-list")
            if not sp_tables:
                if errors_out is not None:
                    errors_out.append(
                        ErrorLogRecord(
                            source=self.source_name,
                            url=url,
                            stage="parse",
                            error_type="SquadMarkupMissing",
                            error_message="Neither sc_blogger_item cards nor sp-player-list table found on AFAD squad page",
                        )
                    )
                return []
            for table in sp_tables:
                header_cells = [strip_accents_and_punct(th.get_text()) for th in table.find_all("th")]
                num_idx = next((i for i, h in enumerate(header_cells) if h in {"", "no", "num", "numero"} or "#" in h), 0)
                name_idx = next((i for i, h in enumerate(header_cells) if "joueur" in h or "player" in h or "nom" in h), 1)
                club_idx = next((i for i, h in enumerate(header_cells) if "club" in h or "equipe" in h or "team" in h), None)
                pos_idx = next(
                    (i for i, h in enumerate(header_cells) if "position" in h or "poste" in h or "role" in h),
                    3 if club_idx == 2 else 2,
                )

                for row in table.find_all("tr"):
                    cells = row.find_all("td")
                    if len(cells) < 2:
                        continue
                    club_attr = row.get("data-club") or ""
                    club_cell_text = cells[club_idx].get_text() if club_idx is not None and club_idx < len(cells) else ""
                    if club_idx is not None:
                        club_probe = f"{club_attr} {club_cell_text}"
                    else:
                        non_name_cells = " ".join(c.get_text() for i, c in enumerate(cells) if i != name_idx)
                        club_probe = f"{club_attr} {non_name_cells}"
                    detected_other = self._detect_other_club_mention(club_probe)
                    name_link = row.find("a")
                    full_name = name_link.get_text() if name_link else (
                        cells[name_idx].get_text() if name_idx < len(cells) else cells[1].get_text()
                    )
                    if not full_name:
                        continue
                    if detected_other is not None:
                        if errors_out is not None:
                            errors_out.append(
                                ErrorLogRecord(
                                    source=self.source_name,
                                    url=url,
                                    stage="ownership_guard",
                                    error_type="OtherClubPlayerRejected",
                                    error_message=(
                                        f"Rejected player '{full_name}' linked to non-AFAD club "
                                        f"'{detected_other}' on AFAD page"
                                    ),
                                )
                            )
                        players.append(
                            self._make_rejected_player(
                                url=url,
                                season=season,
                                full_name=full_name,
                                club_slug=detected_other,
                                reason=f"AFAD page displayed non-AFAD club '{detected_other}'",
                                snapshot_hash=snapshot_hash,
                            )
                        )
                        continue
                    shirt_no = parse_optional_int(cells[num_idx].get_text() if num_idx < len(cells) else None)
                    raw_pos = cells[pos_idx].get_text() if pos_idx < len(cells) else None
                    if self._is_staff_role(raw_pos):
                        continue
                    players.append(
                        self._make_afad_player(
                            url=url,
                            season=season,
                            full_name=full_name,
                            shirt_number=shirt_no,
                            raw_position=raw_pos,
                            profile_url=name_link.get("href") if name_link else None,
                            portrait_url=None,
                            snapshot_hash=snapshot_hash,
                        )
                    )
            return players

        for card in cards:
            card_club_attr = card.get("data-club") or ""
            club_badge = card.find(class_="player-club") or card.find(class_="item-club")
            club_text = f"{card_club_attr} {club_badge.get_text() if club_badge else ''}".strip()

            title_node = card.find(class_="entry-title") or card.find("h6")
            link_node = title_node.find("a") if title_node else card.find("a")
            full_name = link_node.get_text() if link_node else (title_node.get_text() if title_node else "")
            if not full_name:
                continue

            other_club = self._detect_other_club_mention(club_text)
            if other_club is not None:
                if errors_out is not None:
                    errors_out.append(
                        ErrorLogRecord(
                            source=self.source_name,
                            url=url,
                            stage="ownership_guard",
                            error_type="OtherClubPlayerRejected",
                            error_message=(
                                f"Rejected player '{full_name}' belonging to '{other_club}' "
                                "found inside AFAD squad markup"
                            ),
                        )
                    )
                players.append(
                    self._make_rejected_player(
                        url=url,
                        season=season,
                        full_name=full_name,
                        club_slug=other_club,
                        reason=f"Blocked non-AFAD club player '{other_club}' on AFAD page",
                        snapshot_hash=snapshot_hash,
                    )
                )
                continue

            num_node = card.find(class_="player-number")
            role_node = card.find(class_="item-role")
            raw_pos = role_node.get_text() if role_node else None
            # Never import technical/medical staff into ingest_staging_players
            if self._is_staff_role(raw_pos):
                continue

            img_node = card.find("img")
            shirt_no = parse_optional_int(num_node.get_text() if num_node else None)
            profile_url = link_node.get("href") if link_node else None
            portrait_url = img_node.get("src") if img_node else None

            player = self._make_afad_player(
                url=url,
                season=season,
                full_name=full_name,
                shirt_number=shirt_no,
                raw_position=raw_pos,
                profile_url=profile_url,
                portrait_url=portrait_url,
                snapshot_hash=snapshot_hash,
            )
            card_seasons = self._extract_card_seasons(card.get("class"))
            if card_seasons:
                if season in card_seasons:
                    player.season_verified = True
                    player.detected_season = season
                    player.season_status = "verified"
                    player.season_provenance = SeasonProvenance(
                        normalized_season=season,
                        source=self.source_name,
                        evidence=f"sportspress:sp_season-{season}",
                        confidence=1.0,
                        collected_at=player.collected_at,
                        verification_status="verified",
                    ).to_dict()
                else:
                    player.season_verified = False
                    player.detected_season = card_seasons[-1]
                    player.season_status = "conflicting"
                    player.season_provenance = SeasonProvenance(
                        normalized_season=card_seasons[-1],
                        source=self.source_name,
                        evidence=f"sportspress:sp_season:{','.join(card_seasons)}",
                        confidence=0.98,
                        collected_at=player.collected_at,
                        verification_status="conflicting",
                    ).to_dict()
                    player.validation_status = ValidationStatus.REJECTED
                    player.quarantine_reason = (
                        f"Player card tagged only for season(s) {card_seasons}, "
                        f"not requested '{season}'"
                    )
            else:
                player.season_status = "unknown"
                player.season_provenance = SeasonProvenance(
                    normalized_season=None,
                    source=self.source_name,
                    evidence="no_sp_season_class",
                    confidence=0.0,
                    collected_at=player.collected_at,
                    verification_status="unknown",
                ).to_dict()
            players.append(player)

        return players

    def _make_afad_player(
        self,
        *,
        url: str,
        season: str,
        full_name: str,
        shirt_number: int | None,
        raw_position: str | None,
        profile_url: str | None,
        portrait_url: str | None,
        snapshot_hash: str | None,
    ) -> PlayerRecord:
        first_name, last_name = split_player_name(full_name)
        pos_code, pos_label = normalize_position(raw_position)
        dedupe_key = make_player_dedupe_key(season, "afad-plateau", full_name)
        payload = {
            "club_slug": "afad-plateau",
            "full_name": full_name,
            "shirt_number": shirt_number,
            "position_code": pos_code,
            "position_label": pos_label,
            "profile_url": profile_url,
        }
        return PlayerRecord(
            source=self.source_name,
            url=url,
            season=season,
            club_slug="afad-plateau",
            club_name="AFAD Plateau",
            full_name=full_name,
            first_name=first_name,
            last_name=last_name,
            shirt_number=shirt_number,
            position_code=pos_code,
            position_label=pos_label,
            portrait_url=portrait_url,
            profile_url=profile_url,
            club_ownership_verified=True,
            ownership_note=(
                f"Verified AFAD squad page ({url})"
                + (f" [snapshot:{snapshot_hash[:12]}]" if snapshot_hash else "")
            ),
            dedupe_key=dedupe_key,
            payload_hash=compute_payload_hash(payload),
            validation_status=ValidationStatus.PENDING,
            raw_snapshot_hash=snapshot_hash,
        )

    def _make_rejected_player(
        self,
        *,
        url: str,
        season: str,
        full_name: str,
        club_slug: str,
        reason: str,
        snapshot_hash: str | None,
    ) -> PlayerRecord:
        first_name, last_name = split_player_name(full_name)
        dedupe_key = make_player_dedupe_key(season, club_slug, full_name)
        payload = {"rejected": True, "club_slug": club_slug, "full_name": full_name, "reason": reason}
        return PlayerRecord(
            source=self.source_name,
            url=url,
            season=season,
            club_slug=club_slug,
            club_name=club_slug,
            full_name=full_name,
            first_name=first_name,
            last_name=last_name,
            club_ownership_verified=False,
            ownership_note=reason,
            dedupe_key=dedupe_key,
            payload_hash=compute_payload_hash(payload),
            validation_status=ValidationStatus.REJECTED,
            raw_snapshot_hash=snapshot_hash,
        )
