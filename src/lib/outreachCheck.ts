// Outreach check: runs before sending a follow-up, cold email, DM or letter.
// Catches the mistakes that cost real interviews in the week of 20–25 Nov 2026:
//   - numbers not in the master CV (like "150 automated tests" on 25 Nov)
//   - retired phrases the user removed from their CV
//   - availability claims that belong on a form, not in outreach text
//   - follow-ups to closed rows or rows with a pending rejection
//   - ATS / no-reply recipients
//   - repeated stock phrases used across too many recent messages
//   - first-person experience sentences the master CV does not support
//   - a greeting that contains a web address, or a Google redirect link
//     anywhere in the text (13 Dec 2026: a company name pasted from Gmail
//     arrived as a google.com/url link)
//
// Pure function, no side effects, no model call, no network. Import-free from
// external packages. The route reads the master CV and row from the database;
// this lib receives them already loaded (master text is never trusted from the body).
//
// Reuses existing guards:
//   - lib/retiredClaims  → retired phrase detection
//   - lib/rightToWorkText → availability sentence detection (mentionsAvailability)
//   - lib/claims         → figure extraction (extractFigures)
//   - lib/contactCheck   → ATS / no-reply detection (isAutomatedOrParserEmail)
//   - lib/followupsDue   → pending ending detection (hasPendingEnding)
//   - lib/tracker        → live status set (LIVE_STATUSES)
//   - lib/supportCheck   → loose content-word matching (contentOverlap, contentWords)

import { applyRetired, type RetiredClaim } from "./retiredClaims.ts";
import { mentionsAvailability } from "./rightToWorkText.ts";
import { COUNT_NOUNS, extractFigures } from "./claims.ts";
import { TITLE } from "./cvLines.ts";
import { isAutomatedOrParserEmail } from "./contactCheck.ts";
import { hasPendingEnding } from "./followupsDue.ts";
import { LIVE_STATUSES } from "./tracker.ts";
import { contentOverlap, contentWords } from "./supportCheck.ts";

export type OutreachKind = "follow_up" | "cold_email" | "dm" | "letter";

/** A tracker row, enough for the status/pending checks. */
export type OutreachRow = {
  status: string;
  pending_outcome?: unknown;
};

/** One issue found in the outreach text. */
export type OutreachFlag = {
  code: string;
  phrase: string;
  fix: string;
};

export type OutreachCheckInput = {
  text: string;
  kind: OutreachKind;
  /** The email address the message will be sent to. */
  recipient?: string;
  /** The tracker row being followed up on (follow_up only; not required for cold_email/dm). */
  row?: OutreachRow;
  /** Other outreach texts sent recently (for repeat detection). */
  recentTexts?: string[];
  /** The user's master CV text — read server-side, never from the body. */
  masterText: string;
  /** Their saved projects, read the same way: a number that stands there is theirs too. */
  projectsText?: string;
  /** The user's own retired phrases (from user_settings.preferences.retiredClaims). */
  retiredClaims?: readonly RetiredClaim[];
};

export type OutreachCheckResult = {
  /** True when there are no blocking issues. Warns are still listed even when ok. */
  ok: boolean;
  blocks: OutreachFlag[];
  warns: OutreachFlag[];
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z"'(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// A numeric string is "in" the master CV when the decimal digits of the number
// appear verbatim in it. "150" matches "150 engineers", "1500" does not.
function numericPart(figKey: string, figText: string): string {
  // figKey may include a normalized unit suffix like "200 staff", "7.95 s", "40%", "£2.3m".
  const m = (figKey || figText).replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? m[0] : "";
}

// ── 8-word sliding-window repeat detection ────────────────────────────────────

const WINDOW = 8;

function extractWindows(text: string): string[] {
  // Normalize to lower-case word tokens.
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9'\-\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length < WINDOW) return [];
  const windows: string[] = [];
  for (let i = 0; i <= words.length - WINDOW; i++) {
    windows.push(words.slice(i, i + WINDOW).join(" "));
  }
  return windows;
}

function countOccurrences(phrase: string, texts: readonly string[]): number {
  const p = phrase.toLowerCase();
  return texts.filter((t) => t.toLowerCase().includes(p)).length;
}

// ── First-person experience sentence detection ────────────────────────────────

// Verbs that assert a past action — not intent ("I would"), not state ("I am").
const EXPERIENCE_RE = /^I (?:built|created|developed|shipped|delivered|led|launched|wrote|designed|implemented|used|worked|ran|managed|reduced|increased|improved|automated|integrated|set up|mentored|deployed|refactored|migrated|architected|fixed|added|removed|found|made|spent|helped)/i;

// Full names and short forms. "may" the verb is not the month: only "May"
// with a capital, or "May" beside a year, counts.
const MONTH_NAMES = "january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec";
const DEGREE_WORD = "msc|uel|graduating";
const DEGREE_MONTH_RE = new RegExp(
  String.raw`\b(${MONTH_NAMES})\b([^.\n]{0,40})\b(${DEGREE_WORD})\b|\b(${DEGREE_WORD})\b([^.\n]{0,40})\b(${MONTH_NAMES})\b`,
  "i"
);
const MAY_DEGREE_RE = new RegExp(
  String.raw`\bMay\b([^.\n]{0,40})\b(${DEGREE_WORD})\b|\b(${DEGREE_WORD})\b([^.\n]{0,40})\bMay\b`
);
const ANY_MONTH = new RegExp(String.raw`\b(${MONTH_NAMES}|may)\b\.?(?:,?\s+(?:of\s+)?((?:19|20)\d{2}))?`, "gi");
// "In October you said ... my MSc": the month belongs to what someone else did.
const SOMEONE_ELSE = /\b(?:you|they|he|she|we (?:spoke|talked|met|discussed|agreed))\b/i;

/** "jan" and "jan 2027": when the degree ends on the CV, the last month on its own line. A job beside the same university is no such line. */
function degreeMonthsOnCv(masterText: string): Set<string> {
  const known = new Set<string>();
  for (const line of masterText.split(/\n/)) {
    if (!/\b(?:msc|graduating)\b/i.test(line) || TITLE.test(line) || /\bplacement\b/i.test(line.replace(/\([^()]*\)/g, ""))) continue;
    const last = [...line.matchAll(ANY_MONTH)].at(-1);
    if (!last) continue;
    const month = last[1].slice(0, 3).toLowerCase();
    known.add(month);
    if (last[2]) known.add(month + " " + last[2]);
  }
  return known;
}

function degreeMonthPhrase(text: string, masterText: string): string | null {
  const known = degreeMonthsOnCv(masterText);
  for (const source of [DEGREE_MONTH_RE, MAY_DEGREE_RE]) {
    const re = new RegExp(source.source, source.flags + "g");
    for (let hit = re.exec(text); hit; hit = re.exec(text)) {
      // The next month may share its degree with this one: "In January I started an MSc that ends in June".
      re.lastIndex = hit.index + 1;
      if (SOMEONE_ELSE.test(hit[0])) continue;
      // The year may follow the match: "MSc, January 2028".
      const months = [...text.slice(hit.index, hit.index + hit[0].length + 9).matchAll(ANY_MONTH)];
      if (months.length && months.every(([, month, year]) => known.has(month.slice(0, 3).toLowerCase() + (year ? " " + year : "")))) continue;
      const phrase = hit[0].replace(/\s+/g, " ").trim();
      return phrase.length > 80 ? phrase.slice(0, 80) + "…" : phrase;
    }
  }
  return null;
}

// "27 November for the AI Engineer role" holds no number of engineers, and "(25940)" is the job's reference.
// A number that counts what follows it is a claim: "In May 30 clients moved", "my last job 10000 visitors".
const COUNTS_NOTHING = String.raw`(?!\s{0,3}(?:%|percent\b|(?:[a-z-]{1,20}\s)?(?:${COUNT_NOUNS})\b))`;
const A_DAY = new RegExp(String.raw`\b\d{1,2}(?:st|nd|rd|th)?\s{1,3}(?:of\s{1,3})?(?:${MONTH_NAMES}|may)\b|\b(?:${MONTH_NAMES}|may)\s{1,3}\d{1,2}(?:st|nd|rd|th)?\b${COUNTS_NOTHING}`, "gi");
const A_REFERENCE = new RegExp(String.raw`(?<=\b(?:role|job|post|position|vacancy|advert|application|engineer|developer|analyst|consultant|scheme|programme)\s{0,3})\(\s{0,3}\d{4,}\s{0,3}\)${COUNTS_NOTHING}|\b(?:ref(?:erence)?|req(?:uisition)?|vacancy|job|role)\.?\s{0,3}(?:(?:no\.?|number|id)\s{0,3})?(?:[:#]\s{0,3})?\d{4,}\b(?=\s{0,3}(?:[).,;:?!]|$|(?:in|at|on|for|and|as|with|is|was|by|via|from|to)\b))`, "gi");
const withoutDates = (text: string) => text.replace(A_DAY, (m) => " ".repeat(m.length)).replace(A_REFERENCE, (m) => " ".repeat(m.length));
const MIN_OVERLAP_OUTREACH = 0.3;

// ── A web address in the greeting, or a Google redirect ──────────────────────

// A host token: sees.ai, acme.com, jobs.acme.co.uk, x.ai, t.co.
// "J.P." and "Dr." do not match: a one-letter label needs a two- or
// three-letter suffix, and "Dr." has no suffix.
const URL_TOKEN_RE =
  /\b(?:[a-z0-9][a-z0-9-]{1,62}(?:\.[a-z0-9][a-z0-9-]{1,62})*\.[a-z]{2,24}|[a-z0-9]\.[a-z]{2,3})\b/i;

function firstNonEmptyLine(text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

function clipPhrase(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 120 ? t.slice(0, 120) + "…" : t;
}

// The address starting at `at`, up to the next space, without a trailing comma.
function addressAt(line: string, at: number): string {
  const raw = (line.slice(at).split(/\s/)[0] ?? "").replace(/[.,;:!?)"'\]]+$/g, "");
  return raw;
}

// "http" covers http:// and https://. "www." and a host token cover the rest.
function greetingUrlHit(line: string): string | null {
  if (!line) return null;
  const lower = line.toLowerCase();
  const at: number[] = [];
  const httpAt = lower.indexOf("http");
  if (httpAt !== -1) at.push(httpAt);
  const wwwAt = lower.indexOf("www.");
  if (wwwAt !== -1) at.push(wwwAt);
  const token = line.match(URL_TOKEN_RE);
  if (token && token.index !== undefined) at.push(token.index);
  if (at.length === 0) return null;
  return addressAt(line, Math.min(...at)) || null;
}

function googleRedirectHit(text: string): string | null {
  const m = text.match(/[^\s]*google\.com\/url[^\s]*/i);
  if (!m || m.index === undefined) return null;
  return addressAt(text, m.index) || "google.com/url";
}

// ── Main checker ──────────────────────────────────────────────────────────────

export function checkOutreach(input: OutreachCheckInput): OutreachCheckResult {
  const { text, kind, recipient, row, recentTexts, masterText, projectsText = "", retiredClaims = [] } = input;
  const blocks: OutreachFlag[] = [];
  const warns: OutreachFlag[] = [];

  // ── 1. Row status (follow_up only) ────────────────────────────────────────
  if (kind === "follow_up" && row) {
    const statusOk = LIVE_STATUSES.has(row.status.toLowerCase());
    const hasPending = hasPendingEnding(row.pending_outcome);
    if (!statusOk || hasPending) {
      blocks.push({
        code: "closed_row",
        phrase: row.status,
        fix: "This application is closed or waiting for your confirmation — do not send a follow-up.",
      });
    }
  }

  // ── 2. ATS / no-reply recipient ───────────────────────────────────────────
  if (recipient && isAutomatedOrParserEmail(recipient)) {
    blocks.push({
      code: "automated_recipient",
      phrase: recipient,
      fix: "This address belongs to an automated system. Find a named contact to email instead.",
    });
  }

  // ── 3. Retired claims ─────────────────────────────────────────────────────
  const { report } = applyRetired(text, retiredClaims);
  for (const phrase of report.removed) {
    blocks.push({
      code: "retired_claim",
      phrase,
      fix: `Remove "${phrase}" — it is on your never-say list.`,
    });
  }
  for (const { from, to } of report.replaced) {
    warns.push({
      code: "retired_phrasing",
      phrase: from,
      fix: `Replace "${from}" with "${to}".`,
    });
  }

  // ── 4. Availability claims ────────────────────────────────────────────────
  for (const sentence of splitSentences(text)) {
    if (mentionsAvailability(sentence)) {
      blocks.push({
        code: "availability_claim",
        phrase: sentence.slice(0, 120),
        fix: "Remove availability claims from outreach text — state them on the application form instead.",
      });
    }
  }

  // ── 5. Numbers not in master CV ───────────────────────────────────────────
  const masterClean = (masterText + "\n" + projectsText).replace(/,/g, "");
  for (const fig of extractFigures(withoutDates(text))) {
    const num = numericPart(fig.key, fig.text);
    const numRe = num ? new RegExp(`(?<!\\d)${num.replace(/\./g, "\\.")}(?!\\d)`) : null;
    if (num && numRe && !numRe.test(masterClean)) {
      const display = fig.text.trim() || num;
      warns.push({
        code: "unsupported_number",
        phrase: display,
        fix: `Check "${display}" is in your main CV before sending — it was not found there.`,
      });
    }
  }

  // ── 6. Repeated stock phrases (8+ words, 3+ recent texts) ─────────────────
  if (recentTexts && recentTexts.length > 0) {
    const windows = extractWindows(text);
    const warned = new Set<string>();
    for (const win of windows) {
      if (warned.has(win)) continue;
      const count = countOccurrences(win, recentTexts);
      if (count >= 3) {
        warned.add(win);
        warns.push({
          code: "repeated_phrase",
          phrase: win.length > 80 ? win.slice(0, 80) + "…" : win,
          fix: `Rewrite this — used ${count} times in recent outreach, recruiters notice repeated lines.`,
        });
      }
    }
  }

  // ── 7. A month next to MSc, UEL or graduating ──────────────────────────────
  // "graduating in June" names a date a draft must not invent. The month has to
  // sit beside those words; a month on its own, or the degree with no month, is
  // left alone, and so is the month the CV itself gives for the degree.
  const degreeMonth = degreeMonthPhrase(text, masterText);
  if (degreeMonth) {
    blocks.push({
      code: "degree_month",
      phrase: degreeMonth,
      fix: "Remove the month next to MSc, UEL or graduating, or use the one on your main CV.",
    });
  }

  // ── 8. First-person experience sentences not in master CV ─────────────────
  const masterLines = masterText.split(/\n/).filter(Boolean);
  for (const sentence of splitSentences(text)) {
    if (!EXPERIENCE_RE.test(sentence.trim())) continue;
    if (contentWords(sentence).length < 4) continue;
    const overlap = contentOverlap(sentence, masterLines);
    if (overlap < MIN_OVERLAP_OUTREACH) {
      warns.push({
        code: "untraced_claim",
        phrase: sentence.slice(0, 120),
        fix: "Check this claim is in your main CV — the words do not match any line there.",
      });
    }
  }

  // ── 9. A web address in the greeting, or a Google redirect ───────────────
  // Every kind. A real company address later in the body is left alone.
  // The greeting is the first non-empty line: "http" (http:// and https://),
  // "www.", or a host token. google.com/url anywhere is a copied Gmail link.
  const greetingUrl = greetingUrlHit(firstNonEmptyLine(text));
  if (greetingUrl) {
    blocks.push({
      code: "greeting_url",
      phrase: clipPhrase(greetingUrl),
      fix: "Rewrite the greeting — it contains a web address. Use the person's or company's name.",
    });
  }
  const redirect = googleRedirectHit(text);
  if (redirect) {
    blocks.push({
      code: "google_redirect",
      phrase: clipPhrase(redirect),
      fix: "Remove the Google redirect link. A google.com/url address is not a company name.",
    });
  }

  return { ok: blocks.length === 0, blocks, warns };
}
