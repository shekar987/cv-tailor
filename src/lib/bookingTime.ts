import { DEFAULT_TIMEZONE as uk, addDays, clockTime, dayKey, formatWhen, HOUR_MS, zonedTimeToMs } from "./planTime.ts";
import type { PanelEvent } from "./interviewsPanel.ts";

export function isTest(kind: string) {
  return kind === "assessment" || kind === "take_home";
}

function distantYear(date: string, today: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [y, m, d] = today.split("-").map(Number);
  const months = (year - y) * 12 + month - m;
  return Math.abs(months) > 6 || (Math.abs(months) === 6 && (day - d) * months > 0) ? " (" + year + ")" : "";
}

export function bookingTime(e: Pick<PanelEvent, "kind" | "starts_at" | "due_at" | "ends_at" | "date_only">, today: string) {
  const at = Date.parse(e.starts_at || e.due_at || "");
  if (!Number.isFinite(at)) return { at, end: NaN, when: "Date to confirm" };
  const due = Date.parse(e.due_at || "");
  const deadline = isTest(e.kind) && !e.starts_at;
  const endAt = Date.parse(e.ends_at || "");
  const closes = (time: number) => e.date_only ? zonedTimeToMs(addDays(dayKey(time, uk), 1), "00:00", uk) : time;
  const ends = e.date_only || deadline ? closes(at) : Number.isFinite(endAt) ? endAt : at + HOUR_MS;
  // A test that has opened stays open until its deadline.
  const end = isTest(e.kind) && due > at ? Math.max(ends, closes(due)) : ends;
  const until = !deadline && !e.date_only && endAt > at
    ? "–" + (dayKey(endAt, uk) === dayKey(at, uk) ? clockTime(endAt, uk) : formatWhen(endAt, uk))
    : "";
  const date = (time: number, range = "") => formatWhen(time, uk, !!e.date_only) + range
    + distantYear(dayKey(time, uk), today) + (e.date_only ? "" : " UK");
  const when = deadline ? (e.date_only ? "Finish by " : "Finish before ") + date(at)
    : date(at, until) + (e.date_only ? " · Time to confirm" : "")
      + (isTest(e.kind) && due > at ? (e.date_only ? ", finish by " : ", finish before ") + date(due) : "");
  return { at, end, when };
}
