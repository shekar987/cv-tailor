// One-call application logging (12 Nov 2026, Chunk 22): the rules behind
// POST /api/applications/log, which creates a tracker row with the CV and cover letter
// files that were sent, in one multipart request. Relative imports, so it runs under
// node:test (tests/applicationLog).
//
// On 11 Nov six applications took three calls each (POST the row, PUT the JD, POST the
// CV) and the CV step was nearly missed. A retried log is the risk of one call, so the
// same company and role logged inside LOG_DUPLICATE_DAYS is refused (409) with the row
// it matched, unless the caller sends force=1. The match is strict, like the company
// rules' (lib/companyRules sameCompany / sameRole): the whole name and the whole title,
// so "Wise" is not "Wise Owl Consulting" and "Software Engineer" is not "Software
// Engineer in Test"; a place after the title ("- London") is not part of it.
// A row that is not a cold email must name the CV file and its A/B letter
// (checkCvAbTag), or say "none" when no CV was sent; a cold email is left alone.
import { sameCompany, sameRole } from "./companyRules.ts";
import { STATUS_LABELS, apiStatus, isLiveCompanyApplication, normalizeStatus } from "./tracker.ts";
import { formatDate } from "./formatDate.ts";

export const LOG_DUPLICATE_DAYS = 90;
// No longer applied. logged_by is optional; a missing one is stored as unnamed.
export const LOG_DEFAULT_LOGGED_BY = "assistant";

// The text fields the form may carry; anything else is refused, so a typo
// ("company" for "company_name") is an error rather than a silently empty field.
export const LOG_TEXT_FIELDS = [
  "company_name",
  "role",
  "status",
  "date_applied",
  "followup_date",
  "salary",
  "source",
  "job_description",
  "append_note",
  "logged_by",
  "applied_from_email",
  "next_deadline",
  "deadline_note",
  "force",
  "force_reason",
  // The file that was sent and its A/B letter ("<file>.pdf | AB:A"), or "none". allow_untagged=1
  // saves a non-cold row without one and warns, instead of refusing.
  "cv_reference",
  "allow_untagged",
] as const;
export const LOG_FILE_FIELDS = ["cv", "cover_letter"] as const;
export type LogFileField = (typeof LOG_FILE_FIELDS)[number];

export type FormEntry = { name: string; value: string } | { name: string; file: { name: string; size: number; sha256: string } };

/** The form's text fields as a body, or why the form is wrong. Files are checked by the route. */
export function readLogForm(entries: readonly FormEntry[]): { body: Record<string, string>; files: LogFileField[] } | { error: string } {
  const body: Record<string, string> = {};
  const files: LogFileField[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.name)) return { error: `"${e.name.slice(0, 40)}" was sent twice.` };
    seen.add(e.name);
    const isFileField = (LOG_FILE_FIELDS as readonly string[]).includes(e.name);
    if ("file" in e) {
      if (!isFileField) return { error: `"${e.name.slice(0, 40)}" is not a file field: send files as cv and cover_letter.` };
      files.push(e.name as LogFileField);
      continue;
    }
    if (isFileField) return { error: `${e.name} must be a file (PDF, Word or text), not text.` };
    if (!(LOG_TEXT_FIELDS as readonly string[]).includes(e.name)) {
      return { error: `Unknown field "${e.name.slice(0, 40)}". Fields: ${LOG_TEXT_FIELDS.join(", ")}; files: cv, cover_letter.` };
    }
    body[e.name] = e.value;
  }
  return { body, files };
}

/** force=1 (or true / yes): log even when the same company and role was logged recently. */
export function readForce(value: unknown): boolean {
  if (value === true || value === 1) return true;
  return typeof value === "string" && /^(1|true|yes)$/i.test(value.trim());
}

export const MAX_FORCE_REASON = 300;

/** The reason that must accompany force when the company-wide cap would refuse the row. */
export function readForceReason(value: unknown): { reason: string | null } | { error: string } {
  if (value === undefined || value === null || value === "") return { reason: null };
  if (typeof value !== "string") return { error: "force_reason must be text." };
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return { reason: null };
  if (text.length > MAX_FORCE_REASON) return { error: `force_reason must be at most ${MAX_FORCE_REASON} characters.` };
  return { reason: text };
}

// How a logged row may say it was made. Not where the job was found: that is a note.
export const LOG_SOURCES = ["manual", "cold-email"] as const;
export type LogSource = (typeof LOG_SOURCES)[number];

/**
 * How the row was made: by hand (the default) or a cold email. A tailored row comes from /app
 * with its CV. A refusal names the values allowed and what was sent (13 Nov 2026, Chunk 26: a
 * sweep sent "linkedin" and "aiapply" here and had to guess), with `allowed` for a caller
 * that reads fields.
 */
export function readLogSource(value: unknown): { source: LogSource } | { error: string; field: "source"; allowed: readonly LogSource[] } {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!text || text === "manual") return { source: "manual" };
  if (text === "cold-email" || text === "cold_email") return { source: "cold-email" };
  const refuse = (error: string) => ({ error, field: "source" as const, allowed: LOG_SOURCES });
  if (text === "tailored") return refuse(`source "tailored" is only for a CV made on the Tailor page, which saves its own application. Allowed here: "manual" or "cold-email". Send "manual", or leave source out.`);
  return refuse(
    `source "${text.slice(0, 40)}" is not allowed. Allowed values: "manual" (the default: leave source out) or "cold-email". source says how the application was made, not where the job was found: put the job board in append_note or logged_by.`
  );
}

export type LoggedRow = { id: string; company_name: string; role: string; status: string; date_applied: string | null; created_at?: string | null; sent_cv_name?: string | null };

const DAY_MS = 86_400_000;
function dayNumber(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? ms / DAY_MS : null;
}

/** The first day of the window, for the database read: rows dated on or after it (and undated rows created on or after it). */
export function windowStart(reference: string, days: number = LOG_DUPLICATE_DAYS): string {
  const n = dayNumber(reference);
  return n === null ? reference : new Date((n - days) * DAY_MS).toISOString().slice(0, 10);
}

/**
 * PostgREST `or` filter for that window. Dated rows on or after `from`, and
 * undated rows created on or after `from` (the duplicate and company-cap
 * checks judge an undated row on created_at). Every undated row, with no date
 * bound, sorts before any dated row and can fill the 2,000-row page, so a
 * recent application would not be read once an account holds more than that.
 */
export function windowRowsFilter(from: string): string {
  return `date_applied.gte.${from},and(date_applied.is.null,created_at.gte.${from})`;
}

/**
 * Every same company and role inside the window, nearest first. Status is not
 * consulted: a rejected or withdrawn row is still the same application. Equal
 * gaps keep the earlier row, which is what findRecentDuplicate has always done.
 */
function sameRoleInWindow<T extends LoggedRow>(
  rows: readonly T[],
  draft: { company_name: string; role: string; date_applied: string | null },
  today: string,
  days: number
): T[] {
  const ref = dayNumber(draft.date_applied ?? today);
  if (ref === null) return [];
  const hits: { row: T; gap: number; index: number }[] = [];
  for (let index = 0; index < rows.length; index++) {
    const r = rows[index];
    if (!sameCompany(r.company_name, draft.company_name) || !sameRole(r.role, draft.role)) continue;
    const when = dayNumber(r.date_applied ?? r.created_at ?? "");
    if (when === null) continue;
    const gap = Math.abs(when - ref);
    if (gap > days) continue;
    hits.push({ row: r, gap, index });
  }
  hits.sort((a, b) => a.gap - b.gap || a.index - b.index);
  return hits.map((h) => h.row);
}

/**
 * The row this log would repeat: the same company and role, applied (else created) within
 * `days` of the new row's date (else today). The nearest in time wins.
 */
export function findRecentDuplicate<T extends LoggedRow>(
  rows: readonly T[],
  draft: { company_name: string; role: string; date_applied: string | null },
  today: string,
  days: number = LOG_DUPLICATE_DAYS
): T | null {
  return sameRoleInWindow(rows, draft, today, days)[0] ?? null;
}

/** The 409's sentence: which row it matched and how to log anyway. */
export function duplicateMessage(row: LoggedRow): string {
  const status = normalizeStatus(row.status);
  const label = status ? STATUS_LABELS[status] : row.status;
  const when = row.date_applied ? `applied ${formatDate(row.date_applied)}` : row.created_at ? `logged ${formatDate(row.created_at)}` : "logged before";
  return `Already in your tracker: ${row.company_name} — ${row.role}, ${when} (${label}). Nothing was saved. If this is a new application, send force=1 to log it again (with a new Idempotency-Key, if you send one).`;
}

/**
 * What the Idempotency-Key fingerprint reads of a log form: the text fields, and each file
 * by name, size and the hash of its bytes, in a fixed order. A rebuilt FormData gets a new
 * multipart boundary, so the raw body is never compared.
 */
export function logFormFingerprint(entries: readonly FormEntry[]): string {
  const parts = entries
    .map((e) => ("file" in e ? `${e.name}=file:${e.file.name}:${e.file.size}:${e.file.sha256}` : `${e.name}=${e.value}`))
    .sort();
  return JSON.stringify(parts);
}

// ── Company window (28 Nov 2026) ────────────────────────────────────────────
// The same company and role within 90 days is a duplicate on every create path.
// Separately, live applications to that company in the same window warn at one
// and refuse at two, unless the caller sends force and a reason. "Wise" is not
// "Wise Owl Consulting": sameCompany compares the whole name.

export type CompanyMatch = {
  id: string;
  company_name: string;
  role: string;
  status: string;
  date_applied: string | null;
};

export type CompanyWindow = {
  /** same_role outranks the company cap: one row for this exact role. */
  level: "ok" | "warn" | "block" | "same_role";
  message: string | null;
  /** Live applications to this company inside the window, newest first. */
  matches: CompanyMatch[];
  /** The same company and role inside the window, in the API's status spelling. */
  sameRole: CompanyMatch | null;
};

function toMatch(row: LoggedRow): CompanyMatch {
  return {
    id: row.id,
    company_name: row.company_name,
    role: row.role,
    status: apiStatus(row.status),
    date_applied: row.date_applied ?? (row.created_at ? row.created_at.slice(0, 10) : null),
  };
}

/** Live applications to this company whose applied (else created) date is inside the window. */
export function findLiveCompanyApplications<T extends LoggedRow>(
  rows: readonly T[],
  draft: { company_name: string; date_applied: string | null },
  today: string,
  days: number = LOG_DUPLICATE_DAYS
): T[] {
  const ref = dayNumber(draft.date_applied ?? today);
  if (ref === null || !draft.company_name.trim()) return [];
  const hits: { row: T; when: number }[] = [];
  for (const r of rows) {
    if (!sameCompany(r.company_name, draft.company_name) || !isLiveCompanyApplication(r.status)) continue;
    const when = dayNumber(r.date_applied ?? r.created_at ?? "");
    if (when === null || Math.abs(when - ref) > days) continue;
    hits.push({ row: r, when });
  }
  hits.sort((a, b) => b.when - a.when);
  return hits.map((h) => h.row);
}

// What may follow a company's name in its legal form, and what may follow a name that ends there
// ("part of Bjak, which ..."), so that Google is not read out of "Google Cloud Partner network".
const LEGAL_FORM = /^(?: (?:UK|[Gg]roup|Holdings|Ltd|Limited|PLC|plc|LLP|Inc|LLC|GmbH|Pte|Sdn|Bhd)\b\.?)+/;
const NAME_ENDS = /^(?:$|\s*[.,;:!?()\n–—]|\s+(?:and|or|but|which|who|that|with|since|in|on|for|from|to|the|a|an|our|we|where|while|through|based|is|as)\b)/i;
const NOT_NOW = /(?:\bnot|n['’]t|\bno longer|\bnever|\bpreviously|\bformerly|\bonce|\bwas|\bwere) (?:(?:a|an|been|directly|wholly) )*$/i;

// Literal name searches keep capitals and do not interpret user text as a pattern.
// Only the short context touching the name can establish an ownership relationship.
function namesOwner(text: string, name: string, employer: string) {
  const word = /[\p{L}\p{N}_-]/u;
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    const end = at + name.length;
    if (word.test(text[at - 1] || "") || word.test(text[end] || "")) continue;
    // One line end is a wrapped sentence. An empty line starts something else.
    const before = text.slice(Math.max(0, at - 300), at).replace(/([^\n])\n(?=[^\n]|$)/g, "$1 ").replace(/ {2,}/g, " ");
    const after = text.slice(end, end + 300);
    const rest = after.replace(LEGAL_FORM, "");
    const isEmployer = (lead: string) => {
      const brand = lead.replace(/(?: is|,| \() ?$/, "").trimEnd();
      return !!employer && brand.endsWith(employer) && !word.test(brand[brand.length - employer.length - 1] || "");
    };
    if (/^,? \(?(?:trading as|t\/a) /i.test(rest)) return true;
    // "Act, a Bjak company", never "the Stripe company card".
    const article = before.match(/(?:(?:,|\bis|\bare|\bas) |\()an? $/i);
    const company = rest.match(/^ company/i);
    if (article && company && !NOT_NOW.test(before) && NAME_ENDS.test(rest.slice(company[0].length))) return true;
    if (/\bpart of the $/i.test(before) && /^ (?:group|family)\b/i.test(after)
      && !NOT_NOW.test(before.replace(/part of the $/i, ""))) return true;
    if (!NAME_ENDS.test(rest)) continue;
    const owned = before.match(/\b(?:part of|owned by|(?:a|wholly[- ]owned) subsidiary of|trading as|t\/a|your (?:legal )?employer (?:will be|is)) $/i);
    if (owned && !NOT_NOW.test(before.slice(0, owned.index))) return true;
    const run = before.match(/\b(?:operated|employed) by $/i);
    if (run) {
      const lead = before.slice(0, run.index);
      if (isEmployer(lead) || /\b(?:you(?:['’]ll| will| would) be|(?:role|position|job|post|vacancy) is|we are) (?:directly )?$/i.test(lead)) return true;
    }
    if (/\bon behalf of (?:the |your |our )?(?:legal )?employer[:,]? $/i.test(before)
      || (/\bon behalf of $/i.test(before) && /^,? (?:your |the |our )?(?:legal )?employer\b/i.test(rest))) return true;
    if (/ by $/i.test(before) && isEmployer(before.slice(0, -4))) return true;
  }
  return false;
}

export function relatedEmployer(rows: readonly LoggedRow[], employer: string, advert: string, today: string) {
  const text = advert.replace(/[^\S\n]+/g, " ");
  const first = windowStart(today);
  const live = rows.filter(r => {
    const day = (r.date_applied ?? r.created_at ?? "").slice(0, 10);
    return day >= first && day <= today && isLiveCompanyApplication(r.status);
  });
  const seen = new Set<string>();
  for (const row of live) {
    const name = row.company_name.trim().replace(/\s+/g, " ").replace(/ (?:Ltd|Limited|PLC|LLP|Inc)\.?$/i, "");
    if (seen.has(name) || (name.match(/\p{L}/gu)?.length ?? 0) < 3 || sameCompany(name, employer)) continue;
    seen.add(name);
    if (namesOwner(text, name, employer)) {
      return { name, count: live.filter(r => sameCompany(r.company_name, name)).length };
    }
  }
  return null;
}

export function companyCapMessage(matches: readonly CompanyMatch[]): string {
  const shown = matches.slice(0, 3).map((m) => `${m.company_name} — ${m.role} (${m.status})`).join("; ");
  const more = matches.length > 3 ? `; and ${matches.length - 3} more` : "";
  return `You already have ${matches.length} live applications to this company in the last ${LOG_DUPLICATE_DAYS} days (${shown}${more}). Nothing was saved. To log another, send force=1 and force_reason explaining why this one is different.`;
}

export function companyWarnMessage(matches: readonly CompanyMatch[]): string {
  const m = matches[0];
  const when = m?.date_applied ? `, applied ${formatDate(m.date_applied)}` : "";
  return `One live application to ${m?.company_name ?? "this company"} in the last ${LOG_DUPLICATE_DAYS} days: ${m?.role ?? "a role"}${when} (${m?.status ?? "open"}). A third live application to this company is refused.`;
}

/** What the pre-check and every create path agree on, before force is applied. */
export function companyWindow<T extends LoggedRow>(
  rows: readonly T[],
  draft: { company_name: string; role: string; date_applied: string | null },
  today: string,
  days: number = LOG_DUPLICATE_DAYS
): CompanyWindow {
  const same = findRecentDuplicate(rows, draft, today, days);
  const live = findLiveCompanyApplications(rows, draft, today, days);
  const matches = live.map(toMatch);
  const sameRole = same ? toMatch(same) : null;
  if (same) return { level: "same_role", message: duplicateMessage(same), matches, sameRole };
  if (live.length >= 2) return { level: "block", message: companyCapMessage(matches), matches, sameRole: null };
  if (live.length === 1) return { level: "warn", message: companyWarnMessage(matches), matches, sameRole: null };
  return { level: "ok", message: null, matches: [], sameRole: null };
}

export type GuardDecision =
  | { ok: true; warning: { message: string; matches: CompanyMatch[] } | null }
  | { ok: false; status: 409; body: Record<string, unknown> };

/**
 * Whether a new row may be created. force overrides the same-role duplicate
 * (the existing /log contract). The company cap (two live applications) also
 * needs force_reason. A single live application is a warning, not a refusal.
 */
export function guardNewApplication<T extends LoggedRow>(
  rows: readonly T[],
  draft: { company_name: string; role: string; date_applied: string | null },
  today: string,
  override: { force: boolean; reason: string | null }
): GuardDecision {
  const same = findRecentDuplicate(rows, draft, today);
  const live = findLiveCompanyApplications(rows, draft, today);
  const matches = live.map(toMatch);
  if (same && !override.force) {
    return {
      ok: false,
      status: 409,
      body: {
        error: "duplicate",
        errorType: "duplicate",
        message: duplicateMessage(same),
        // The shape /log has always answered: status in the API's spelling, and
        // whether that row already has the CV file that was sent.
        existing: {
          id: same.id,
          company_name: same.company_name,
          role: same.role,
          status: apiStatus(same.status),
          date_applied: same.date_applied,
          has_sent_cv: !!same.sent_cv_name,
        },
        matches,
      },
    };
  }
  if (live.length >= 2 && !(override.force && override.reason)) {
    return {
      ok: false,
      status: 409,
      body: {
        error: "company_cap",
        errorType: "company_cap",
        message: companyCapMessage(matches),
        matches,
      },
    };
  }
  if (live.length >= 1) return { ok: true, warning: { message: companyWarnMessage(matches), matches } };
  return { ok: true, warning: null };
}

// ── Read-only pre-apply check (28 Nov 2026) ─────────────────────────────────
// GET /api/applications/precheck answers this before a sweep tailors or applies.
// The verdicts are the create-path guard above, with nothing written and no
// force override: a same role inside the window is a duplicate at any status,
// two live applications to the company are the cap, and one is a warning.
// A cold email is outreach, not an application, so it does not count toward
// the cap. The log route's guard does not read `source`, so a cold email whose
// role is a real title still counts there; this check reads source (and a role
// that starts "Cold email") and leaves those rows out of the cap only.

export type PrecheckVerdict = "ok" | "duplicate" | "company_cap" | "warn";

export type PrecheckResult = {
  verdict: PrecheckVerdict;
  window_days: number;
  matches: CompanyMatch[];
  message: string | null;
};

/** source "cold-email", or a role that starts "Cold email" (the hand-logged title). */
export function isColdEmailRow(row: { source?: string | null; role?: string | null }): boolean {
  const source = typeof row.source === "string" ? row.source.trim().toLowerCase().replace(/_/g, "-") : "";
  if (source === "cold-email") return true;
  const role = typeof row.role === "string" ? row.role.trim().toLowerCase().replace(/-/g, " ").replace(/\s+/g, " ") : "";
  return role.startsWith("cold email");
}

// The CV A/B experiment: a logged application that is not a cold email must name
// the file and the letter ("<file>.pdf | AB:A"). On 28 Nov, 2 Dec and 3 Dec the
// rows were saved with cv_reference empty, and the caller was not told.
// Same cap as a tailored row (POST /api/applications). The tag is judged on the
// text that will be stored, so a longer value cannot pass and then be cut short of it.
export const CV_REFERENCE_MAX = 200;
export const CV_AB_TAG_RE = /AB:[A-Z]\b/;
export const CV_AB_TAG_HINT = "cv_reference must look like '<file>.pdf | AB:A', or 'none' when no CV was sent";
// Stored as the word, not null: null also means nobody recorded it.
export const NO_CV_SENT = "none";

/** The document name a stored reference gives, or null: "none" says no CV was sent and names no file. */
export function cvReferenceName(reference: string | null | undefined): string | null {
  return reference && reference.trim().toLowerCase() !== NO_CV_SENT ? reference : null;
}

export type CvAbTagResult =
  | { ok: true; cvReference: string | null; warning?: "untagged_cv" }
  | { ok: false; error: "cv_ab_tag_required"; hint: string };

function cvReferenceValue(value: unknown): { stored: string | null; tagged: boolean } {
  if (typeof value !== "string") return { stored: null, tagged: false };
  const full = value.trim();
  if (!full) return { stored: null, tagged: false };
  const stored = full.slice(0, CV_REFERENCE_MAX);
  return { stored, tagged: CV_AB_TAG_RE.test(stored) };
}

/**
 * Whether this log may be saved, and the cv_reference to store.
 * Cold email (source "cold-email", or a role that starts "Cold email") is not
 * part of the experiment. Anything else needs a non-empty reference matching
 * /AB:[A-Z]\b/, unless allow_untagged is 1 (then it saves with warning "untagged_cv").
 * "none" says no CV was sent (an application by email, say). It is not believed
 * when the same call carries a CV file.
 */
export function checkCvAbTag(input: {
  source?: string | null;
  role?: string | null;
  cvReference?: unknown;
  allowUntagged?: unknown;
  cvAttached?: boolean;
}): CvAbTagResult {
  const { stored, tagged } = cvReferenceValue(input.cvReference);
  if (isColdEmailRow({ source: input.source, role: input.role })) return { ok: true, cvReference: stored };
  if (tagged) return { ok: true, cvReference: stored };
  if (stored?.toLowerCase() === NO_CV_SENT && !input.cvAttached) return { ok: true, cvReference: NO_CV_SENT };
  // "none" beside a CV file is not true, so it is not kept.
  if (readForce(input.allowUntagged)) return { ok: true, cvReference: cvReferenceName(stored), warning: "untagged_cv" };
  return { ok: false, error: "cv_ab_tag_required", hint: CV_AB_TAG_HINT };
}

/**
 * Whether this company and role may be applied to, from the tracker's rows.
 * `draft.date_applied` defaults to today: the application has not been sent yet.
 * Cold-email rows stay in the same-role check (the log route would refuse that
 * role) and are left out of the live company count.
 */
export function precheckApplication<T extends LoggedRow & { source?: string | null }>(
  rows: readonly T[],
  draft: { company_name: string; role: string; date_applied?: string | null },
  today: string,
  days: number = LOG_DUPLICATE_DAYS
): PrecheckResult {
  const dated = { company_name: draft.company_name, role: draft.role, date_applied: draft.date_applied ?? null };
  const same = sameRoleInWindow(rows, dated, today, days);
  if (same.length > 0) {
    return { verdict: "duplicate", window_days: days, matches: same.map(toMatch), message: duplicateMessage(same[0]) };
  }
  const cap = companyWindow(
    rows.filter((row) => !isColdEmailRow(row)),
    dated,
    today,
    days
  );
  if (cap.level === "block") return { verdict: "company_cap", window_days: days, matches: cap.matches, message: cap.message };
  if (cap.level === "warn") return { verdict: "warn", window_days: days, matches: cap.matches, message: cap.message };
  if (cap.level === "same_role" && cap.sameRole) {
    return { verdict: "duplicate", window_days: days, matches: [cap.sameRole], message: cap.message };
  }
  return { verdict: "ok", window_days: days, matches: [], message: null };
}
