import { DEFAULT_TIMEZONE as uk, dayKey, formatWhen, HOUR_MS } from "./planTime.ts";
import { KIND_LABELS, type PanelEvent, type PanelRow } from "./interviewsPanel.ts";

export function interviewAgenda(rows: (PanelRow & { last_contact_at?: string | null })[], events: (PanelEvent & { created_at?: string | null })[], now: number) {
  const companies = new Map(rows.map(row => [row.id, row]));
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
    const row = companies.get(e.application_id ?? "");
    const contact = Date.parse(row?.last_contact_at || e.created_at || "");
    const warning = !dated || e.status === "to_book" ? "Confirm the interview date."
      : !past && now - contact >= 7 * 24 * HOUR_MS ? "No contact recorded for 7 days." : "";
    const year = dated ? dayKey(at, uk).slice(0, 4) : "";
    return {
      id: e.id, at, past, booked: dated && e.status === "scheduled",
      warning, company: row?.company_name || e.title || KIND_LABELS[e.kind],
      application: e.application_id,
      when: dated ? formatWhen(at, uk, !!e.date_only) + (year === today.slice(0, 4) ? "" : " (" + year + ")")
        + (e.date_only ? " · Time to confirm" : " UK") : "Date to confirm",
    };
  });
  return {
    warnings: items.filter(i => i.warning),
    next: items.filter(i => i.booked && !i.past).sort((a,b) => a.at - b.at),
    past: items.filter(i => i.past).sort((a,b) => b.at - a.at),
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
