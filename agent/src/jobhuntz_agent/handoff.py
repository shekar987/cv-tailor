"""Handoff events — Guardrail 4, Step 3 (Chunk 38).

When the safety gate finds pending questions or the browser hits a wall, this
module bridges to the user:

* ``emit_pending_questions`` writes one ``apply_events`` row per question so the
  Agent page can show Approve / Edit controls.

* ``notify_needs_human`` fires a Windows desktop notification (via ``winotify``)
  so Shekar is alerted immediately.  Missing or unsupported platform → silent
  no-op; the ``needs_human`` event in ``apply_events`` is the durable record.

No LLM.  No network calls beyond the existing ``ReportClient`` protocol.
"""

from __future__ import annotations

import sys
from typing import TYPE_CHECKING, Any, Optional

if TYPE_CHECKING:
    from .runner import ReportClient
    from .safety import SafetyResult


def emit_pending_questions(
    client: "ReportClient",
    job_id: str,
    safety_result: "SafetyResult",
) -> None:
    """Write one ``apply_events`` row per pending question.

    Each row uses level ``"warn"`` and step ``"needs_review"``.  The ``data``
    payload is ``PendingQuestion.to_dict()`` — the Agent-page UI reads it to
    render the Approve / Edit form.
    """
    for question in safety_result.pending:
        client.log_event(
            job_id,
            "warn",
            "needs_review",
            question.label,
            data=question.to_dict(),
        )


def notify_needs_human(
    log: Any,
    job_id: str,
    reason: str,
) -> None:
    """Show a Windows desktop notification when a human must take over.

    Uses ``winotify`` when available.  On non-Windows platforms or when the
    library is not installed, logs a warning and returns — the durable record is
    the ``needs_human`` event that the caller writes separately.
    """
    if sys.platform != "win32":
        log.warning("notify_needs_human_skipped", job_id=job_id, platform=sys.platform)
        return

    try:
        from winotify import Notification, audio  # type: ignore[import-not-found]

        toast = Notification(
            app_id="Jobhuntz Agent",
            title="Action required",
            msg=f"Job {job_id[:8]} needs you: {reason[:120]}",
            duration="short",
        )
        toast.set_audio(audio.Default, loop=False)
        toast.show()
        log.info("notify_needs_human_sent", job_id=job_id)
    except ImportError:
        log.warning("notify_needs_human_skipped", job_id=job_id, reason="winotify not installed")
    except Exception as exc:  # notification failure must never crash the run
        log.warning("notify_needs_human_failed", job_id=job_id, error=str(exc))
