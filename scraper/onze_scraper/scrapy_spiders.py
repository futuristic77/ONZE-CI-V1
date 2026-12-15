"""Optional Scrapy spider orchestration reusing the independent collectors and BeautifulSoup parsers."""

from __future__ import annotations

from typing import Any

from onze_scraper.canonical import compute_sha256
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import RawSnapshot, ValidationStatus

try:
    import scrapy  # type: ignore

    HAS_SCRAPY = True
except ImportError:  # pragma: no cover - optional when running lightweight stdlib tests
    scrapy = None
    HAS_SCRAPY = False


if HAS_SCRAPY and scrapy is not None:  # pragma: no cover

    class OnzeLigue1ScrapySpider(scrapy.Spider):
        """
        Respectful Scrapy spider obeying ROBOTSTXT_OBEY and AutoThrottle,
        delegating HTML extraction to AfadCollector and TennamicCollector.
        """

        name = "onze_ligue1"
        custom_settings = {
            "ROBOTSTXT_OBEY": True,
            "DOWNLOAD_DELAY": 2.0,
            "CONCURRENT_REQUESTS_PER_DOMAIN": 1,
            "AUTOTHROTTLE_ENABLED": True,
            "RETRY_ENABLED": True,
            "RETRY_TIMES": 3,
            "USER_AGENT": "ONZE-CI-Ligue1-Collector/1.0 (+https://onze-ci.local)",
        }

        def __init__(self, season: str = "2025-2026", *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, **kwargs)
            self.season = season
            self.afad_collector = AfadCollector()
            self.tennamic_collector = TennamicCollector()

        def start_requests(self) -> Any:
            yield scrapy.Request("https://10namic.ci/competitions/ligue-1", callback=self.parse_tennamic)
            yield scrapy.Request("https://afad.ci/", callback=self.parse_afad_home)
            yield scrapy.Request("https://afad.ci/equipe/", callback=self.parse_afad_squad)

        def parse_tennamic(self, response: Any) -> Any:
            snap = RawSnapshot(
                source="10namic",
                url=response.url,
                season=self.season,
                content_hash=compute_sha256(response.text),
                http_status=response.status,
                raw_html=response.text,
                validation_status=ValidationStatus.PENDING,
            )
            standings, clubs, matches = self.tennamic_collector.parse_competition_html(
                response.text,
                url=response.url,
                season=self.season,
                snapshot_hash=snap.content_hash,
            )
            yield {"snapshot": snap, "standings": standings, "clubs": clubs, "matches": matches}

        def parse_afad_home(self, response: Any) -> Any:
            snap = RawSnapshot(
                source="afad",
                url=response.url,
                season=self.season,
                content_hash=compute_sha256(response.text),
                http_status=response.status,
                raw_html=response.text,
                validation_status=ValidationStatus.PENDING,
            )
            standings, clubs = self.afad_collector.parse_standings_html(
                response.text,
                url=response.url,
                season=self.season,
                snapshot_hash=snap.content_hash,
            )
            yield {"snapshot": snap, "standings": standings, "clubs": clubs}

        def parse_afad_squad(self, response: Any) -> Any:
            snap = RawSnapshot(
                source="afad",
                url=response.url,
                season=self.season,
                content_hash=compute_sha256(response.text),
                http_status=response.status,
                raw_html=response.text,
                validation_status=ValidationStatus.PENDING,
            )
            players = self.afad_collector.parse_squad_html(
                response.text,
                url=response.url,
                season=self.season,
                snapshot_hash=snap.content_hash,
            )
            yield {"snapshot": snap, "players": players}
else:

    class OnzeLigue1ScrapySpider:  # type: ignore[no-redef]
        """Placeholder exposing clear message if Scrapy is not installed."""

        name = "onze_ligue1"

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            raise RuntimeError("Scrapy is not installed. Install dependencies from scraper/requirements.txt.")
