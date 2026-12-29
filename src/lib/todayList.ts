import type { Need } from "./needsYou.ts";

function order(item: Need) {
  if (item.stamp === "PREPARE" && !item.test) return 0;
  return item.stamp === "REPLY" ? 2 : 1;
}

/** needsYou owns eligibility. Only reminders compete for the three places. */
export function todayList(items: readonly Need[]) {
  const tasks = items.filter(n => n.stamp !== "FOLLOW UP").sort((a,b) =>
    order(a) - order(b) || Date.parse(a.date) - Date.parse(b.date));
  const reminders = items.filter(n => n.stamp === "FOLLOW UP").sort((a,b) =>
    (b.priority ?? 0) - (a.priority ?? 0) || Date.parse(a.date) - Date.parse(b.date));
  return { today: tasks.concat(reminders.slice(0, 3)), later: reminders.slice(3) };
}
