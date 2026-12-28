// Fit gate — deterministic rules only, no model calls (AA-3, 11 Dec 2026).
// Every link added to the auto-apply queue runs through here first.
//
// Verdicts:
//   strong  — no flags, safe to queue immediately
//   stretch — warn-only flags; held for the user to confirm before queuing
//   skip    — hard flag, stale posting, CAPTCHA ATS, or 90-day duplicate
//
// Storage: verdicts are stored in apply_events with step "fit_gate" and
// data: { verdict, reasons, matched, total } — no migration needed.

import { runRules } from "./jd/rules.ts";
import { companyNamesMatch } from "./companyMatch.ts";

// ATS systems known to present CAPTCHA that blocks automated apply.
const CAPTCHA_ATS = new Set(["workday"]);

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export type FitGateInput = {
  /** The full job posting text. Pass "" when the text hasn't been fetched yet. */
  jobText: string;
  /** ATS identifier from detectAts() — e.g. "workday", "greenhouse", "other". */
  ats: string;
  /**
   * Recent applications for duplicate detection (last 90 days is enough).
   * date_applied is an ISO date string or ISO timestamp.
   */
  existingApps?: Array<{ company: string; date_applied: string }>;
  /** The yearly pay the user asked for. Without one, pay never holds a job back. */
  salaryFloor?: number;
};

/** "£35,000", "35k" or "around 32,000 to 36,000" on Customize: the lowest yearly figure. */
export function payFloor(expectation: string | undefined): number {
  const found = [...(expectation ?? "").matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/gi)];
  const thousands = found.some((m) => m[2]); // "£30-35k"
  const figures = found.map((m) => Number(m[1].replace(/,/g, ""))).map((n) => thousands && n < 1000 ? n * 1000 : n)
    .filter((n) => n >= 14_000 && n < 1_000_000);
  return figures.length ? Math.min(...figures) : 0;
}

export type FitGateOutput = {
  verdict: "strong" | "stretch" | "skip";
  /**
   * Up to 3 plain-English reasons for stretch or skip.
   * Always empty for strong.
   */
  reasons: string[];
  /**
   * Number of must-have requirements matched by the CV.
   * Currently always 0 — matching against the CV is deferred to the worker.
   */
  matched: number;
  /** Total must-have requirements extracted from the posting. */
  total: number;
  /** Set when only the user knows the answer, such as a language or a qualification the advert needs. Nothing is made until they say yes. */
  ask?: "language" | "qualification" | "visa";
};

export function runFitGate(input: FitGateInput): FitGateOutput {
  const { jobText, ats, existingApps = [], salaryFloor = 0 } = input;

  // ── 1. CAPTCHA ATS ──────────────────────────────────────────────────────────
  // Check before any JD reading — no point fetching the text if the agent can
  // never apply here automatically.
  if (CAPTCHA_ATS.has(ats.toLowerCase())) {
    return {
      verdict: "skip",
      reasons: ["Workday uses CAPTCHA — the agent can't submit here automatically."],
      matched: 0,
      total: 0,
    };
  }

  // ── 2. No job text yet ──────────────────────────────────────────────────────
  // Queue-time gate: the text hasn't been fetched. Only the CAPTCHA check runs
  // before this point; everything else needs the posting.
  if (!jobText.trim()) {
    return { verdict: "strong", reasons: [], matched: 0, total: 0 };
  }

  // ── 3. Rule-based analysis ──────────────────────────────────────────────────
  // staleDays: 30 — the chunk spec treats "older than 30 days" as a skip, so
  // we override the default 60-day threshold to fire STALE_POSTING earlier.
  const rules = runRules(jobText, { staleDays: 30, salaryFloor });

  const total = rules.must_have.length;

  // ── 4. 90-day duplicate ─────────────────────────────────────────────────────
  // Fuzzy company name match: "Ellipse" = "Ellipse Analytics Ltd".
  const extractedCompany = rules.meta.company ?? "";
  if (extractedCompany) {
    const now = Date.now();
    for (const app of existingApps) {
      const appTime = new Date(app.date_applied).getTime();
      if (Number.isNaN(appTime)) continue;
      if (now - appTime <= NINETY_DAYS_MS && companyNamesMatch(extractedCompany, app.company)) {
        return {
          verdict: "skip",
          reasons: [`Already applied to ${app.company} within the last 90 days.`],
          matched: 0,
          total,
        };
      }
    }
  }

  // ── 5. Red flags ────────────────────────────────────────────────────────────
  // Hard flags → skip immediately.
  // STALE_POSTING is "warn" in schema but the chunk spec treats >30 days as
  // a skip, so we promote it here (staleDays:30 already made it fire).
  const hardFlags = rules.red_flags.filter(
    (f) => f.severity === "hard" || f.code === "STALE_POSTING"
  );
  const warnFlags = rules.red_flags.filter(
    (f) => f.severity === "warn" && f.code !== "STALE_POSTING"
  );

  if (hardFlags.length > 0) {
    const reasons = hardFlags.slice(0, 3).map((f) => `${f.label}: "${f.phrase}"`);
    return { verdict: "skip", reasons, matched: 0, total };
  }

  if (warnFlags.length > 0) {
    const reasons = warnFlags.slice(0, 3).map((f) => `${f.label}: "${f.phrase}"`);
    return { verdict: "stretch", reasons, matched: 0, total };
  }

  return { verdict: "strong", reasons: [], matched: 0, total };
}
