"""Tests for PoliteHttpClient rate limiting, robots.txt enforcement, retries, and error logging."""

from __future__ import annotations

import unittest

from onze_scraper.contracts import ErrorLogRecord
from onze_scraper.http_client import HttpResponse, PoliteHttpClient, RetryConfig, RobotsPolicyChecker


class _DisallowSpecificRobots(RobotsPolicyChecker):
    def __init__(self, blocked_prefix: str) -> None:
        super().__init__("ONZE-Test/1.0")
        self.blocked_prefix = blocked_prefix

    def is_allowed(self, url: str) -> bool:
        return not url.startswith(self.blocked_prefix)


class TestPoliteHttpClient(unittest.TestCase):
    def test_retries_on_503_and_logs_attempts(self) -> None:
        attempts = 0
        sleeps: list[float] = []

        def flaky_transport(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
            nonlocal attempts
            attempts += 1
            if attempts < 3:
                return HttpResponse(url=url, status=503, body="Service Unavailable")
            return HttpResponse(url=url, status=200, body="<html>ok</html>")

        client = PoliteHttpClient(
            min_delay_seconds=0.0,
            retry_config=RetryConfig(max_attempts=3, base_delay_seconds=0.5),
            robots_checker=_DisallowSpecificRobots("https://blocked.example"),
            transport=flaky_transport,
            sleep_fn=lambda d: sleeps.append(d),
        )
        errors: list[ErrorLogRecord] = []
        resp = client.fetch("afad", "https://afad.ci/", errors_out=errors)

        self.assertIsNotNone(resp)
        self.assertEqual(resp.status, 200)
        self.assertEqual(attempts, 3)
        self.assertEqual(len(errors), 2)
        self.assertTrue(all(e.retryable and e.error_type == "HTTP503" for e in errors))
        self.assertEqual(len(sleeps), 2)

    def test_robots_disallow_prevents_fetch_and_logs_error(self) -> None:
        called = False

        def transport(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
            nonlocal called
            called = True
            return HttpResponse(url=url, status=200, body="should not happen")

        client = PoliteHttpClient(
            min_delay_seconds=0.0,
            robots_checker=_DisallowSpecificRobots("https://afad.ci/wp-admin"),
            transport=transport,
            sleep_fn=lambda _: None,
        )
        errors: list[ErrorLogRecord] = []
        resp = client.fetch("afad", "https://afad.ci/wp-admin/secret", errors_out=errors)

        self.assertIsNone(resp)
        self.assertFalse(called)
        self.assertEqual(len(errors), 1)
        self.assertEqual(errors[0].stage, "robots")

    def test_403_forbidden_is_never_bypassed_or_retried(self) -> None:
        attempts = 0

        def forbidden_transport(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
            nonlocal attempts
            attempts += 1
            return HttpResponse(url=url, status=403, body="Forbidden")

        client = PoliteHttpClient(
            min_delay_seconds=0.0,
            retry_config=RetryConfig(max_attempts=3, base_delay_seconds=0.1),
            robots_checker=_DisallowSpecificRobots("https://none.example"),
            transport=forbidden_transport,
            sleep_fn=lambda _: None,
        )
        errors: list[ErrorLogRecord] = []
        resp = client.fetch("club_site", "https://club.example/effectif", errors_out=errors)

        self.assertIsNone(resp)
        self.assertEqual(attempts, 1)
        self.assertEqual(len(errors), 1)
        self.assertFalse(errors[0].retryable)
        self.assertEqual(errors[0].error_type, "HTTP403")


if __name__ == "__main__":
    unittest.main()
