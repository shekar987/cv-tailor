import { DEFAULT_TIMEZONE as uk, DAY_MS, addDays, clockTime, dayKey, formatWhen, HOUR_MS, zonedTimeToMs } from "./planTime.ts";
import { BOOKING_KINDS, KIND_LABELS, type PanelEvent, type PanelRow } from "./interviewsPanel.ts";

const labels: Record<string, string> = {
  assessment: "Test", take_home: "Test", work_trial: "Work trial",
  call: "Call", networking: "Call", screening_call: "Call", interview: "Interview", video: "Interview",
};

function isBooking(event: PanelEvent) {
  if (event.kind !== "call" && event.kind !== "networking") return true;
  if (!Number.isFinite(Date.parse(event.starts_at ?? "")) || event.date_only) return false;
  // Reminders can also have a start time. Keep them on Applications.
  return !/^\s*(?:linkedin\s*[:-]\s*)?(?:check\b|remind(?:er)?\b|follow[ -]?up\b(?!\s+call\b))/i.test(event.title ?? "");
}

export function isTest(kind: string) {
  return kind === "assessment" || kind === "take_home";
}

function distantYear(date: string, today: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [y, m, d] = today.split("-").map(Number);
  const months = (year - y) * 12 + month - m;
  return Math.abs(months) > 6 || (Math.abs(months) === 6 && (day - d) * months > 0) ? " (" + year + ")" : "";
}

export function bookingTime(e: PanelEvent, today: string) {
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

export function interviewAgenda(rows: (PanelRow & { last_contact_at?: string | null })[], events: (PanelEvent & { created_at?: string | null })[], now: number) {
  const companies = new Map(rows.map(row => [row.id, row]));
  const today = dayKey(now, uk);
  const items = events.filter(e =>
    BOOKING_KINDS.includes(e.kind) && isBooking(e) &&
    ["scheduled", "to_book"].includes(e.status)
  ).map(e => {
    const { at, end, when } = bookingTime(e, today);
    const dated = Number.isFinite(at);
    const past = dated && e.status === "scheduled" && end <= now;
    const row = companies.get(e.application_id ?? "");
    const contact = Date.parse(row?.last_contact_at || e.created_at || "");
    const label = labels[e.kind];
    const warning = !dated || e.status === "to_book" ? `Confirm the ${label.toLowerCase()} date.`
      : !past && now - contact >= 7 * 24 * HOUR_MS ? "No contact recorded for 7 days." : "";
    return {
      id: e.id, label, at, end, past, booked: dated && e.status === "scheduled",
      warning, company: row?.company_name || e.title || KIND_LABELS[e.kind],
      application: e.application_id, test: isTest(e.kind), location: e.location_or_link,
      when,
    };
  });
  const cutoff = now - 14 * DAY_MS;
  return {
    warnings: items.filter(i => i.warning),
    next: items.filter(i => i.booked && !i.past).sort((a,b) => a.at - b.at),
    past: items.filter(i => i.past && i.end >= cutoff).sort((a,b) => b.at - a.at),
    older: items.filter(i => i.past && i.end < cutoff).sort((a,b) => b.end - a.end),
    pending: items.filter(i => !i.booked),
  };
}

type Invite = PanelEvent & { created_at?: string | null; stage_label?: string | null; prep_notes?: string | null };

// Stored events have no mailbox read receipt. Only trust an explicit label.
export function unreadAssessments(events: Invite[], rows: PanelRow[], now: number) {
  const names = new Map(rows.map(row => [row.id, row.company_name]));
  return events.filter(e => e.kind === "assessment" && ["scheduled", "to_book"].includes(e.status)
    && now - Date.parse(e.created_at ?? "") > 48 * HOUR_MS
    && [e.stage_label, e.prep_notes, e.title].some(value => /^\s*(?:unread\s*$|\[unread\])/i.test(value ?? "")))
    .map(e => ({ id: e.id, company: names.get(e.application_id ?? "") || e.title || "Assessment" }));
}
