"""Respectful HTTP client with robots.txt enforcement, per-domain rate limiting, retries, and error logging."""

from __future__ import annotations

import os
import random
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from dataclasses import dataclass, field
from typing import Callable, Protocol

from onze_scraper.contracts import ErrorLogRecord


@dataclass(slots=True)
class HttpResponse:
    url: str
    status: int
    body: str
    headers: dict[str, str] = field(default_factory=dict)
    content_type: str | None = None


class DynamicRenderer(Protocol):
    """Optional Playwright hook used ONLY if a page is genuinely client-rendered."""

    def render(self, url: str, user_agent: str) -> HttpResponse:
        ...


class DomainRateLimiter:
    """Simple synchronous per-domain rate limiter."""

    def __init__(self, min_interval_seconds: float = 2.0, sleep_fn: Callable[[float], None] = time.sleep) -> None:
        self.min_interval_seconds = max(0.0, min_interval_seconds)
        self._sleep_fn = sleep_fn
        self._last_request_at: dict[str, float] = {}

    def wait_for_slot(self, url: str) -> float:
        domain = urllib.parse.urlparse(url).netloc.lower()
        now = time.monotonic()
        last = self._last_request_at.get(domain)
        waited = 0.0
        if last is not None and self.min_interval_seconds > 0:
            elapsed = now - last
            if elapsed < self.min_interval_seconds:
                waited = self.min_interval_seconds - elapsed
                self._sleep_fn(waited)
        self._last_request_at[domain] = time.monotonic()
        return waited


class RobotsPolicyChecker:
    """Fetches and caches robots.txt rules per origin without bypassing protections."""

    def __init__(self, user_agent: str, timeout_seconds: float = 8.0) -> None:
        self.user_agent = user_agent
        self.timeout_seconds = timeout_seconds
        self._parsers: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self._ssl_ctx = ssl.create_default_context()

    def is_allowed(self, url: str) -> bool:
        parsed = urllib.parse.urlparse(url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        if origin not in self._parsers:
            robots_url = f"{origin}/robots.txt"
            rp = urllib.robotparser.RobotFileParser()
            rp.set_url(robots_url)
            try:
                req = urllib.request.Request(robots_url, headers={"User-Agent": self.user_agent})
                with urllib.request.urlopen(req, timeout=self.timeout_seconds, context=self._ssl_ctx) as resp:
                    lines = resp.read().decode("utf-8", errors="replace").splitlines()
                rp.parse(lines)
                self._parsers[origin] = rp
            except urllib.error.HTTPError as exc:
                # Standard HTTP semantics: 404 on robots.txt implies no explicit disallow rules;
                # 401/403/429 denies scraping safely.
                if exc.code in {401, 403, 429}:
                    rp.parse(["User-agent: *", "Disallow: /"])
                    self._parsers[origin] = rp
                else:
                    self._parsers[origin] = None
            except Exception:
                # Fail-open only on missing robots.txt? Better: allow public fetch if unreachable or log cleanly.
                self._parsers[origin] = None

        parser = self._parsers.get(origin)
        if parser is None:
            return True
        return parser.can_fetch(self.user_agent, url)


@dataclass(slots=True)
class RetryConfig:
    max_attempts: int = 3
    base_delay_seconds: float = 1.0
    max_delay_seconds: float = 8.0
    retryable_status_codes: frozenset[int] = frozenset({429, 500, 502, 503, 504})


class PoliteHttpClient:
    """Respectful HTTP fetcher enforcing robots.txt, rate limits, exponential retries, and error logs."""

    def __init__(
        self,
        user_agent: str | None = None,
        min_delay_seconds: float | None = None,
        retry_config: RetryConfig | None = None,
        timeout_seconds: float = 15.0,
        robots_checker: RobotsPolicyChecker | None = None,
        transport: Callable[[str, dict[str, str], float], HttpResponse] | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        dynamic_renderer: DynamicRenderer | None = None,
    ) -> None:
        self.user_agent = user_agent or os.environ.get(
            "ONZE_SCRAPER_USER_AGENT",
            "ONZE-CI-Ligue1-Collector/1.0 (+https://onze-ci.local)",
        )
        delay = (
            min_delay_seconds
            if min_delay_seconds is not None
            else float(os.environ.get("ONZE_SCRAPER_MIN_DELAY_SECONDS", "2.0"))
        )
        self.rate_limiter = DomainRateLimiter(min_interval_seconds=delay, sleep_fn=sleep_fn)
        self.retry_config = retry_config or RetryConfig()
        self.timeout_seconds = timeout_seconds
        self.robots_checker = robots_checker or RobotsPolicyChecker(self.user_agent)
        self._transport = transport
        self._sleep_fn = sleep_fn
        self._dynamic_renderer = dynamic_renderer
        self._ssl_ctx = ssl.create_default_context()

    def _default_transport(self, url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout, context=self._ssl_ctx) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            return HttpResponse(
                url=url,
                status=resp.status,
                body=raw,
                headers=resp_headers,
                content_type=resp.headers.get("Content-Type"),
            )

    def fetch(
        self,
        source: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        use_dynamic_renderer: bool = False,
        errors_out: list[ErrorLogRecord] | None = None,
    ) -> HttpResponse | None:
        if not self.robots_checker.is_allowed(url):
            if errors_out is not None:
                errors_out.append(
                    ErrorLogRecord(
                        source=source,
                        url=url,
                        stage="robots",
                        error_type="RobotsDisallowed",
                        error_message=f"URL disallowed by robots.txt for {self.user_agent}",
                        attempt=1,
                        retryable=False,
                    )
                )
            return None

        req_headers = {
            "User-Agent": self.user_agent,
            "Accept": "text/html,application/json;q=0.9,*/*;q=0.8",
            "Accept-Language": "fr-CI,fr;q=0.9,en;q=0.7",
        }
        if headers:
            req_headers.update(headers)

        transport_fn = self._transport or self._default_transport

        for attempt in range(1, self.retry_config.max_attempts + 1):
            self.rate_limiter.wait_for_slot(url)
            try:
                if use_dynamic_renderer:
                    if self._dynamic_renderer is None:
                        raise RuntimeError("Dynamic rendering requested but no Playwright renderer configured")
                    return self._dynamic_renderer.render(url, self.user_agent)

                response = transport_fn(url, req_headers, self.timeout_seconds)
                if response.status in self.retry_config.retryable_status_codes:
                    raise urllib.error.HTTPError(
                        url, response.status, f"Retryable HTTP {response.status}", response.headers, None
                    )
                if response.status >= 400:
                    if errors_out is not None:
                        errors_out.append(
                            ErrorLogRecord(
                                source=source,
                                url=url,
                                stage="fetch",
                                error_type=f"HTTP{response.status}",
                                error_message=f"Non-retryable HTTP status {response.status}",
                                attempt=attempt,
                                retryable=False,
                            )
                        )
                    return None
                return response
            except urllib.error.HTTPError as exc:
                is_retryable = exc.code in self.retry_config.retryable_status_codes
                if errors_out is not None:
                    errors_out.append(
                        ErrorLogRecord(
                            source=source,
                            url=url,
                            stage="fetch",
                            error_type=f"HTTP{exc.code}",
                            error_message=str(exc.reason or exc),
                            attempt=attempt,
                            retryable=is_retryable,
                        )
                    )
                # Never bypass 401/403 protections
                if not is_retryable or attempt >= self.retry_config.max_attempts:
                    return None
            except Exception as exc:
                is_retryable = not isinstance(exc, RuntimeError)
                if errors_out is not None:
                    errors_out.append(
                        ErrorLogRecord(
                            source=source,
                            url=url,
                            stage="fetch",
                            error_type=type(exc).__name__,
                            error_message=str(exc),
                            attempt=attempt,
                            retryable=is_retryable,
                        )
                    )
                if not is_retryable or attempt >= self.retry_config.max_attempts:
                    return None

            delay = min(
                self.retry_config.max_delay_seconds,
                self.retry_config.base_delay_seconds * (2 ** (attempt - 1)),
            )
            jitter = random.uniform(0.0, 0.25 * delay)
            self._sleep_fn(delay + jitter)

        return None
