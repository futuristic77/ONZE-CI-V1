"""ONZE CI — Ligue 1 Ivoirienne scraping & provider-swappable ingestion package."""

from onze_scraper.contracts import (
    ClubRecord,
    CollectionBundle,
    DiscrepancyRecord,
    ErrorLogRecord,
    MatchRecord,
    PlayerRecord,
    RawSnapshot,
    SourcePriority,
    SportsDataProvider,
    StandingRecord,
    ValidationStatus,
)

__all__ = [
    "ClubRecord",
    "CollectionBundle",
    "DiscrepancyRecord",
    "ErrorLogRecord",
    "MatchRecord",
    "PlayerRecord",
    "RawSnapshot",
    "SourcePriority",
    "SportsDataProvider",
    "StandingRecord",
    "ValidationStatus",
]
