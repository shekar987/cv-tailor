import { dueWithin, DUE_WINDOW_HOURS } from "./deadlines.ts";
import { PANEL_KINDS, upcomingInterviews } from "./interviewsPanel.ts";
import { localIsoDate } from "./applicationSnapshot.ts";
import type { PlanEvent } from "./plan.ts";
import { needsYou, type Need, type NeedRow } from "./needsYou.ts";

function order(item: Need) {
  if (item.stamp === "PREPARE" && !item.test) return 0;
  return item.stamp === "REPLY" ? 2 : 1;
}

/** needsYou owns eligibility. Only reminders compete for the three places. */
export function todayList(items: readonly Need[]) {
  const tasks = items.filter(n => n.stamp !== "FOLLOW UP").sort((a,b) =>
    order(a) - order(b) || Date.parse(a.date) - Date.parse(b.date) || a.id.localeCompare(b.id, "en", {numeric: true}));
  const reminders = items.filter(n => n.stamp === "FOLLOW UP").sort((a,b) =>
    (b.priority ?? 0) - (a.priority ?? 0) || Date.parse(a.date) - Date.parse(b.date) || a.id.localeCompare(b.id, "en", {numeric: true}));
  return { today: tasks.concat(reminders.slice(0, 3)), later: reminders.slice(3) };
}

export function applicationTasks(rows: NeedRow[], events: (PlanEvent & {created_at?: string | null})[], now: number) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const radar = dueWithin(rows, now, DUE_WINDOW_HOURS, tz, events, new Set(PANEL_KINDS));
  const upcoming = upcomingInterviews(rows, events, now, tz);
  return todayList(needsYou(rows, radar, upcoming, now, localIsoDate(new Date(now)), events)).today;
}
