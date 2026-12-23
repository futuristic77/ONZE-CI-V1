"""Respectful HTTP client with robots.txt enforcement, per-domain rate limiting, retries, and error logging."""

from __future__ import annotations

import codecs
import os
import random
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Callable, Mapping, Protocol

from onze_scraper.contracts import ErrorLogRecord


_CONTENT_TYPE_CHARSET_RE = re.compile(r"charset\s*=\s*['\"]?([a-zA-Z0-9._\-]+)['\"]?", re.IGNORECASE)
_HTML_META_CHARSET_RE = re.compile(
    rb"<meta[^>]+charset\s*=\s*['\"]?\s*([a-zA-Z0-9._\-]+)",
    re.IGNORECASE,
)


def decode_response_bytes(raw_bytes: bytes, content_type: str | None = None) -> str:
    """
    Decode HTTP response bytes using explicit Content-Type charset or HTML <meta charset>,
    falling back strictly to UTF-8, then Windows-1252/Latin-1 before lossy replacement.
    """
    candidates: list[str] = []
    if content_type:
        ct_match = _CONTENT_TYPE_CHARSET_RE.search(content_type)
        if ct_match:
            candidates.append(ct_match.group(1).strip())

    head = raw_bytes[:4096]
    meta_match = _HTML_META_CHARSET_RE.search(head)
    if meta_match:
        meta_charset = meta_match.group(1).decode("ascii", errors="ignore").strip()
        if meta_charset and meta_charset.lower() not in {c.lower() for c in candidates}:
            candidates.append(meta_charset)

    for default_enc in ("utf-8-sig", "utf-8"):
        if default_enc not in {c.lower() for c in candidates}:
            candidates.append(default_enc)

    for enc in candidates:
        try:
            codecs.lookup(enc)
            return raw_bytes.decode(enc, errors="strict")
        except (LookupError, UnicodeDecodeError):
            continue

    try:
        return raw_bytes.decode("cp1252", errors="strict")
    except UnicodeDecodeError:
        return raw_bytes.decode("utf-8", errors="replace")


@dataclass(slots=True)
class HttpResponse:
    url: str
    status: int
    body: str
    headers: dict[str, str] = field(default_factory=dict)
    content_type: str | None = None
    attempts: int = 1
    duration_ms: float = 0.0


def extract_http_published_at(headers: Mapping[str, str] | None) -> str | None:
    """Parse genuine Last-Modified HTTP header into UTC ISO-8601 when present; never fabricate."""
    if not headers:
        return None
    raw_lm = None
    for k, v in headers.items():
        if str(k).lower() == "last-modified" and v:
            raw_lm = str(v).strip()
            break
    if not raw_lm:
        return None
    try:
        dt = parsedate_to_datetime(raw_lm)
    except (TypeError, ValueError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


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


@dataclass(slots=True)
class RobotsCheckResult:
    allowed: bool
    origin: str
    error_type: str | None = None
    reason: str | None = None
    attempts: int = 1
    retryable: bool = False
    quarantined: bool = False


class RobotsPolicyChecker:
    """Fetches and caches robots.txt rules per origin using a strict fail-closed policy."""

    def __init__(
        self,
        user_agent: str,
        timeout_seconds: float = 8.0,
        *,
        max_attempts: int = 2,
        retry_delay_seconds: float = 0.5,
        transport: Callable[[str, dict[str, str], float], HttpResponse] | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.user_agent = user_agent
        self.timeout_seconds = timeout_seconds
        self.max_attempts = max(1, max_attempts)
        self.retry_delay_seconds = max(0.0, retry_delay_seconds)
        self._transport = transport
        self._sleep_fn = sleep_fn
        self._parsers: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self._origin_results: dict[str, RobotsCheckResult] = {}
        self._ssl_ctx = ssl.create_default_context()

    def _fetch_robots_txt(self, robots_url: str) -> HttpResponse:
        headers = {"User-Agent": self.user_agent}
        if self._transport is not None:
            return self._transport(robots_url, headers, self.timeout_seconds)
        req = urllib.request.Request(robots_url, headers=headers)
        with urllib.request.urlopen(req, timeout=self.timeout_seconds, context=self._ssl_ctx) as resp:
            content_type = resp.headers.get("Content-Type")
            raw = decode_response_bytes(resp.read(), content_type)
            return HttpResponse(
                url=robots_url,
                status=resp.status,
                body=raw,
                headers={k.lower(): v for k, v in resp.headers.items()},
                content_type=content_type,
            )

    def check_allowed(self, url: str) -> RobotsCheckResult:
        parsed = urllib.parse.urlparse(url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        if origin in self._origin_results:
            cached = self._origin_results[origin]
            if not cached.allowed:
                return cached
            parser = self._parsers.get(origin)
            if parser is None:
                return cached
            can = parser.can_fetch(self.user_agent, url)
            return RobotsCheckResult(
                allowed=can,
                origin=origin,
                error_type=None if can else "RobotsDisallowed",
                reason=None if can else f"URL disallowed by robots.txt for {self.user_agent}",
                attempts=cached.attempts,
                retryable=False,
                quarantined=False,
            )

        robots_url = f"{origin}/robots.txt"
        last_exc: Exception | None = None
        last_status: int | None = None

        for attempt in range(1, self.max_attempts + 1):
            try:
                resp = self._fetch_robots_txt(robots_url)
                status = resp.status
                if 200 <= status < 300:
                    rp = urllib.robotparser.RobotFileParser()
                    rp.set_url(robots_url)
                    rp.parse(resp.body.splitlines())
                    self._parsers[origin] = rp
                    self._origin_results[origin] = RobotsCheckResult(
                        allowed=True, origin=origin, attempts=attempt
                    )
                    can = rp.can_fetch(self.user_agent, url)
                    return RobotsCheckResult(
                        allowed=can,
                        origin=origin,
                        error_type=None if can else "RobotsDisallowed",
                        reason=None if can else f"URL disallowed by robots.txt for {self.user_agent}",
                        attempts=attempt,
                        retryable=False,
                        quarantined=False,
                    )
                if status in {404, 410}:
                    self._parsers[origin] = None
                    res = RobotsCheckResult(allowed=True, origin=origin, attempts=attempt)
                    self._origin_results[origin] = res
                    return res
                if status in {401, 403, 429}:
                    rp = urllib.robotparser.RobotFileParser()
                    rp.parse(["User-agent: *", "Disallow: /"])
                    self._parsers[origin] = rp
                    res = RobotsCheckResult(
                        allowed=False,
                        origin=origin,
                        error_type=f"RobotsHTTP{status}",
                        reason=f"robots.txt denied access with HTTP {status}; origin blocked",
                        attempts=attempt,
                        retryable=status == 429,
                        quarantined=True,
                    )
                    self._origin_results[origin] = res
                    return res

                # HTTP 5xx or unexpected status: retry limited times then fail closed & quarantine
                last_status = status
                last_exc = urllib.error.HTTPError(robots_url, status, f"HTTP {status}", resp.headers, None)
            except urllib.error.HTTPError as exc:
                if exc.code in {404, 410}:
                    self._parsers[origin] = None
                    res = RobotsCheckResult(allowed=True, origin=origin, attempts=attempt)
                    self._origin_results[origin] = res
                    return res
                if exc.code in {401, 403, 429}:
                    rp = urllib.robotparser.RobotFileParser()
                    rp.parse(["User-agent: *", "Disallow: /"])
                    self._parsers[origin] = rp
                    res = RobotsCheckResult(
                        allowed=False,
                        origin=origin,
                        error_type=f"RobotsHTTP{exc.code}",
                        reason=f"robots.txt denied access with HTTP {exc.code}; origin blocked",
                        attempts=attempt,
                        retryable=exc.code == 429,
                        quarantined=True,
                    )
                    self._origin_results[origin] = res
                    return res
                last_status = exc.code
                last_exc = exc
            except Exception as exc:
                last_exc = exc

            if attempt < self.max_attempts and self.retry_delay_seconds > 0:
                self._sleep_fn(self.retry_delay_seconds * attempt)

        # Strict fail-closed policy: never imply authorization on HTTP 5xx or network errors.
        err_type = f"RobotsHTTP{last_status}" if last_status is not None else f"Robots{type(last_exc).__name__}"
        res = RobotsCheckResult(
            allowed=False,
            origin=origin,
            error_type=err_type,
            reason=(
                f"robots.txt unreachable on {origin} after {self.max_attempts} attempt(s) "
                f"({last_exc}); source quarantined until authorization is verified"
            ),
            attempts=self.max_attempts,
            retryable=True,
            quarantined=True,
        )
        self._origin_results[origin] = res
        return res

    def is_allowed(self, url: str) -> bool:
        return self.check_allowed(url).allowed

    def get_last_result(self, url: str) -> RobotsCheckResult | None:
        parsed = urllib.parse.urlparse(url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        return self._origin_results.get(origin)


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
        self.robots_checker = robots_checker or RobotsPolicyChecker(self.user_agent, sleep_fn=sleep_fn)
        self._transport = transport
        self._sleep_fn = sleep_fn
        self._dynamic_renderer = dynamic_renderer
        self._ssl_ctx = ssl.create_default_context()

    def _default_transport(self, url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout, context=self._ssl_ctx) as resp:
            content_type = resp.headers.get("Content-Type")
            raw = decode_response_bytes(resp.read(), content_type)
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            return HttpResponse(
                url=url,
                status=resp.status,
                body=raw,
                headers=resp_headers,
                content_type=content_type,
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
        # Support subclasses overriding `is_allowed(url)` as well as native `check_allowed(url)`
        checker_type = type(self.robots_checker)
        if checker_type.is_allowed is not RobotsPolicyChecker.is_allowed:
            allowed = self.robots_checker.is_allowed(url)
            robots_res = None
        else:
            robots_res = self.robots_checker.check_allowed(url)
            allowed = robots_res.allowed

        if not allowed:
            if errors_out is not None:
                errors_out.append(
                    ErrorLogRecord(
                        source=source,
                        url=url,
                        stage="robots",
                        error_type=(robots_res.error_type if robots_res and robots_res.error_type else "RobotsDisallowed"),
                        error_message=(
                            robots_res.reason
                            if robots_res and robots_res.reason
                            else f"URL disallowed by robots.txt for {self.user_agent}"
                        ),
                        attempt=robots_res.attempts if robots_res else 1,
                        retryable=robots_res.retryable if robots_res else False,
                        context={
                            "quarantined": robots_res.quarantined if robots_res else False,
                            "origin": robots_res.origin if robots_res else None,
                        },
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
        fetch_started = time.monotonic()

        for attempt in range(1, self.retry_config.max_attempts + 1):
            self.rate_limiter.wait_for_slot(url)
            try:
                if use_dynamic_renderer:
                    if self._dynamic_renderer is None:
                        raise RuntimeError("Dynamic rendering requested but no Playwright renderer configured")
                    rendered = self._dynamic_renderer.render(url, self.user_agent)
                    rendered.attempts = attempt
                    rendered.duration_ms = round((time.monotonic() - fetch_started) * 1000.0, 1)
                    return rendered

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
                response.attempts = attempt
                response.duration_ms = round((time.monotonic() - fetch_started) * 1000.0, 1)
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
