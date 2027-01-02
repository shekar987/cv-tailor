// Today's board (JH-25). Groups the GET /api/agent/jobs queue.
// strong → apply (the jobs you can win). stretch → a row, including a job
// that has not been checked yet. skip → a sidebar count, never a row.
// An employer applied to before → a row with the date, last and never apply.
// A job that went out, is over or was taken off the list → nowhere.
// The evidence chip names one real requirement. It never states a percentage
// and never says "Matches your CV".

import { ATS_LABELS, type Ats } from "./agent/ats.ts";

export type TodayRow = {
  applicationFlags?: import("./applicationFlags.ts").ApplicationFlags;
  id: string;
  title: string;
  company: string;
  location: string;
  jobUrl: string;
  evidence: string;
  reasons: string[];
  board: string;
  age: string;
  /** The user applied to this employer in the last 90 days, on this day. */
  appliedOn?: string;
};

export type SkipReason = { reason: string; count: number };

export type TodayView = {
  apply: TodayRow[];
  stretch: TodayRow[];
  skipped: SkipReason[];
};

export type LogAppliedBody = {
  company_name: string;
  role: string;
  job_url: string;
  status: "applied";
  source: "today";
  date_applied: string;
  notes: string;
};

const OPEN_MATCH = "Open to see the match";
const NOT_CHECKED = "Not checked yet";
const DAY_MS = 86_400_000;

type Gate = {
  verdict?: string;
  reasons?: unknown;
  matched?: unknown;
  total?: unknown;
  evidence?: unknown;
  matches?: unknown;
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Drop a percent sign so a posting's "80%" never reaches the board. */
function noPercent(value: string): string {
  return value.replace(/%/g, "").replace(/\s{2,}/g, " ").trim();
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function roleFromUrl(url: string): string {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1] ?? "";
    const words = decodeURIComponent(last).replace(/[-_]+/g, " ").trim();
    return words;
  } catch {
    return "";
  }
}

function gateOf(job: Record<string, unknown>): Gate | null {
  const named = job.fitGate;
  const snake = job.fit_gate;
  const raw = named && typeof named === "object" ? named : snake;
  if (!raw || typeof raw !== "object") return null;
  return raw as Gate;
}

function reasonList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => noPercent(text(item))).filter(Boolean);
}

/** The sidebar label is the text before the first colon. */
export function skipLabel(reason: string): string {
  const clean = noPercent(reason);
  const colon = clean.indexOf(":");
  const label = (colon === -1 ? clean : clean.slice(0, colon)).trim();
  return label || "Skipped";
}

function firstString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return "";
}

function hitsFrom(value: unknown): { requirement: string; source: string }[] {
  if (!Array.isArray(value)) return [];
  const hits: { requirement: string; source: string }[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const requirement = firstString(record, ["requirement", "name", "term", "skill", "label"]);
    const source = firstString(record, ["source", "cv", "cvSource", "cv_source", "line", "where"]);
    if (requirement) hits.push({ requirement, source });
  }
  return hits;
}

function evidenceChip(job: Record<string, unknown>, gate: Gate | null): string {
  const pools = [
    gate?.evidence,
    gate?.matches,
    gate?.matched,
    job.evidence,
    job.matches,
  ];
  for (const pool of pools) {
    for (const hit of hitsFrom(pool)) {
      const requirement = noPercent(hit.requirement);
      const source = noPercent(hit.source);
      if (!requirement) continue;
      if (/matches your cv/i.test(requirement) || /matches your cv/i.test(source)) continue;
      const chip = source ? `${requirement} · ${source}` : requirement;
      if (!chip || chip.includes("%") || /matches your cv/i.test(chip)) continue;
      return chip;
    }
  }
  return OPEN_MATCH;
}

function boardName(ats: unknown): string {
  const name = text(ats);
  if (!name) return "";
  if (name in ATS_LABELS) return ATS_LABELS[name as Ats];
  return noPercent(name);
}

/** `before`: the jobs whose employer has an application already. With nothing else on the list, a count would promise a choice. */
export function todaySummary(total: number, skipped: number, before = 0) {
  if (before > 0 && total - skipped <= before) return "No new job today.";
  return `${total} ${total === 1 ? "job" : "jobs"} checked, ${skipped} skipped.`;
}

function ageOf(created: unknown, now: Date): string {
  const raw = text(created);
  if (!raw) return "";
  const then = Date.parse(raw);
  if (!Number.isFinite(then)) return "";
  const days = Math.floor((now.getTime() - then) / DAY_MS);
  if (days < 1) return "Posted today";
  return `Posted ${days} ${days === 1 ? "day" : "days"} ago`;
}

function rowFrom(job: Record<string, unknown>, gate: Gate | null, reasons: string[], now: Date): TodayRow {
  const jobUrl = text(job.job_url) || text(job.url);
  const title = noPercent(text(job.role) || text(job.title) || roleFromUrl(jobUrl) || "Role");
  const company = noPercent(text(job.company) || text(job.company_name) || hostOf(jobUrl) || "Company");
  const id = text(job.id) || jobUrl || `${company}:${title}`;
  const appliedOn = text((job.appliedBefore as { date?: unknown } | null | undefined)?.date);
  return {
    id,
    title,
    company,
    location: noPercent(text(job.location) || text(job.city)),
    jobUrl,
    ...(job.applicationFlags ? {applicationFlags: job.applicationFlags as TodayRow["applicationFlags"]} : {}),
    evidence: evidenceChip(job, gate),
    reasons: reasons.map(noPercent),
    board: boardName(job.ats),
    age: ageOf(job.posted_at ?? job.created_at, now),
    ...(appliedOn ? { appliedOn } : {}),
  };
}

export function groupToday(jobs: unknown, now = new Date()): TodayView {
  const apply: TodayRow[] = [];
  const stretch: TodayRow[] = [];
  const before: TodayRow[] = [];
  const skipped: SkipReason[] = [];
  const skipIndex = new Map<string, SkipReason>();

  if (!Array.isArray(jobs)) return { apply, stretch, skipped };

  for (const item of jobs) {
    if (!item || typeof item !== "object") continue;
    const job = item as Record<string, unknown>;
    const gate = gateOf(job);
    const verdict = text(gate?.verdict).toLowerCase();
    // A job we skipped is stored as cancelled too, and is still counted below.
    if (job.finished || job.status === "submitted" || (job.status === "cancelled" && verdict !== "skip")) continue;

    if (verdict === "skip") {
      const reasons = reasonList(gate?.reasons);
      const label = skipLabel(reasons[0] ?? "");
      const existing = skipIndex.get(label);
      if (existing) existing.count += 1;
      else {
        const entry = { reason: label, count: 1 };
        skipIndex.set(label, entry);
        skipped.push(entry);
      }
      continue;
    }

    const reasons = verdict === "strong" || verdict === "stretch" ? reasonList(gate?.reasons) : [];
    const row = rowFrom(job, gate, verdict !== "strong" && reasons.length === 0 ? [NOT_CHECKED] : reasons, now);
    (row.appliedOn ? before : verdict === "strong" ? apply : stretch).push(row);
  }

  return { apply, stretch: [...stretch, ...before], skipped };
}

export function londonToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function todayDateLine(now = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  })
    .format(now)
    .toUpperCase();
}

/** Body for POST /api/applications. The URL is notes because the tracker has no URL column. */
export function logAppliedBody(
  row: { company: string; title: string; jobUrl: string },
  today = londonToday(),
): LogAppliedBody {
  const jobUrl = row.jobUrl.trim();
  const company = noPercent(row.company).slice(0, 200) || "Company";
  const role = noPercent(row.title).slice(0, 200) || "Role";
  return {
    company_name: company,
    role,
    job_url: jobUrl,
    status: "applied",
    source: "today",
    date_applied: today,
    notes: jobUrl,
  };
}
