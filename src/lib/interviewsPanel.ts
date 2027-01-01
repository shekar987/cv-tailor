// "Interviews & deadlines" (Chunk JH-1, 19 Nov 2026): the upcoming interviews, screenings
// and assessments shown at the top of the Applications dashboard.
//
// Why it reads EVENTS, not the Interview tab (FIX NOTE, 22 Nov): on 21 Nov a booked bp
// interview (Tue 24 Nov) had no Interview row — all three bp rows were Rejected — and
// Accenture and Ellipse were missing from the tab too. The tab reads a row's stored
// status; a booked interview lives in application_events. So this reads the events and
// shows a booking even when its row is at the wrong stage or has ended, with a one-click
// "Move to Interview" (needsMove) to put the stored status right.
//
// It owns the scheduled meeting / test events (interview, screening, assessment, video,
// take-home, work trial); the "Do these today" radar keeps the row-level deadlines and
// follow-ups. dueWithin() is told to skip these kinds, so nothing shows twice.
//
// Relative .ts imports only, so it runs under node:test (tests/interviewsPanel).
import { DAY_MS, DEFAULT_TIMEZONE, HOUR_MS, countdown, dayKey, formatWhen } from "./planTime.ts";
import { bookingTime, isTest } from "./bookingTime.ts";
import { normalizeStatus, type Status } from "./tracker.ts";
import { findClashes, type ClashableEvent } from "./eventClashes.ts";

// The event kinds this panel owns. A plain "deadline", a "follow_up", a networking call or
// a "screening_questions" form stays on the radar.
export const PANEL_KINDS: readonly string[] = ["interview", "screening_call", "assessment", "take_home", "video", "work_trial"];

// All bookable event kinds — includes call and networking so /interviews and needsYou always agree.
export const BOOKING_KINDS: readonly string[] = [...PANEL_KINDS, "call", "networking"];

const OPEN: ReadonlySet<string> = new Set(["scheduled", "to_book"]);

export const KIND_LABELS: Record<string, string> = {
  interview: "Interview",
  screening_call: "Screening call",
  assessment: "Assessment",
  take_home: "Take-home",
  video: "Video interview",
  work_trial: "Work trial",
  call: "Call",
  networking: "Networking",
};

// The stored stage a kind implies, and a linear rank so "is the row behind the booking?"
// is one comparison. An ended row (rejected / withdrawn / ghosted) ranks below everything.
const STAGE_FOR_KIND: Record<string, Status> = {
  interview: "interview",
  screening_call: "screening",
  video: "interview",
  assessment: "assessment",
  take_home: "assessment",
  work_trial: "assessment",
};
const STAGE_RANK: Record<string, number> = { saved: 0, applied: 1, screening: 2, assessment: 3, interview: 4, offer: 5, accepted: 6 };
const ENDED: ReadonlySet<Status> = new Set<Status>(["rejected", "withdrawn", "ghosted"]);

export function stageForKind(kind: string): Status {
  return STAGE_FOR_KIND[kind] ?? "interview";
}

// JH-5 (24 Nov 2026): the panel is calmer — it shows the next few things, not everything.
// At most PANEL_DEFAULT_VISIBLE items are shown until the user asks for the rest, so the
// Applications table is never pushed far below the fold (the 23 Nov 9-item case). The slicing
// and its accessible labels are pure, so they are testable under node:test.
export const PANEL_DEFAULT_VISIBLE = 3;

/** The items to render: the first 3, or all of them once "Show all" is pressed. */
export function panelVisible<T>(items: readonly T[], showAll: boolean): T[] {
  return showAll ? [...items] : items.slice(0, PANEL_DEFAULT_VISIBLE);
}

/** How many items are hidden by default (0 when there are 3 or fewer). */
export function panelHiddenCount(total: number): number {
  return Math.max(0, total - PANEL_DEFAULT_VISIBLE);
}

/** The accessible label on the "Show all" button, e.g. "Show all 9 interviews and deadlines". */
export function showAllLabel(total: number): string {
  return `Show all ${total} interviews and deadlines`;
}

/** The accessible label on an item's "More" control, e.g. "More actions for bp interview". */
export function moreActionsLabel(item: Pick<UpcomingItem, "company_name" | "kindLabel">): string {
  return `More actions for ${item.company_name} ${item.kindLabel.toLowerCase()}`;
}

export type PanelRow = {
  id: string;
  company_name: string;
  role?: string | null;
  status: unknown;
  closed_at?: string | null;
  prep_generated_at?: string | null;
};

export type PanelEvent = {
  id: string;
  application_id: string | null;
  kind: string;
  title?: string | null;
  status: string;
  starts_at?: string | null;
  ends_at?: string | null;
  due_at?: string | null;
  date_only?: boolean | null;
  location_or_link?: string | null;
};

export type UpcomingItem = {
  event_id: string;
  application_id: string;
  company_name: string;
  role: string;
  kind: string;
  kindLabel: string;
  title: string;
  /** ISO instant, or a YYYY-MM-DD for a date-only event, or null when it is only "to book". */
  at: string | null;
  dueOnly: string | null;
  testDue: string | null;
  testEnd: string | null;
  date_only: boolean;
  overdue: boolean;
  /** "Tue 24 Nov, 14:00" / "Tue 24 Nov" / "Not booked yet". */
  when: string;
  /** "in 2 days", "3h overdue", or "". */
  left: string;
  location: string | null;
  /** /applications/<id>/prep. */
  prepHref: string;
  /** The row's status now, and the one Move would set. */
  currentStatus: Status | null;
  impliedStatus: Status;
  /** The stored status is behind the booking (or the row has ended): offer Move to <stage>. */
  needsMove: boolean;
  /** The event is scheduled, its end time has passed, and status is still "scheduled". */
  isPast: boolean;
  /** Titles of open timed events that overlap with this one (displayed as plain text). */
  clashes: string[];
};

const DEFAULT_DURATION_MS = 60 * 60 * 1000;

function ms(e: PanelEvent): number | null {
  const at = Date.parse(e.starts_at ?? e.due_at ?? "");
  return Number.isFinite(at) ? at : null;
}

function endMs(e: PanelEvent): number | null {
  if (!e.starts_at || e.date_only) return null;
  const startMs = Date.parse(e.starts_at);
  if (!Number.isFinite(startMs)) return null;
  if (e.ends_at) {
    const em = Date.parse(e.ends_at);
    return Number.isFinite(em) ? em : startMs + DEFAULT_DURATION_MS;
  }
  return startMs + DEFAULT_DURATION_MS;
}

/** Is the row behind this booking, so a one-click move is worth offering? */
export function rowBehind(row: PanelRow, kind: string): boolean {
  const status = normalizeStatus(row.status);
  if (!status) return true;
  if (row.closed_at || ENDED.has(status)) return true;
  return (STAGE_RANK[status] ?? 0) < (STAGE_RANK[stageForKind(kind)] ?? 0);
}

/**
 * The upcoming interviews / screenings / assessments across every row, soonest first, the
 * undated "to book" ones last. Reads events, so a booking on an ended or wrong-stage row
 * still shows. Window: from `backHours` before now (so a booking earlier today is not
 * dropped) to `days` ahead (so "book before 24 Nov" shows a week out).
 */
export function upcomingInterviews(
  rows: readonly PanelRow[],
  events: readonly PanelEvent[],
  now: number,
  tz: string = DEFAULT_TIMEZONE,
  days = 14,
  backHours = 12
): UpcomingItem[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const horizon = now + days * DAY_MS;
  const today = dayKey(now, DEFAULT_TIMEZONE);
  const earliest = now - backHours * HOUR_MS;
  const items: (UpcomingItem & { sort: number; _event: PanelEvent })[] = [];
  for (const e of events) {
    if (!e.application_id || !OPEN.has(e.status) || !PANEL_KINDS.includes(e.kind)) continue;
    const row = byId.get(e.application_id);
    if (!row) continue;
    const at = ms(e);
    const timing = isTest(e.kind) ? bookingTime(e, today) : null;
    const due = Date.parse(e.due_at ?? "");
    const later = timing && e.starts_at && due > timing.at;
    const target = later && timing.at <= now ? due : at;
    // Keep the original start for calendar downloads, even if it fell outside the panel window.
    const open = timing && timing.at <= now && now < timing.end;
    if (!open && at !== null && (at > horizon || at < earliest)) continue;
    const dateOnly = !!e.date_only;
    const kindLabel = KIND_LABELS[e.kind] ?? e.kind;
    const em = endMs(e);
    const isPast = e.status === "scheduled" && (timing ? timing.end <= now : em !== null && em < now);
    items.push({
      event_id: e.id,
      application_id: e.application_id,
      company_name: row.company_name,
      role: (row.role ?? "").trim(),
      kind: e.kind,
      kindLabel,
      title: (e.title ?? "").trim() || `${kindLabel} · ${row.company_name}`,
      at: at === null ? null : dateOnly ? (e.starts_at ?? e.due_at ?? "").slice(0, 10) : new Date(at).toISOString(),
      dueOnly: e.starts_at ? null : e.due_at ?? null,
      testDue: later ? e.due_at ?? null : null,
      testEnd: later ? e.ends_at ?? null : null,
      date_only: dateOnly,
      overdue: timing ? timing.end <= now : at !== null && at < now,
      when: timing?.when ?? (at === null ? "Not booked yet" : formatWhen(at, tz, dateOnly)),
      // A test with a start that is still ahead is not due yet.
      left: target === null ? "" : countdown(target, now, { due: true, dateOnly, tz: timing ? DEFAULT_TIMEZONE : tz })
        .replace(/^due/, timing && e.starts_at && timing.at > now ? (later ? "opens" : "starts") : "due"),
      location: (e.location_or_link ?? "").trim() || null,
      prepHref: timing ? "/interviews" : `/applications/${row.id}/prep`,
      currentStatus: normalizeStatus(row.status),
      impliedStatus: stageForKind(e.kind),
      needsMove: rowBehind(row, e.kind),
      isPast,
      clashes: [],
      sort: target ?? Infinity,
      _event: e,
    });
  }
  const sorted = items.sort((a, b) => a.sort - b.sort);
  // Compute clashes after sorting: each panel event checked against all events (including
  // non-panel ones) so a peer call or networking event still triggers the warning.
  const allClashable: ClashableEvent[] = events.map((e) => ({
    id: e.id,
    title: (e.title ?? "").trim() || (KIND_LABELS[e.kind] ?? e.kind),
    starts_at: e.starts_at ?? null,
    ends_at: e.ends_at ?? null,
    date_only: e.date_only ?? null,
    status: e.status,
  }));
  return sorted.map(({ sort, _event, ...item }) => {
    void sort;
    const clashResult = findClashes(
      { id: _event.id, starts_at: _event.starts_at, ends_at: _event.ends_at, date_only: _event.date_only, status: _event.status },
      allClashable
    );
    return { ...item, clashes: clashResult.clashes.map((c) => c.title) };
  });
}
