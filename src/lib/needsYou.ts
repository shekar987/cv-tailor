import type { PlanEvent } from "./plan.ts";
import { isReplyOwed, type ContactFields } from "./tracker.ts";
import { isFollowupDueToday } from "./followupsDue.ts";
import { isClosed } from "./closing.ts";
import type { DueItem } from "./deadlines.ts";
import type { UpcomingItem } from "./interviewsPanel.ts";

type Row = ContactFields & {
  id: string; status: string; role: string; company_name: string; closed_at?: string | null;
  followup_date: string | null; pending_outcome?: unknown;
};
export type Need = {
  id: string; company: string; role: string; date: string;
  stamp: "REPLY" | "FOLLOW UP" | "PREPARE" | "DEADLINE";
  prepHref?: string; eventId?: string;
};

// The radar and scheduled panel already apply their own windows. A booking can
// belong to a closed row, so keep it even when the stored stage is behind.
export function needsYou(rows: readonly Row[], radar: readonly DueItem[], upcoming: readonly UpcomingItem[], now: number, today: string, events: readonly PlanEvent[] = []) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const first = new Map<string, Need>();
  function offer(id: string, date: string | null | undefined, stamp: Need["stamp"], eventId?: string, prepHref?: string) {
    const row = byId.get(id);
    if (!row || !date || !Number.isFinite(Date.parse(date))) return;
    const prior = first.get(id);
    if (prior && Date.parse(prior.date) <= Date.parse(date)) return;
    first.set(id, { id, date, stamp, eventId, prepHref, company: row.company_name, role: row.role });
  }
  for (const row of rows) {
    if (isClosed(row)) continue;
    if (isReplyOwed(row, now)) offer(row.id, row.last_contact_at, "REPLY");
    if (isFollowupDueToday(row, today)) offer(row.id, row.followup_date, "FOLLOW UP");
  }
  const byEvent = new Map(events.map(event => [event.id, event]));
  for (const item of radar) {
    const event = item.event_id && byEvent.get(item.event_id);
    const followUp = item.kind === "followup" || (event && event.kind === "follow_up");
    offer(item.id, item.due_at, followUp ? "FOLLOW UP" : "DEADLINE", item.event_id);
  }
  for (const item of upcoming) offer(item.application_id, item.at, "PREPARE", item.event_id, item.prepHref);
  return [...first.values()].sort((a,b) => Date.parse(a.date) - Date.parse(b.date));
}

export function openInitially(saved: string | null, count: number, linked: boolean) {
  return linked || (saved === null ? count === 0 : saved === "open");
}
