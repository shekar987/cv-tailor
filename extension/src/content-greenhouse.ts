// Content script for Greenhouse job application forms.
// Runs on: job-boards.greenhouse.io, boards.greenhouse.io, and embedded iframes.
//
// Security: dry run by default. Submit only when job.dryRun === false AND the
// user has explicitly enabled "Submit for real" in the popup.

import { matchFieldLabel } from "./lib/fieldMatcher.ts";
import { buildAnswerMap, getAnswer } from "./lib/answerBank.ts";
import { matchSensitiveQuestion } from "../../src/lib/agent/guardrails.ts";
import { checkAvailability, mapLabelToFieldKey, draftFreeTextAnswer } from "./lib/promptApi.ts";
import type { JobApplyRequest, ApplyStatus, PauseReason } from "./lib/types.ts";

const KNOWN_FIELD_KEYS = [
  "first_name", "last_name", "email", "phone", "location",
  "linkedin", "website", "github", "portfolio",
  "resume", "cover_letter", "pronouns", "notice_period",
];

function sendStatus(status: ApplyStatus): void {
  chrome.runtime.sendMessage({ type: "JH_APPLY_STATUS", status });
}

function pause(
  jobId: string,
  reason: PauseReason,
  label: string,
  fieldHtml?: string
): void {
  const status: ApplyStatus = {
    jobId,
    status: "needs_you",
    pauseReason: reason,
    pauseLabel: label,
    pausedField: fieldHtml,
  };
  sendStatus(status);
}

/** Greenhouse uses <label for="X"> + <input id="X"> or similar structures. */
function collectFields(): Array<{
  labelText: string;
  el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
}> {
  const results: Array<{
    labelText: string;
    el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  }> = [];

  const labels = document.querySelectorAll<HTMLLabelElement>("label");
  for (const label of labels) {
    const forId = label.getAttribute("for");
    let el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null = null;
    if (forId) {
      el = document.getElementById(forId) as HTMLInputElement | null;
    }
    if (!el) {
      el = label.querySelector("input, select, textarea");
    }
    if (el && !el.closest('[aria-hidden="true"]')) {
      results.push({ labelText: label.innerText.trim(), el });
    }
  }

  // Also pick up inputs without labels (placeholder as label)
  const inputs = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=file]), textarea"
  );
  for (const inp of inputs) {
    const alreadyFound = results.some((r) => r.el === inp);
    if (!alreadyFound) {
      const ph = inp.getAttribute("placeholder") || inp.getAttribute("aria-label") || "";
      if (ph) results.push({ labelText: ph, el: inp });
    }
  }

  return results;
}

async function fillTextField(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
): Promise<void> {
  el.focus();
  // React-compatible value setter
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, "value"
  )?.set;
  const nativeTextareaSetter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype, "value"
  )?.set;

  if (el instanceof HTMLInputElement && nativeInputValueSetter) {
    nativeInputValueSetter.call(el, value);
  } else if (el instanceof HTMLTextAreaElement && nativeTextareaSetter) {
    nativeTextareaSetter.call(el, value);
  } else {
    el.value = value;
  }

  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.blur();
}

async function uploadFile(
  inputEl: HTMLInputElement,
  fileUrl: string,
  filename: string
): Promise<boolean> {
  try {
    const response = await fetch(fileUrl);
    const blob = await response.blob();
    const file = new File([blob], filename, { type: blob.type || "application/pdf" });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    inputEl.files = dataTransfer.files;
    inputEl.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

async function runApply(job: JobApplyRequest): Promise<void> {
  const { jobId, tailoredPdfUrl, coverLetterText, profile, dryRun } = job;

  sendStatus({ jobId, status: "filling" });

  const answerMap = buildAnswerMap(profile);
  const aiAvailable = (await checkAvailability()) === "available";
  const fields = collectFields();

  for (const { labelText, el } of fields) {
    const sensitive = matchSensitiveQuestion(labelText);
    if (sensitive) {
      pause(jobId, "sensitive_question", `${sensitive.label}: "${labelText}"`, el.outerHTML);
      return;
    }

    const match = matchFieldLabel(labelText);
    let fieldKey = match.key;

    // For unknown labels, try the Prompt API
    if (fieldKey === "unknown" && aiAvailable) {
      const aiKey = await mapLabelToFieldKey(labelText, KNOWN_FIELD_KEYS);
      if (aiKey) fieldKey = aiKey as typeof fieldKey;
    }

    if (fieldKey === "unknown") {
      // Check if it looks like a free-text question that needs an AI draft
      const looksLikeQuestion =
        labelText.endsWith("?") ||
        /\b(describe|tell|explain|why|what|how)\b/i.test(labelText);

      if (looksLikeQuestion && el instanceof HTMLTextAreaElement) {
        let draft: string | null = null;
        if (aiAvailable) {
          const cvLines = [
            profile.firstName + " " + profile.lastName,
            profile.location,
            profile.noticePeriod ?? "",
          ].filter(Boolean);
          draft = await draftFreeTextAnswer(labelText, cvLines);
        }
        pause(
          jobId,
          draft ? "free_text_question" : "unknown_field",
          draft
            ? `Review AI draft for: "${labelText}"`
            : `New question needs your answer: "${labelText}"`,
          el.outerHTML
        );
        return;
      }
      // Skip silently — Greenhouse often has hidden or non-required decorative fields
      continue;
    }

    // File inputs
    if (el instanceof HTMLInputElement && el.type === "file") {
      if (fieldKey === "resume") {
        const ok = await uploadFile(el, tailoredPdfUrl, "CV.pdf");
        if (!ok) {
          pause(jobId, "file_upload_error", "Could not upload your CV — check your connection");
          return;
        }
        continue;
      }
      if (fieldKey === "cover_letter" && coverLetterText) {
        // Some boards accept a file; others a textarea. If it's a file input,
        // create a text file from the cover letter.
        const blob = new Blob([coverLetterText], { type: "text/plain" });
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([blob], "Cover Letter.txt", { type: "text/plain" }));
        el.files = dataTransfer.files;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        continue;
      }
      continue;
    }

    // Text / textarea inputs
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const answer = getAnswer(answerMap, fieldKey);

      // Cover letter textarea
      if (fieldKey === "cover_letter") {
        if (coverLetterText) {
          await fillTextField(el, coverLetterText);
        }
        continue;
      }

      if (answer !== null) {
        await fillTextField(el, answer);
      }
    }
  }

  if (dryRun) {
    sendStatus({
      jobId,
      status: "submitted",
      proofText: "Dry run complete — form filled but not submitted",
      proofUrl: location.href,
    });
    return;
  }

  // "Submit for real" mode: click the form's submit button
  const submitBtn = document.querySelector<HTMLButtonElement | HTMLInputElement>(
    'button[type="submit"], input[type="submit"], button[data-testid*="submit"], button.btn--submit'
  );
  if (submitBtn) {
    submitBtn.click();
    // Wait briefly for a confirmation element
    await new Promise((r) => setTimeout(r, 2500));
    const confirmText =
      document.querySelector(".confirmation, .success, [data-testid='confirmation']")
        ?.textContent?.trim() ?? "Submitted";

    sendStatus({
      jobId,
      status: "submitted",
      proofText: confirmText,
      proofUrl: location.href,
    });
  } else {
    pause(jobId, "unknown_field", "Could not find the Submit button — please submit manually");
  }
}

// Listen for the background telling us to fill a form
chrome.runtime.onMessage.addListener((message: { type: string; job?: JobApplyRequest }) => {
  if (message.type === "JH_DO_APPLY" && message.job) {
    runApply(message.job).catch((err) => {
      chrome.runtime.sendMessage({
        type: "JH_APPLY_STATUS",
        status: {
          jobId: message.job!.jobId,
          status: "skipped",
          error: String(err),
        } satisfies ApplyStatus,
      });
    });
  }
});
