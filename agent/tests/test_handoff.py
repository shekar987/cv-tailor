"""Tests for handoff.py (Chunk 38, Step 3).

Verifies that:
- emit_pending_questions writes one event per PendingQuestion with the correct
  level, step, message and data payload.
- An empty SafetyResult emits nothing.
- notify_needs_human completes without raising even when winotify is absent.
"""

from __future__ import annotations

import sys
from unittest.mock import MagicMock, patch

from jobhuntz_agent.handoff import emit_pending_questions, notify_needs_human
from jobhuntz_agent.safety import PendingQuestion, SafetyResult

from conftest import FakeClient, NullLogger


# ── helpers ───────────────────────────────────────────────────────────────────

def _make_question(index: int = 0, category: str = "salary") -> PendingQuestion:
    return PendingQuestion(
        element_index=index,
        label=f"Salary expectations {index}",
        name=f"salary_{index}",
        placeholder="e.g. £50,000",
        category=category,
        help_text="Only you can decide.",
        proposed_answer=None,
    )


def _make_rtw_question(index: int = 0, proposed: str = "Yes") -> PendingQuestion:
    return PendingQuestion(
        element_index=index,
        label="Do you require a visa to work in the UK?",
        name="right_to_work",
        placeholder="",
        category="right_to_work",
        help_text="Your saved answer is shown below.",
        proposed_answer=proposed,
    )


# ── emit_pending_questions ────────────────────────────────────────────────────

class TestEmitPendingQuestions:
    def test_no_questions_emits_nothing(self) -> None:
        client = FakeClient()
        result = SafetyResult()
        emit_pending_questions(client, "job-1", result)
        assert client.events == []

    def test_one_question_emits_one_event(self) -> None:
        client = FakeClient()
        q = _make_question(index=3)
        result = SafetyResult(pending=[q])
        emit_pending_questions(client, "job-1", result)
        assert len(client.events) == 1
        job_id, level, step, message = client.events[0]
        assert job_id == "job-1"
        assert level == "warn"
        assert step == "needs_review"
        assert message == q.label

    def test_multiple_questions_emit_multiple_events(self) -> None:
        client = FakeClient()
        questions = [_make_question(i) for i in range(3)]
        result = SafetyResult(pending=questions)
        emit_pending_questions(client, "job-7", result)
        assert len(client.events) == 3

    def test_event_labels_match_questions(self) -> None:
        client = FakeClient()
        q1 = _make_question(0, "salary")
        q2 = _make_rtw_question(1)
        result = SafetyResult(pending=[q1, q2])
        emit_pending_questions(client, "job-X", result)
        messages = [e[3] for e in client.events]
        assert messages[0] == q1.label
        assert messages[1] == q2.label

    def test_all_events_have_needs_review_step(self) -> None:
        client = FakeClient()
        questions = [_make_question(i) for i in range(5)]
        result = SafetyResult(pending=questions)
        emit_pending_questions(client, "job-5", result)
        for _, _, step, _ in client.events:
            assert step == "needs_review"

    def test_all_events_have_warn_level(self) -> None:
        client = FakeClient()
        result = SafetyResult(pending=[_make_question(0)])
        emit_pending_questions(client, "job-X", result)
        assert client.events[0][1] == "warn"


class TestEmitPendingQuestionsDataPayload:
    """FakeClient doesn't store data, but we can verify the call signature by
    patching log_event and inspecting the kwargs."""

    def test_data_payload_contains_to_dict(self) -> None:
        from unittest.mock import MagicMock

        client = MagicMock()
        client.log_event.return_value = "evt-id"

        q = _make_rtw_question(index=4, proposed="No sponsorship required.")
        result = SafetyResult(pending=[q])
        emit_pending_questions(client, "job-data", result)

        client.log_event.assert_called_once()
        _, kwargs = client.log_event.call_args
        # positional call: (job_id, level, step, message, data=...)
        # the data kwarg should equal question.to_dict()
        assert kwargs.get("data") == q.to_dict()

    def test_to_dict_has_expected_keys(self) -> None:
        q = _make_question(0)
        d = q.to_dict()
        expected_keys = {
            "element_index",
            "label",
            "name",
            "placeholder",
            "category",
            "help_text",
            "proposed_answer",
        }
        assert set(d.keys()) == expected_keys

    def test_proposed_answer_in_payload_when_set(self) -> None:
        q = _make_rtw_question(proposed="I have full right to work.")
        d = q.to_dict()
        assert d["proposed_answer"] == "I have full right to work."

    def test_proposed_answer_none_when_not_set(self) -> None:
        q = _make_question()
        d = q.to_dict()
        assert d["proposed_answer"] is None


# ── notify_needs_human ────────────────────────────────────────────────────────

class TestNotifyNeedsHuman:
    def test_non_windows_does_not_raise(self) -> None:
        log = NullLogger()
        with patch.object(sys, "platform", "linux"):
            # Should complete without error.
            notify_needs_human(log, "job-1", "Login wall detected.")

    def test_import_error_does_not_raise(self) -> None:
        """When winotify is not installed, the function must not raise."""
        log = NullLogger()
        with patch.object(sys, "platform", "win32"):
            with patch("builtins.__import__", side_effect=ImportError("no winotify")):
                notify_needs_human(log, "job-1", "Login wall.")

    def test_notification_error_does_not_raise(self) -> None:
        """Even if winotify.show() raises, the function must swallow it."""
        log = NullLogger()
        mock_notification = MagicMock()
        mock_notification.return_value.show.side_effect = RuntimeError("toast failed")
        mock_audio = MagicMock()

        fake_winotify = MagicMock()
        fake_winotify.Notification = mock_notification
        fake_winotify.audio = mock_audio

        with patch.object(sys, "platform", "win32"):
            with patch.dict("sys.modules", {"winotify": fake_winotify}):
                notify_needs_human(log, "job-1", "CAPTCHA.")

    def test_windows_with_winotify_calls_show(self) -> None:
        """On Windows with winotify present, Notification.show() is called."""
        log = NullLogger()
        mock_notification_instance = MagicMock()
        mock_notification_class = MagicMock(return_value=mock_notification_instance)
        mock_audio = MagicMock()

        fake_winotify = MagicMock()
        fake_winotify.Notification = mock_notification_class
        fake_winotify.audio = mock_audio

        with patch.object(sys, "platform", "win32"):
            with patch.dict("sys.modules", {"winotify": fake_winotify}):
                notify_needs_human(log, "job-notify", "Login wall.")

        mock_notification_instance.show.assert_called_once()
