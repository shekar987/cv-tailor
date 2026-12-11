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
// (checkCvAbTag); a cold email is left alone.
import { sameCompany, sameRole } from "./companyRules.ts";
import { companyRootDomain, nearCompanyNames } from "./companyNearMatch.ts";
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
  // The file that was sent and its A/B letter ("<file>.pdf | AB:A"). allow_untagged=1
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

/** The first day of the window, for the database read: rows dated on or after it (and undated rows). */
export function windowStart(reference: string, days: number = LOG_DUPLICATE_DAYS): string {
  const n = dayNumber(reference);
  return n === null ? reference : new Date((n - days) * DAY_MS).toISOString().slice(0, 10);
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
// "Wise Owl Consulting": sameCompany compares the whole name. The precheck's
// near-name warning does not apply on this path and must not become a 409.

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
//
// After that strict pass, a near match inside the same window warns and never
// answers "ok". A near match is a whole-word prefix of the folded names, or
// the same registrable domain (optional url / domain on the check, against a
// row's job URL, contact_email or applied_from_email). It does not change
// duplicate or company_cap, and the log route does not read it. A rejected
// row in the near list is named in the message.

export type PrecheckVerdict = "ok" | "duplicate" | "company_cap" | "warn";

export type PrecheckResult = {
  verdict: PrecheckVerdict;
  window_days: number;
  matches: CompanyMatch[];
  message: string | null;
};

/** source "cold-email", or a role that starts "Cold email" (the hand-logged title). */
function isColdEmailRow(row: { source?: string | null; role?: string | null }): boolean {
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
export const CV_AB_TAG_HINT = "cv_reference must look like '<file>.pdf | AB:A'";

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
 */
export function checkCvAbTag(input: {
  source?: string | null;
  role?: string | null;
  cvReference?: unknown;
  allowUntagged?: unknown;
}): CvAbTagResult {
  const { stored, tagged } = cvReferenceValue(input.cvReference);
  if (isColdEmailRow({ source: input.source, role: input.role })) return { ok: true, cvReference: stored };
  if (tagged) return { ok: true, cvReference: stored };
  if (readForce(input.allowUntagged)) return { ok: true, cvReference: stored, warning: "untagged_cv" };
  return { ok: false, error: "cv_ab_tag_required", hint: CV_AB_TAG_HINT };
}

type NearRow = LoggedRow & {
  job_url?: string | null;
  contact_email?: string | null;
  applied_from_email?: string | null;
};

type NearHit = { row: LoggedRow; prefix: boolean; domain: string | null; when: number };

function rowRootDomains(row: NearRow): string[] {
  const roots = [companyRootDomain(row.job_url), companyRootDomain(row.contact_email), companyRootDomain(row.applied_from_email)];
  return [...new Set(roots.filter((root): root is string => !!root))];
}

/** Rows the strict whole-name rule missed, inside the same window. Exact sameCompany rows stay on the strict path. */
function findNearCompanyMatches<T extends NearRow>(
  rows: readonly T[],
  draft: { company_name: string; date_applied: string | null; url?: string | null; domain?: string | null },
  today: string,
  days: number
): NearHit[] {
  const ref = dayNumber(draft.date_applied ?? today);
  if (ref === null || !draft.company_name.trim()) return [];
  const queryRoots = [...new Set([companyRootDomain(draft.url), companyRootDomain(draft.domain)].filter((root): root is string => !!root))];
  const hits: NearHit[] = [];
  for (const row of rows) {
    if (sameCompany(row.company_name, draft.company_name)) continue;
    const when = dayNumber(row.date_applied ?? row.created_at ?? "");
    if (when === null || Math.abs(when - ref) > days) continue;
    const prefix = nearCompanyNames(draft.company_name, row.company_name);
    const domain = queryRoots.find((root) => rowRootDomains(row).includes(root)) ?? null;
    if (!prefix && !domain) continue;
    hits.push({ row, prefix, domain, when });
  }
  hits.sort((a, b) => {
    const aRejected = normalizeStatus(a.row.status) === "rejected" ? 0 : 1;
    const bRejected = normalizeStatus(b.row.status) === "rejected" ? 0 : 1;
    return aRejected - bRejected || b.when - a.when;
  });
  return hits;
}

function describeNearRow(row: LoggedRow): string {
  const status = normalizeStatus(row.status);
  const label = status ? STATUS_LABELS[status] : row.status;
  const when = row.date_applied ? `applied ${formatDate(row.date_applied)}` : row.created_at ? `logged ${formatDate(row.created_at)}` : "logged before";
  return `${row.company_name} — ${row.role}, ${when} (${label})`;
}

function nearMatchMessage(hits: readonly NearHit[], days: number): string {
  const prefix = hits.some((hit) => hit.prefix);
  const domains = [...new Set(hits.map((hit) => hit.domain).filter((domain): domain is string => !!domain))].sort();
  const rules: string[] = [];
  if (prefix) rules.push("whole-word prefix");
  if (domains.length > 0) rules.push(`website domain ${domains.join(", ")}`);
  const shown = hits.slice(0, 3).map((hit) => describeNearRow(hit.row)).join("; ");
  const more = hits.length > 3 ? `; and ${hits.length - 3} more` : "";
  const rejected = hits.some((hit) => normalizeStatus(hit.row.status) === "rejected") ? " This includes a rejected application." : "";
  return `Near match (${rules.join("; ")}) in the last ${days} days: ${shown}${more}.${rejected}`;
}

/**
 * Whether this company and role may be applied to, from the tracker's rows.
 * `draft.date_applied` defaults to today: the application has not been sent yet.
 * Cold-email rows stay in the same-role check (the log route would refuse that
 * role) and are left out of the live company count.
 * `url` / `domain` are optional and only feed the near-domain warning.
 */
export function precheckApplication<T extends NearRow & { source?: string | null }>(
  rows: readonly T[],
  draft: { company_name: string; role: string; date_applied?: string | null; url?: string | null; domain?: string | null },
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
  const near = findNearCompanyMatches(rows, { ...dated, url: draft.url ?? null, domain: draft.domain ?? null }, today, days);
  if (near.length > 0) {
    return { verdict: "warn", window_days: days, matches: near.map((hit) => toMatch(hit.row)), message: nearMatchMessage(near, days) };
  }
  return { verdict: "ok", window_days: days, matches: [], message: null };
}
