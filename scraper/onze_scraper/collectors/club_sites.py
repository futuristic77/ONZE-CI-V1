"""Independent collector for official Ligue 1 club websites (each club's own squad & profile)."""

from __future__ import annotations

from dataclasses import dataclass

from onze_scraper.canonical import (
    compute_payload_hash,
    make_club_dedupe_key,
    make_player_dedupe_key,
    normalize_club_name,
    normalize_position,
    parse_optional_int,
    split_player_name,
)
from onze_scraper.collectors.base import BaseCollector
from onze_scraper.contracts import (
    ClubRecord,
    CollectionBundle,
    ErrorLogRecord,
    PlayerRecord,
    SourcePriority,
    ValidationStatus,
)
from onze_scraper.html_adapter import parse_html
from onze_scraper.http_client import PoliteHttpClient
from onze_scraper.validation import apply_page_season_verification, extract_html_season_info


@dataclass(slots=True)
class ClubSiteConfig:
    club_slug: str
    club_name: str
    squad_url: str
    profile_url: str | None = None
    requires_dynamic_js: bool = False


class ClubSitesCollector(BaseCollector):
    """
    Collects squads and club profiles directly from verified official club sites.

    Each configured site is strictly scoped to its declared `club_slug`, ensuring
    official site provenance per club.
    """

    source_name = "club_official_site"
    provider_mode = "scraper"
    priority = SourcePriority.OFFICIAL_CLUB_SITE

    def __init__(
        self,
        club_configs: list[ClubSiteConfig] | None = None,
        http_client: PoliteHttpClient | None = None,
    ) -> None:
        super().__init__(http_client=http_client)
        self.club_configs = club_configs or []

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)

        for cfg in self.club_configs:
            canon_slug, canon_name = normalize_club_name(cfg.club_name)
            if canon_slug != cfg.club_slug:
                canon_slug = cfg.club_slug

            resp, snap = self.fetch_and_snapshot(
                bundle,
                cfg.squad_url,
                use_dynamic_renderer=cfg.requires_dynamic_js,
            )
            if resp is None or snap is None:
                continue

            club_record, players = self.parse_official_squad_html(
                resp.body,
                club_slug=canon_slug,
                club_name=canon_name,
                url=cfg.squad_url,
                season=season,
                snapshot_hash=snap.content_hash,
                errors_out=bundle.errors,
            )
            detection = extract_html_season_info(resp.body, url=cfg.squad_url)
            batch: list[object] = [*players]
            if club_record is not None:
                batch.append(club_record)
            apply_page_season_verification(
                bundle,
                url=cfg.squad_url,
                requested_season=season,
                detection=detection,
                records=batch,
            )
            self.apply_provenance_metadata(
                batch,
                source_published_at=self.extract_source_published_at(resp),
                last_verified_at=None,
            )
            if club_record is not None:
                bundle.clubs.append(club_record)
            bundle.players.extend(players)

        return bundle

    def parse_official_squad_html(
        self,
        html: str,
        *,
        club_slug: str,
        club_name: str,
        url: str,
        season: str,
        snapshot_hash: str | None = None,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> tuple[ClubRecord | None, list[PlayerRecord]]:
        doc = parse_html(html)
        stadium_el = doc.find(class_="club-stadium")
        city_el = doc.find(class_="club-city")
        coach_el = doc.find(class_="club-coach")

        club_payload = {
            "canonical_slug": club_slug,
            "name": club_name,
            "city": city_el.get_text() if city_el else None,
            "stadium": stadium_el.get_text() if stadium_el else None,
            "coach": coach_el.get_text() if coach_el else None,
            "official_website": url,
        }
        club = ClubRecord(
            source=f"club_site:{club_slug}",
            url=url,
            season=season,
            canonical_slug=club_slug,
            name=club_name,
            city=club_payload["city"],
            stadium=club_payload["stadium"],
            coach=club_payload["coach"],
            official_website=url,
            dedupe_key=make_club_dedupe_key(season, club_slug),
            payload_hash=compute_payload_hash(club_payload),
            validation_status=ValidationStatus.PENDING,
            raw_snapshot_hash=snapshot_hash,
        )

        players: list[PlayerRecord] = []
        # 1. Stade d'Abidjan official markup (`#goalkeepers`, `#defenders`, `#midfielders`, `#forwards`, `.player` with `.bib`, `.firstname`, `.lastname`, `.role`, excluding `#staffs` and `.uk-hidden@s` mobile duplicates)
        stade_section_ids = ("goalkeepers", "defenders", "midfielders", "forwards")
        stade_sections = [doc.find(attrs={"id": sec_id}) for sec_id in stade_section_ids]
        stade_sections = [sec for sec in stade_sections if sec is not None]
        if stade_sections:
            seen_stade_keys: set[str] = set()
            for sec in stade_sections:
                containers = [
                    tp
                    for tp in sec.find_all("div", class_="teamplayers")
                    if "uk-hidden" not in (tp.get("class") or "")
                ]
                search_roots = containers if containers else [sec]
                for root in search_roots:
                    for card in root.find_all("div", class_="player"):
                        first_el = card.find(class_="firstname")
                        last_el = card.find(class_="lastname")
                        first_txt = (first_el.get_text() if first_el else "").strip()
                        last_txt = (last_el.get_text() if last_el else "").strip()
                        full_name = f"{first_txt} {last_txt}".strip()
                        if not full_name:
                            continue
                        dedupe_token = f"{full_name.lower()}"
                        if dedupe_token in seen_stade_keys:
                            continue
                        seen_stade_keys.add(dedupe_token)
                        bib_el = card.find(class_="bib")
                        role_el = card.find(class_="role")
                        raw_pos = role_el.get_text().strip() if role_el else None
                        shirt_no = parse_optional_int(bib_el.get_text() if bib_el else None)
                        img_el = card.find("img", class_="photo")
                        portrait_url = (
                            (img_el.get("data-src") or img_el.get("src")) if img_el else None
                        )
                        players.append(
                            self._build_player(
                                source=f"club_site:{club_slug}",
                                url=url,
                                season=season,
                                club_slug=club_slug,
                                club_name=club_name,
                                full_name=full_name,
                                shirt_number=shirt_no,
                                raw_position=raw_pos,
                                nationality=None,
                                portrait_url=portrait_url,
                                snapshot_hash=snapshot_hash,
                            )
                        )
        # 2. Semantic `.squad-player` cards OR standard `table.squad-table tr`
        elif doc.find_all(class_="squad-player"):
            player_cards = doc.find_all(class_="squad-player")
            for card in player_cards:
                name_el = card.find(class_="player-name") or card.find("h3") or card.find("a")
                full_name = name_el.get_text() if name_el else ""
                if not full_name:
                    continue
                num_el = card.find(class_="player-number")
                pos_el = card.find(class_="player-position")
                nat_el = card.find(class_="player-nationality")
                img_el = card.find("img")
                players.append(
                    self._build_player(
                        source=f"club_site:{club_slug}",
                        url=url,
                        season=season,
                        club_slug=club_slug,
                        club_name=club_name,
                        full_name=full_name,
                        shirt_number=parse_optional_int(num_el.get_text() if num_el else None),
                        raw_position=pos_el.get_text() if pos_el else None,
                        nationality=nat_el.get_text() if nat_el else None,
                        portrait_url=img_el.get("src") if img_el else None,
                        snapshot_hash=snapshot_hash,
                    )
                )
        else:
            for table in doc.find_all("table"):
                for row in table.find_all("tr"):
                    cells = row.find_all("td")
                    if len(cells) < 2:
                        continue
                    shirt_number = parse_optional_int(cells[0].get_text())
                    full_name = cells[1].get_text()
                    if not full_name:
                        continue
                    raw_pos = cells[2].get_text() if len(cells) > 2 else None
                    nationality = cells[3].get_text() if len(cells) > 3 else None
                    players.append(
                        self._build_player(
                            source=f"club_site:{club_slug}",
                            url=url,
                            season=season,
                            club_slug=club_slug,
                            club_name=club_name,
                            full_name=full_name,
                            shirt_number=shirt_number,
                            raw_position=raw_pos,
                            nationality=nationality or None,
                            portrait_url=None,
                            snapshot_hash=snapshot_hash,
                        )
                    )

        if not players and errors_out is not None:
            errors_out.append(
                ErrorLogRecord(
                    source=f"club_site:{club_slug}",
                    url=url,
                    stage="parse",
                    error_type="SquadNotFound",
                    error_message=f"No player rows/cards parsed on official club site for {club_slug}",
                )
            )

        return club, players

    @staticmethod
    def _build_player(
        *,
        source: str,
        url: str,
        season: str,
        club_slug: str,
        club_name: str,
        full_name: str,
        shirt_number: int | None,
        raw_position: str | None,
        nationality: str | None,
        portrait_url: str | None,
        snapshot_hash: str | None,
    ) -> PlayerRecord:
        first_name, last_name = split_player_name(full_name)
        pos_code, pos_label = normalize_position(raw_position)
        payload = {
            "club_slug": club_slug,
            "full_name": full_name,
            "shirt_number": shirt_number,
            "position_code": pos_code,
            "nationality": nationality,
        }
        return PlayerRecord(
            source=source,
            url=url,
            season=season,
            club_slug=club_slug,
            club_name=club_name,
            full_name=full_name,
            first_name=first_name,
            last_name=last_name,
            shirt_number=shirt_number,
            position_code=pos_code,
            position_label=pos_label,
            nationality=nationality,
            portrait_url=portrait_url,
            club_ownership_verified=True,
            ownership_note=f"Official club site for {club_name}",
            dedupe_key=make_player_dedupe_key(season, club_slug, full_name),
            payload_hash=compute_payload_hash(payload),
            validation_status=ValidationStatus.PENDING,
            raw_snapshot_hash=snapshot_hash,
        )


DEFAULT_VERIFIED_CLUB_SITE_CONFIGS: tuple[ClubSiteConfig, ...] = (
    ClubSiteConfig(
        club_slug="stade-abidjan",
        club_name="Stade d’Abidjan",
        squad_url="https://stadedabidjan.ci/equipes/equipe-senior",
        profile_url="https://stadedabidjan.ci/",
    ),
)
