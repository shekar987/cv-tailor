"""Tests for the safety gate (Chunk 38, Step 1).

20 fictional labels:
  - 11 sensitive (each returns a category, never filled automatically)
  - 9 ordinary (each returns None / gets filled without pause)

A job whose observation includes any sensitive field must move to needs_review,
and that field must NOT be filled.
"""

from __future__ import annotations

import pytest

from jobhuntz_agent.fields.sensitive import check_sensitive


# ── 11 sensitive labels with expected category ───────────────────────────────

SENSITIVE_CASES: list[tuple[str, str]] = [
    # label, expected_category
    ("Do you require a visa to work in the UK?", "right_to_work"),
    ("Are you eligible to work in the UK?", "right_to_work"),
    ("Will you require employer sponsorship to work here?", "sponsorship"),
    ("What are your salary expectations?", "salary"),
    ("Please state your expected salary", "salary"),
    ("Please indicate your gender", "equal_opportunities"),
    ("Ethnic origin", "equal_opportunities"),
    ("Do you have any disabilities?", "equal_opportunities"),
    ("Do you have any unspent criminal convictions?", "criminal_record"),
    ("Please tell us about yourself in your own words", "own_words_essay"),
    ("Please do not use AI tools to answer this question", "own_words_essay"),
]

# ── 9 ordinary labels — none should fire the gate ────────────────────────────

ORDINARY_CASES: list[str] = [
    "First name",
    "Last name",
    "Email address",
    "Phone number",
    "LinkedIn profile URL",
    "City of residence",
    "Highest level of education",
    "Years of experience",
    "How did you hear about this role?",
]


# ── Unit tests for check_sensitive() ─────────────────────────────────────────

class TestSensitiveDetection:
    @pytest.mark.parametrize("label,expected_category", SENSITIVE_CASES)
    def test_sensitive_label_detected(self, label: str, expected_category: str) -> None:
        result = check_sensitive(label=label)
        assert result is not None, f"Expected category {expected_category!r} for label {label!r}, got None"
        assert result == expected_category, (
            f"Label {label!r}: expected category {expected_category!r}, got {result!r}"
        )

    @pytest.mark.parametrize("label", ORDINARY_CASES)
    def test_ordinary_label_not_detected(self, label: str) -> None:
        result = check_sensitive(label=label)
        assert result is None, (
            f"Label {label!r} should not trigger the safety gate, but got {result!r}"
        )


class TestSensitiveFieldsNeverFilled:
    """A sensitive field must never be auto-filled; its category is returned instead."""

    @pytest.mark.parametrize("label,expected_category", SENSITIVE_CASES)
    def test_sensitive_field_returns_category_not_value(
        self, label: str, expected_category: str
    ) -> None:
        """When check_sensitive fires, the caller must pause — not fill."""
        category = check_sensitive(label=label)
        # Callers must treat any non-None result as "needs_you".
        assert category is not None
        assert isinstance(category, str)

    def test_no_overlap_between_sensitive_and_ordinary(self) -> None:
        """Sanity: no ordinary label accidentally matches a sensitive pattern."""
        for label in ORDINARY_CASES:
            assert check_sensitive(label=label) is None, (
                f"Ordinary label {label!r} incorrectly matches the safety gate"
            )

    @pytest.mark.parametrize("label,expected_category", SENSITIVE_CASES)
    def test_name_attribute_also_triggers(
        self, label: str, expected_category: str
    ) -> None:
        """The gate fires on name= attribute too, not only the visible label."""
        # Use the label as a name-attribute value (simulates hidden or SR-only label).
        result = check_sensitive(name=label)
        assert result is not None, (
            f"Expected gate to fire on name={label!r} for category {expected_category!r}"
        )

    @pytest.mark.parametrize("label,expected_category", SENSITIVE_CASES)
    def test_placeholder_also_triggers(
        self, label: str, expected_category: str
    ) -> None:
        """The gate fires on placeholder text too."""
        result = check_sensitive(placeholder=label)
        assert result is not None, (
            f"Expected gate to fire on placeholder={label!r} for category {expected_category!r}"
        )


class TestJobNeedsReviewOnSensitiveField:
    """When any sensitive field is found in an observation, the job must pause."""

    def test_needs_review_status_propagated(self) -> None:
        """check_sensitive(label) != None → caller marks status as needs_review."""
        # Simulate the runner's decision: if any field returns non-None, the job
        # status must be "needs_review".  This test verifies the contract without
        # importing the full runner.
        sensitive_label = "Do you have any unspent criminal convictions?"
        category = check_sensitive(label=sensitive_label)
        assert category is not None
        # In the runner: fill_result.needs_you > 0  →  status = "needs_review"
        # Here we assert the predicate that drives that branch.
        needs_review = category is not None
        assert needs_review is True

    def test_no_pause_for_ordinary_fields_only(self) -> None:
        """When all fields are ordinary, needs_review is NOT triggered."""
        for label in ORDINARY_CASES:
            category = check_sensitive(label=label)
            assert category is None, (
                f"Ordinary label {label!r} should not trigger needs_review"
            )
        # All None → no pause needed.
        needs_review = any(check_sensitive(label=lbl) for lbl in ORDINARY_CASES)
        assert needs_review is False
