import { DEFAULT_TIMEZONE as uk, dayKey, formatWhen, HOUR_MS } from "./planTime.ts";
import { KIND_LABELS, type PanelEvent, type PanelRow } from "./interviewsPanel.ts";

export function interviewAgenda(rows: PanelRow[], events: PanelEvent[], now: number) {
  const companies = new Map(rows.map(row => [row.id, row.company_name]));
  const today = dayKey(now, uk);
  const items = events.filter(e =>
    ["interview", "video", "screening_call"].includes(e.kind) &&
    ["scheduled", "to_book"].includes(e.status)
  ).map(e => {
    const at = Date.parse(e.starts_at || e.due_at || "");
    const end = Date.parse(e.ends_at || "");
    const dated = Number.isFinite(at);
    const past = dated && e.status === "scheduled" && (e.date_only
      ? dayKey(at, uk) < today
      : (Number.isFinite(end) ? end : at + HOUR_MS) <= now);
    const year = dated ? dayKey(at, uk).slice(0, 4) : "";
    return {
      id: e.id, at, past, booked: dated && e.status === "scheduled",
      company: companies.get(e.application_id ?? "") || e.title || KIND_LABELS[e.kind],
      application: e.application_id,
      when: dated ? formatWhen(at, uk, !!e.date_only) + (year === today.slice(0, 4) ? "" : " (" + year + ")")
        + (e.date_only ? " · Time to confirm" : " UK") : "Date to confirm",
    };
  });
  return {
    next: items.filter(i => i.booked && !i.past).sort((a,b) => a.at - b.at),
    past: items.filter(i => i.past).sort((a,b) => b.at - a.at),
    pending: items.filter(i => !i.booked),
  };
}
