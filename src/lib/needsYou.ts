import type { ApplicationFlags } from "./applicationFlags.ts";
import type { PlanEvent } from "./plan.ts";
import { isWriteAgainDate, type ContactFields } from "./tracker.ts";
import { isFollowupDueToday } from "./followupsDue.ts";
import { isClosed, isEnding } from "./closing.ts";
import type { DueItem } from "./deadlines.ts";
import { DAY_MS, DEFAULT_TIMEZONE, dayKey } from "./planTime.ts";
import { BOOKING_KINDS, type UpcomingItem } from "./interviewsPanel.ts";
import { bookingTime, isTest, unreadAssessments } from "./interviewAgenda.ts";
import { followupPriority, type PriorityRow } from "./followupPriority.ts";

export type NeedRow = ContactFields & Omit<PriorityRow, "last_contact_from"> & {
  date_applied?: string | null; contact_name?: string | null;
  applicationFlags?: { referralPending: boolean; ownAnswer?: boolean };
  id: string; status: string; role: string; company_name: string; closed_at?: string | null;
  followup_date: string | null; pending_outcome?: unknown;
};
export type Need = {
  id: string; company: string; role: string; date: string;
  stamp: "REPLY" | "FOLLOW UP" | "PREPARE" | "DEADLINE";
  dateApplied?: string | null; contactName?: string | null;
  /** A message that answered no advert: its role is a label, not a job. */
  cold?: boolean;
  /** The row's own follow-up date, when it has one. */
  rowDate?: string | null;
  /** Every open follow-up in the plan that is due for this job. One press settles them all. */
  reminders?: Pick<PlanEvent, "id" | "starts_at" | "ends_at" | "due_at">[];
  flags?: ApplicationFlags;
  booking?: string; when?: string;
  unknownDate?: boolean;
  unread?: boolean; test?: boolean; priority?: number;
  /** The application has ended, and this is the day set to write to them again. */
  again?: boolean;
  urgent: boolean; older: boolean;
  prepHref?: string; eventId?: string;
};

const priority = { PREPARE: 0, DEADLINE: 1, REPLY: 2, "FOLLOW UP": 3 };
function compare(a: Need, b: Need) {
  return priority[a.stamp] - priority[b.stamp] ||
    (Date.parse(a.date) - Date.parse(b.date)) * (a.stamp === "FOLLOW UP" ? -1 : 1);
}

export function needsYou(rows: readonly NeedRow[], radar: readonly DueItem[], upcoming: readonly UpcomingItem[], now: number, today: string, events: readonly (PlanEvent & {created_at?: string | null})[] = []) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const first = new Map<string, Need>();
  const horizon = now + 2 * DAY_MS;
  const ukToday = dayKey(now, DEFAULT_TIMEZONE);
  const cutoff = Date.parse(today) - 14 * DAY_MS;
  const booked = new Set<string>();
  const byEvent = new Map(events.map(event => [event.id, event]));
  // Two reminders for one job: the one that is due stands for it, never the one planned for tomorrow.
  const ahead = (n: Need) => (n.date.length > 10 ? dayKey(Date.parse(n.date), DEFAULT_TIMEZONE) : n.date) > ukToday;
  function rank(a: Need, b: Need) {
    if (a.stamp !== "FOLLOW UP" || b.stamp !== "FOLLOW UP" || (!ahead(a) && !ahead(b))) return compare(a, b);
    return Number(ahead(a)) - Number(ahead(b)) || Date.parse(a.date) - Date.parse(b.date);
  }
  function offer(id: string, date: string | null | undefined, stamp: Need["stamp"], eventId?: string, prepHref?: string, kind?: string) {
    const row = byId.get(id);
    if (!row || isClosed(row) || !date) return;
    const event = eventId ? byEvent.get(eventId) : undefined;
    if (stamp === "PREPARE" && event && !event.starts_at && event.due_at && isTest(event.kind)) {
      const timing = bookingTime(event, ukToday);
      if (timing.end <= now) return;
      if (event.date_only && Number.isFinite(timing.at)) date = dayKey(timing.at, DEFAULT_TIMEZONE);
    }
    // A test that has opened counts down to its deadline, not to the start that has gone.
    if (stamp === "PREPARE" && event?.starts_at && event.due_at && isTest(event.kind)
      && Date.parse(event.starts_at) <= now && Date.parse(event.due_at) > Date.parse(event.starts_at)) {
      if (bookingTime(event, ukToday).end <= now) return;
      date = event.date_only ? dayKey(Date.parse(event.due_at), DEFAULT_TIMEZONE) : event.due_at;
    }
    const at = Date.parse(date);
    if (!Number.isFinite(at)) return;
    const timed = date.length > 10;
    const future = timed ? at >= now : date >= ukToday;
    if (stamp === "PREPARE" && future) booked.add(id);
    if (stamp === "FOLLOW UP" && (booked.has(id) || row.applicationFlags?.referralPending || row.last_contact_from === "them")) return;
    const urgent = future && at <= horizon && stamp !== "REPLY";
    if ((stamp === "PREPARE" || stamp === "DEADLINE") && !urgent) return;
    const older = stamp === "FOLLOW UP" && at < cutoff;
    const test = !!kind && isTest(kind);
    const priority = stamp === "FOLLOW UP" ? followupPriority({ ...row, last_contact_from: null }) : undefined;
    const booking = kind === "work_trial" ? "Work trial" :
      kind === "screening_call" || kind === "call" || kind === "networking" ? "Call" : "Interview";
    const item = { id, date, priority, test, booking, stamp, eventId, prepHref, urgent, older, company: row.company_name, role: row.role };
    const prior = first.get(id);
    if (!prior || rank(item, prior) < 0) first.set(id, item);
  }

  for (const item of upcoming) offer(item.application_id, item.at, "PREPARE", item.event_id, item.prepHref, item.kind);

  // The panel omits distant bookings. They still protect the job from a stale reminder.
  for (const event of events) {
    if (!event.application_id || !["scheduled", "to_book"].includes(event.status)) continue;
    if (!BOOKING_KINDS.includes(event.kind)) continue;
    const at = event.starts_at || event.due_at;
    if (!at) continue;
    const date = event.date_only ? at.slice(0, 10) : at;
    const noPrepHref = event.kind === "call" || event.kind === "networking";
    offer(event.application_id, date, "PREPARE", event.id, noPrepHref ? undefined : `/applications/${event.application_id}/prep`, event.kind);
  }
  // Include an unread test even if no date was booked. A real booking still wins.
  for (const invite of unreadAssessments([...events], [...rows], now)) {
    const event = byEvent.get(invite.id);
    if (!event?.application_id || !event.created_at) continue;
    if (!event.starts_at && event.due_at && bookingTime(event, ukToday).end <= now) continue;
    const row = byId.get(event.application_id);
    if (!row || isClosed(row) || first.has(row.id)) continue;
    first.set(row.id, { id: row.id, company: row.company_name, role: row.role, date: event.created_at,
      stamp: "PREPARE", test: true, unread: true, urgent: false, older: false, eventId: event.id });
  }
  for (const row of rows) {
    if (isEnding(row.status) && !first.has(row.id) && row.followup_date && row.followup_date <= today && isWriteAgainDate(row.followup_date, row.date_applied)) {
      first.set(row.id, { id: row.id, company: row.company_name, role: row.role, date: row.followup_date,
        stamp: "FOLLOW UP", again: true, urgent: false, older: false });
    }
    if (isClosed(row)) continue;
    if (row.last_contact_from === "them") offer(row.id, row.last_contact_at || today, "REPLY");
    if (isFollowupDueToday(row, today)) offer(row.id, row.followup_date, "FOLLOW UP");
  }
  for (const item of radar) {
    const event = item.event_id && byEvent.get(item.event_id);
    // The radar also looks ahead. Row reminders already went through isFollowupDueToday.
    if (item.kind === "followup") continue;
    const followUp = event && event.kind === "follow_up";
    offer(item.id, item.date_only ? item.due_at.slice(0, 10) : item.due_at, followUp ? "FOLLOW UP" : "DEADLINE", item.event_id);
  }
  for (const item of first.values()) {
    const row = byId.get(item.id)!;
    if (row.applicationFlags) item.flags = {ownAnswer:false, ...row.applicationFlags};
    if (item.stamp === "REPLY" && !row.last_contact_at) item.unknownDate = true;
    const event = item.eventId ? byEvent.get(item.eventId) : undefined;
    if (item.stamp === "PREPARE" && event && !item.unread) item.when = bookingTime(event, ukToday).when;
    if (item.stamp !== "FOLLOW UP") continue;
    item.dateApplied = row.date_applied;
    item.cold = /^cold[-_]email$/i.test(row.source ?? "");
    item.rowDate = row.followup_date;
    const due = events.filter(e => e.application_id === item.id && e.kind === "follow_up" && e.status === "scheduled" &&
      Date.parse(e.starts_at ?? e.due_at ?? "") <= horizon);
    item.reminders = due;
    item.contactName = event?.contact_name || due.find(e => e.contact_name)?.contact_name || row.contact_name;
  }
  return [...first.values()].sort(compare);
}

export function openInitially(saved: string | null, count: number, linked: boolean) {
  return linked || (saved === null ? count === 0 : saved === "open");
}
