import { isColdEmailRow } from "./applicationLog.ts";
import { addDays } from "./planTime.ts";
import { isSubmitted, normalizeStatus } from "./tracker.ts";

export type Send = {
  date_applied: string | null;
  status: string;
  source?: string | null;
  role?: string | null;
  last_contact_from?: string | null;
  stages_reached?: string[] | null;
};
export type Outreach = { logged_on: string; kind: string; note?: string | null };
export type Rate = { source: string; sent: number | null; replies: number };

export function rateLine({ source, sent, replies }: Rate) {
  if (sent === null) return source + " · Unavailable";
  if (source === "LinkedIn" && replies === 0 && sent >= 5) {
    return source + " · " + sent + " sent, replies not recorded";
  }
  const rate = sent < 5 ? "Not enough yet" : Math.round(100 * replies / sent) + "%";
  return [source, replies + "/" + sent, rate].join(" · ");
}

// A recorded outcome counts once, even if the latest message was ours.
const answered = new Set(["screening", "assessment", "interview", "offer", "accepted", "rejected"]);
export function replyRates(rows: Send[], outreach: Outreach[] | null, today: string): Rate[] {
  const from = addDays(today, -29);
  const within = (date: string | null) => date && date >= from && date <= today;
  const application = { source: "Application", sent: 0, replies: 0 };
  const cold = { source: "Cold email", sent: 0, replies: 0 };
  for (const row of rows) {
    if (!within(row.date_applied) || !normalizeStatus(row.status) || !isSubmitted(row.status)) continue;
    const rate = isColdEmailRow(row) ? cold : application;
    rate.sent++;
    if (row.last_contact_from === "them" ||
      [row.status, ...(row.stages_reached ?? [])].some(stage => answered.has(normalizeStatus(stage) ?? ""))) rate.replies++;
  }
  const messages = outreach?.filter(m => within(m.logged_on) && ["linkedin_dm", "linkedin_invite"].includes(m.kind));
  // Outreach has no reply column. Require an explicit marker in the saved note.
  const replies = messages?.filter(m => /^(?:\[reply\]|replied\b|reply received\b)/i.test(m.note?.trim() ?? ""));
  return [application, cold, { source: "LinkedIn", sent: messages?.length ?? null, replies: replies?.length ?? 0 }];
}
