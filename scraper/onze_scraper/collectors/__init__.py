"""Independent collectors package exports."""

from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.api_football import ApiFootballControlCollector
from onze_scraper.collectors.base import BaseCollector
from onze_scraper.collectors.club_sites import ClubSiteConfig, ClubSitesCollector
from onze_scraper.collectors.gsa import GsaCollector
from onze_scraper.collectors.sofascore import SofaScoreAuthorizationConfig, SofaScoreReferenceSource
from onze_scraper.collectors.tennamic import TennamicCollector

__all__ = [
    "AfadCollector",
    "ApiFootballControlCollector",
    "BaseCollector",
    "ClubSiteConfig",
    "ClubSitesCollector",
    "GsaCollector",
    "SofaScoreAuthorizationConfig",
    "SofaScoreReferenceSource",
    "TennamicCollector",
]
