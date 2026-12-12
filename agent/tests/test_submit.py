"""Tests for the submit step (Chunk 39).

All tests use local fixture HTML pages — no Playwright, no network.

The ``click_submit`` and ``read_post_submit`` seams are injected so the tests
run against the fixture pages without a real browser.
"""

from __future__ import annotations

import pathlib
from typing import Any, Optional

from jobhuntz_agent.submit import (
    PostSubmitState,
    SubmitNetworkError,
    attempt_submit,
)

FIXTURES = pathlib.Path(__file__).parent / "fixtures" / "submit"

# ── Fake client ────────────────────────────────────────────────────────────────


class _FakeClient:
    def __init__(self) -> None:
        self.events: list[dict[str, Any]] = []

    def log_event(self, job_id, level, step, message, data=None):
        self.events.append({"step": step, "level": level, "message": message, "data": data or {}})

    def steps(self) -> list[str]:
        return [e["step"] for e in self.events]


# ── Seam builders ──────────────────────────────────────────────────────────────


def _click_ok(page: Any) -> None:
    """A click that succeeds silently."""


def _click_error(page: Any) -> None:
    raise SubmitNetworkError("connection timed out")


def _make_read(html_file: str, url: str, has_captcha: bool = False):
    """Return a read_post_submit seam that serves a fixture file."""
    text = (FIXTURES / html_file).read_text(encoding="utf-8")

    def _read(page: Any) -> PostSubmitState:
        return PostSubmitState(url=url, html=text, has_captcha=has_captcha)

    return _read


def _no_screenshot(page: Any) -> Optional[str]:
    return None


def _run(
    *,
    html_file: str,
    post_url: str,
    original_url: str = "https://acme.example.com/apply",
    has_captcha: bool = False,
    click=None,
    has_unresolved: bool = False,
    has_prior_attempt: bool = False,
) -> tuple[Any, _FakeClient]:
    client = _FakeClient()
    result = attempt_submit(
        page=object(),
        job_id="job-1",
        original_url=original_url,
        client=client,
        click_submit=click or _click_ok,
        read_post_submit=_make_read(html_file, post_url, has_captcha=has_captcha),
        screenshot_fn=_no_screenshot,
        uploader=None,
        user_id="user-1",
        has_unresolved=has_unresolved,
        has_prior_attempt=has_prior_attempt,
    )
    return result, client


# ── Tests ─────────────────────────────────────────────────────────────────────


def test_greenhouse_confirm_becomes_submitted():
    result, client = _run(
        html_file="greenhouse_confirm.html",
        post_url="https://job-boards.greenhouse.io/acmerobotics/confirmation/4817302",
    )
    assert result.status == "submitted"
    assert result.chime is False
    assert result.data is not None
    assert "4817302" in (result.data.get("confirmation_url") or "")
    assert "submitted" in client.steps()
    assert "submit_attempt" in client.steps()


def test_generic_thankyou_becomes_submitted():
    result, client = _run(
        html_file="generic_thankyou.html",
        post_url="https://careers.zenolabs.io/applied-thank-you",
    )
    assert result.status == "submitted"
    assert result.chime is False
    assert result.data is not None
    assert "submitted" in client.steps()


def test_validation_error_becomes_needs_human():
    result, client = _run(
        html_file="validation_error.html",
        post_url="https://acme.example.com/apply",
    )
    assert result.status == "needs_human"
    assert "resume" in result.message.lower() or "validation" in result.message.lower()
    assert "submit_validation_error" in client.steps()


def test_no_change_becomes_needs_human():
    result, client = _run(
        html_file="no_change.html",
        post_url="https://acme.example.com/apply",
        original_url="https://acme.example.com/apply",
    )
    assert result.status == "needs_human"
    assert "check your email" in result.message.lower()
    assert any(s in client.steps() for s in ("submit_unconfirmed",))


def test_captcha_after_submit_becomes_needs_human():
    result, client = _run(
        html_file="captcha_after_submit.html",
        post_url="https://acme.example.com/verify",
        has_captcha=True,
    )
    assert result.status == "needs_human"
    assert result.chime is True
    assert "captcha_after_submit" in client.steps()


def test_network_error_becomes_failed():
    result, client = _run(
        html_file="no_change.html",
        post_url="https://acme.example.com/apply",
        click=_click_error,
    )
    assert result.status == "failed"
    assert "network" in result.message.lower() or "timed out" in result.message.lower()
    assert "submit_failed" in client.steps()
    # submit_attempt IS written before the click
    assert "submit_attempt" in client.steps()


def test_prior_attempt_becomes_needs_human():
    client = _FakeClient()
    result = attempt_submit(
        page=object(),
        job_id="job-1",
        original_url="https://acme.example.com/apply",
        client=client,
        click_submit=_click_ok,
        read_post_submit=_make_read("no_change.html", "https://acme.example.com/apply"),
        screenshot_fn=_no_screenshot,
        uploader=None,
        user_id="user-1",
        has_prior_attempt=True,
    )
    assert result.status == "needs_human"
    assert "check your email" in result.message.lower()
    # Must NOT have clicked submit — no submit_attempt logged
    assert "submit_attempt" not in client.steps()


def test_unresolved_fields_prevents_submit():
    client = _FakeClient()
    result = attempt_submit(
        page=object(),
        job_id="job-1",
        original_url="https://acme.example.com/apply",
        client=client,
        click_submit=_click_ok,
        read_post_submit=_make_read("no_change.html", "https://acme.example.com/apply"),
        screenshot_fn=_no_screenshot,
        uploader=None,
        user_id="user-1",
        has_unresolved=True,
    )
    assert result.status == "needs_human"
    # Must NOT have written submit_attempt and must NOT have clicked
    assert "submit_attempt" not in client.steps()
    assert "unresolved" in result.message.lower() or "pending" in result.message.lower()
