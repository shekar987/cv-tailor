import { dueWithin, DUE_WINDOW_HOURS } from "./deadlines.ts";
import { PANEL_KINDS, upcomingInterviews } from "./interviewsPanel.ts";
import { localIsoDate } from "./applicationSnapshot.ts";
import type { PlanEvent } from "./plan.ts";
import { DEFAULT_TIMEZONE, dayKey } from "./planTime.ts";
import { needsYou, type Need, type NeedRow } from "./needsYou.ts";

function order(item: Need) {
  if (item.stamp === "PREPARE" && !item.test) return 0;
  return item.stamp === "REPLY" ? 2 : 1;
}

/**
 * needsYou owns eligibility. Only reminders compete for the three places. A day to write again comes once, so it has its own.
 * What is due comes before what is planned for tomorrow. Equal reminders go by the date they fell due, the latest first
 * (as lib/followupPriority): an old one must not block today's.
 */
export function todayList(items: readonly Need[], now = Date.now()) {
  const day = dayKey(now, DEFAULT_TIMEZONE);
  const ahead = (n: Need) => Number((n.date.length > 10 ? dayKey(Date.parse(n.date), DEFAULT_TIMEZONE) : n.date) > day);
  const tasks = items.filter(n => n.stamp !== "FOLLOW UP").sort((a,b) =>
    order(a) - order(b) || Date.parse(a.date) - Date.parse(b.date) || a.id.localeCompare(b.id, "en", {numeric: true}));
  const again = items.filter(n => n.again);
  const reminders = items.filter(n => n.stamp === "FOLLOW UP" && !n.again).sort((a,b) =>
    ahead(a) - ahead(b) || (b.priority ?? 0) - (a.priority ?? 0) || (Date.parse(b.date) - Date.parse(a.date)) * (ahead(a) ? -1 : 1) || a.id.localeCompare(b.id, "en", {numeric: true}));
  return { today: tasks.concat(again.slice(0, 3), reminders.slice(0, 3)), later: again.slice(3).concat(reminders.slice(3)) };
}

export function applicationTasks(rows: NeedRow[], events: (PlanEvent & {created_at?: string | null})[], now: number) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const radar = dueWithin(rows, now, DUE_WINDOW_HOURS, tz, events, new Set(PANEL_KINDS));
  const upcoming = upcomingInterviews(rows, events, now, tz);
  return todayList(needsYou(rows, radar, upcoming, now, localIsoDate(new Date(now)), events), now).today;
}
