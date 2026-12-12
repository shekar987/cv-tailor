"""Submit step — Chunk 39.

``attempt_submit`` is the single entry point called by the runner when
``effective_mode == "submit"`` and all pre-flight checks pass.

Design rules
------------
* Idempotent: writes ``submit_attempt`` BEFORE clicking so a re-run with
  ``has_prior_attempt=True`` returns ``needs_human`` immediately (the user
  must verify the inbox before we retry).
* No CAPTCHA evasion: a CAPTCHA after submit becomes ``needs_human`` + chime.
* Deterministic confirmation: regex-based, no LLM.
* Circular-import safe: defines its own ``SubmitResult`` dataclass; the runner
  converts it to its own ``RunResult``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

# ── Regexes ────────────────────────────────────────────────────────────────────

# Greenhouse confirmation URL: job-boards.greenhouse.io/<board>/confirmation/<id>
_GH_CONFIRM_RE = re.compile(
    r"job-boards(?:\.eu)?\.greenhouse\.io/[^/]+/confirmation/\d+",
    re.IGNORECASE,
)

# Generic "thank you / submitted / received" text anywhere on the page.
_THANKYOU_RE = re.compile(
    r"thank\s+you\s+for\s+applying"
    r"|your\s+application\s+has\s+been\s+submitted"
    r"|application\s+received"
    r"|we.ve\s+received\s+your\s+application",
    re.IGNORECASE,
)

# Inline validation error — a [role=alert] div or .error-message span present.
_ERROR_RE = re.compile(
    r'role\s*=\s*["\']alert["\']'
    r'|class\s*=\s*["\'][^"\']*error[-_]?message[^"\']*["\']',
    re.IGNORECASE,
)

# reCAPTCHA iframe src or .g-recaptcha div
_CAPTCHA_RE = re.compile(
    r"google\.com/recaptcha"
    r"|g-recaptcha",
    re.IGNORECASE,
)


# ── Exceptions ─────────────────────────────────────────────────────────────────


class SubmitNetworkError(Exception):
    """Raised by the ``click_submit`` seam on network / navigation failure."""


# ── Data objects ───────────────────────────────────────────────────────────────


@dataclass
class PostSubmitState:
    """State read from the page after clicking Submit."""

    url: str
    html: str
    has_captcha: bool = False


@dataclass
class SubmitResult:
    """Return value of ``attempt_submit``.

    Mirrors ``RunResult`` without importing from runner.py (circular import
    prevention: runner imports submit, so submit must not import runner).
    """

    status: str  # submitted | needs_human | failed
    data: Optional[dict] = None
    message: str = ""
    chime: bool = False  # True when a human must be alerted immediately


# ── Core logic ─────────────────────────────────────────────────────────────────


def attempt_submit(
    page: Any,
    job_id: str,
    original_url: str,
    client: Any,
    *,
    click_submit: Callable[[Any], None],
    read_post_submit: Callable[[Any], PostSubmitState],
    screenshot_fn: Callable[[Any], Optional[str]],
    uploader: Any,
    user_id: str,
    has_unresolved: bool = False,
    has_prior_attempt: bool = False,
    log: Any = None,
) -> SubmitResult:
    """Click Submit and confirm the outcome.

    Parameters
    ----------
    page:
        Live Playwright page (or a fake in tests).
    job_id:
        The ``apply_jobs`` row id — written into every event.
    original_url:
        The URL the form was at before clicking Submit.
    client:
        A ``ReportClient``-shaped object (has ``log_event``).
    click_submit:
        Injected seam — clicks the Submit button and waits for navigation.
        Raises ``SubmitNetworkError`` on failure.
    read_post_submit:
        Injected seam — reads the page state after the click.
    screenshot_fn:
        Called after navigation; returns the uploaded storage path or None.
    uploader:
        Passed through to screenshot_fn if the seam needs it (unused by the
        default real implementation — the seam already closes over it).
    user_id:
        Written into the screenshot filename.
    has_unresolved:
        True when the safety gate found pending questions that were never
        approved.  The agent never submits in this state.
    has_prior_attempt:
        True when a previous ``submit_attempt`` event exists for this job.
        The agent stops immediately and asks the user to check their inbox.
    log:
        Optional structlog-shaped logger; silenced when None.
    """
    _log = log or _NullLog()

    # ── Gate 1: unresolved safety questions ────────────────────────────────────
    if has_unresolved:
        _log.warning("submit_blocked_unresolved", job_id=job_id)
        return SubmitResult(
            status="needs_human",
            message="Unresolved fields — answer the pending questions before submitting.",
        )

    # ── Gate 2: prior attempt — idempotency guard ───────────────────────────────
    if has_prior_attempt:
        _log.warning("submit_blocked_prior_attempt", job_id=job_id)
        return SubmitResult(
            status="needs_human",
            message="Check your email before retrying — a previous submission attempt was recorded.",
        )

    # ── Write the durable attempt record BEFORE clicking ───────────────────────
    client.log_event(
        job_id,
        "info",
        "submit_attempt",
        "About to click the Submit button.",
        data={"original_url": original_url},
    )

    # ── Click ──────────────────────────────────────────────────────────────────
    try:
        click_submit(page)
    except SubmitNetworkError as exc:
        _log.error("submit_network_error", job_id=job_id, error=str(exc))
        client.log_event(
            job_id,
            "error",
            "submit_failed",
            f"Network error while clicking Submit: {exc}",
        )
        return SubmitResult(
            status="failed",
            message=f"Network error while submitting: {exc}",
        )

    # ── Read post-submit state ──────────────────────────────────────────────────
    state = read_post_submit(page)

    # ── Screenshot ──────────────────────────────────────────────────────────────
    confirm_path = screenshot_fn(page)

    # ── CAPTCHA appeared after submit ───────────────────────────────────────────
    if state.has_captcha or _CAPTCHA_RE.search(state.html):
        client.log_event(
            job_id,
            "warn",
            "captcha_after_submit",
            "A CAPTCHA appeared after clicking Submit — human action required.",
            data={"url": state.url},
        )
        return SubmitResult(
            status="needs_human",
            data=_make_data(confirm_path, state.url),
            message="A CAPTCHA appeared after submitting — please complete it manually.",
            chime=True,
        )

    # ── Greenhouse confirmation URL ─────────────────────────────────────────────
    if _GH_CONFIRM_RE.search(state.url):
        client.log_event(
            job_id,
            "info",
            "submitted",
            "Greenhouse confirmation page reached.",
            data={"confirmation_url": state.url},
        )
        return SubmitResult(
            status="submitted",
            data=_make_data(confirm_path, state.url),
            message="Application submitted — Greenhouse confirmation page reached.",
        )

    # ── Generic thank-you text ──────────────────────────────────────────────────
    if _THANKYOU_RE.search(state.html):
        client.log_event(
            job_id,
            "info",
            "submitted",
            "Thank-you text found on the post-submit page.",
            data={"confirmation_url": state.url},
        )
        return SubmitResult(
            status="submitted",
            data=_make_data(confirm_path, state.url),
            message="Application submitted — thank-you text confirmed.",
        )

    # ── Inline validation error ─────────────────────────────────────────────────
    if _ERROR_RE.search(state.html):
        # Extract the first error text to surface in the message.
        error_text = _extract_error_text(state.html)
        client.log_event(
            job_id,
            "warn",
            "submit_validation_error",
            f"The form showed a validation error: {error_text}",
            data={"url": state.url, "error_text": error_text},
        )
        return SubmitResult(
            status="needs_human",
            data=_make_data(confirm_path, state.url),
            message=f"The form showed a validation error: {error_text}",
        )

    # ── URL unchanged — submission may not have gone through ───────────────────
    if _urls_match(state.url, original_url):
        client.log_event(
            job_id,
            "warn",
            "submit_unconfirmed",
            "The URL did not change after clicking Submit.",
            data={"url": state.url},
        )
        return SubmitResult(
            status="needs_human",
            data=_make_data(confirm_path, state.url),
            message="Submission unconfirmed: check your email",
        )

    # ── Fallthrough — URL changed but no confirmation detected ─────────────────
    client.log_event(
        job_id,
        "warn",
        "submit_unconfirmed",
        "The page changed but no confirmation text was found.",
        data={"url": state.url},
    )
    return SubmitResult(
        status="needs_human",
        data=_make_data(confirm_path, state.url),
        message="Submission unconfirmed: check your email",
    )


# ── Helpers ────────────────────────────────────────────────────────────────────


def _make_data(screenshot_path: Optional[str], confirmation_url: str) -> Optional[dict]:
    d: dict = {}
    if screenshot_path:
        d["screenshot_path"] = screenshot_path
    if confirmation_url:
        d["confirmation_url"] = confirmation_url
    return d or None


def _urls_match(a: str, b: str) -> bool:
    """Compare URLs ignoring trailing slashes and fragments."""
    return a.rstrip("/#?") == b.rstrip("/#?")


_ERROR_TEXT_RE = re.compile(
    r'class\s*=\s*["\'][^"\']*error[-_]?message[^"\']*["\'][^>]*>([^<]+)',
    re.IGNORECASE,
)
_ALERT_TEXT_RE = re.compile(
    r'role\s*=\s*["\']alert["\'][^>]*>.*?<[^/][^>]*>([^<]+)',
    re.IGNORECASE | re.DOTALL,
)


def _extract_error_text(html: str) -> str:
    """Pull the first visible error message from raw HTML, best-effort."""
    m = _ERROR_TEXT_RE.search(html)
    if m:
        return m.group(1).strip()
    m = _ALERT_TEXT_RE.search(html)
    if m:
        return m.group(1).strip()
    return "Validation error — check the form."


class _NullLog:
    def info(self, *a: Any, **k: Any) -> None: ...
    def warning(self, *a: Any, **k: Any) -> None: ...
    def error(self, *a: Any, **k: Any) -> None: ...
    def debug(self, *a: Any, **k: Any) -> None: ...
