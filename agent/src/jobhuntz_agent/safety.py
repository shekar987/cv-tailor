"""Safety gate — Guardrail 4 (Chunk 38, Step 2).

A *PendingQuestion* is one field the agent must NOT fill automatically.
``check_observation`` scans every field in a PageObservation and returns a
list of pending questions.  Callers that find a non-empty list must:

  1. Write one ``apply_events`` row per question (see Step 3 / handoff.py).
  2. Move the job to ``needs_review`` status.
  3. Never fill that field until the user approves it on the Agent page.

Right-to-work and sponsorship answers come ONLY from the fixed bank text in
the profile; this module exposes ``bank_answer_for`` to retrieve them.

No LLM.  No network calls.  Pure in-process logic.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from .browser.observer import ObservedElement, PageObservation
from .fields.profile_bank import ProfileBank
from .fields.sensitive import check_sensitive


# ── Help text shown to the user on the Agent page ────────────────────────────

_HELP: dict[str, str] = {
    "right_to_work": (
        "This question asks about your right to work in the UK. "
        "Your saved eligibility answer is shown below — review it and approve "
        "or edit before the agent submits."
    ),
    "sponsorship": (
        "This question asks whether you need visa sponsorship. "
        "Your saved eligibility answer is shown below — review it and approve "
        "or edit before the agent submits."
    ),
    "salary": (
        "This question asks about your salary expectations. "
        "Only you can decide what to enter here."
    ),
    "equal_opportunities": (
        "This is an equal-opportunities monitoring question. "
        "Your answer is voluntary and confidential. "
        "Review the question and choose your answer before the agent continues."
    ),
    "criminal_record": (
        "This question asks about criminal convictions or background checks. "
        "Only you can answer this."
    ),
    "own_words_essay": (
        "This question asks for a personal written answer. "
        "AI-generated responses are not allowed here — please write your own."
    ),
    "date_of_birth": (
        "This question asks for your date of birth. "
        "Only you can supply this personal information."
    ),
    "home_address": (
        "This question asks for your home address. "
        "Only you can supply this personal information."
    ),
}

# Answer-bank keys that map to each topic (topics without a fixed key → None).
_BANK_KEY: dict[str, Optional[str]] = {
    "right_to_work": "right_to_work",
    "sponsorship": "sponsorship",
    "salary": None,
    "equal_opportunities": None,
    "criminal_record": None,
    "own_words_essay": None,
    "date_of_birth": None,
    "home_address": None,
}


@dataclass
class PendingQuestion:
    """One field the agent paused on and is waiting for a human to approve."""

    # The form element that triggered the pause.
    element_index: int
    label: str
    name: str
    placeholder: str

    # Which Guardrail-4 topic fired.
    category: str

    # Human-readable explanation shown on the Agent page.
    help_text: str

    # The proposed answer from the fixed bank, or None when there is none.
    # The user sees this pre-filled on the Approve/Edit form.
    proposed_answer: Optional[str] = None

    # For apply_events payload serialisation.
    def to_dict(self) -> dict:
        return {
            "element_index": self.element_index,
            "label": self.label,
            "name": self.name,
            "placeholder": self.placeholder,
            "category": self.category,
            "help_text": self.help_text,
            "proposed_answer": self.proposed_answer,
        }


@dataclass
class SafetyResult:
    """What check_observation found."""

    pending: list[PendingQuestion] = field(default_factory=list)

    @property
    def needs_review(self) -> bool:
        return len(self.pending) > 0

    @property
    def count(self) -> int:
        return len(self.pending)


# ── Public API ────────────────────────────────────────────────────────────────

def bank_answer_for(category: str, bank: ProfileBank) -> Optional[str]:
    """Return the fixed bank text for a topic, or None.

    Right-to-work and sponsorship answers come ONLY from the saved answer bank
    in the user's profile.  Any other topic always returns None.
    """
    key = _BANK_KEY.get(category)
    if key is None:
        return None
    return bank.saved_answers.get(key)


def check_observation(
    observation: PageObservation,
    bank: Optional[ProfileBank] = None,
) -> SafetyResult:
    """Scan every element in *observation* and collect sensitive ones.

    Parameters
    ----------
    observation:
        The ``PageObservation`` produced by ``observe_page``.
    bank:
        The user's profile bank.  When supplied, the ``proposed_answer`` on
        each right-to-work / sponsorship question is pre-filled from it.
        Pass ``None`` (or omit) for a bank-free scan — proposed_answer will
        be None for every question.
    """
    result = SafetyResult()
    resolved_bank = bank or ProfileBank()

    for el in observation.elements:
        # File inputs are handled by the adapter's upload logic, not the matcher.
        # A "Cover Letter" file upload is never an "own_words_essay" to auto-fill.
        if el.role == "file":
            continue

        category = check_sensitive(
            label=el.label or "",
            name=el.name or "",
            placeholder=el.placeholder or "",
        )
        if category is None:
            continue  # not sensitive

        help_text = _HELP.get(category, "This field needs your review.")
        proposed = bank_answer_for(category, resolved_bank)

        result.pending.append(
            PendingQuestion(
                element_index=el.index,
                label=el.label or "",
                name=el.name or "",
                placeholder=el.placeholder or "",
                category=category,
                help_text=help_text,
                proposed_answer=proposed,
            )
        )

    return result
