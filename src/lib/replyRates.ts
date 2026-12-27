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
// replies counts any answer. interviews is null when the source records no stage.
export type Rate = { source: string; sent: number | null; replies: number; interviews?: number | null };

export function rateLine({ source, sent, replies, interviews }: Rate) {
  if (sent === null) return `${source}: unavailable`;
  if (source === "LinkedIn" && replies === 0 && sent >= 5) {
    return `${source}: ${sent} sent, replies not recorded`;
  }
  const counts = [`${sent} sent`, `${replies} answered`];
  if (typeof interviews === "number") counts.push(`${interviews} ${interviews === 1 ? "interview" : "interviews"}`);
  else if (sent >= 5) counts.push("interviews not recorded");
  return `${source}: ${counts.join(", ")}${sent < 5 ? ". Not enough yet" : ""}`;
}

// A recorded outcome counts once, even if the latest message was ours.
const answered = new Set(["screening", "assessment", "interview", "offer", "accepted", "rejected"]);
// A screening call or a test is an answer. Only these stages are an interview.
const interviewed = new Set(["interview", "offer", "accepted"]);
export function replyRates(rows: Send[], outreach: Outreach[] | null, today: string): Rate[] {
  const from = addDays(today, -29);
  const within = (date: string | null) => date && date >= from && date <= today;
  const application = { source: "Application", sent: 0, replies: 0, interviews: 0 };
  const cold = { source: "Cold email", sent: 0, replies: 0, interviews: 0 };
  for (const row of rows) {
    if (!within(row.date_applied) || !normalizeStatus(row.status) || !isSubmitted(row.status)) continue;
    const rate = isColdEmailRow(row) ? cold : application;
    rate.sent++;
    const stages = [row.status, ...(row.stages_reached ?? [])].map(stage => normalizeStatus(stage) ?? "");
    if (row.last_contact_from === "them" || stages.some(stage => answered.has(stage))) rate.replies++;
    if (stages.some(stage => interviewed.has(stage))) rate.interviews++;
  }
  const messages = outreach?.filter(m => within(m.logged_on) && ["linkedin_dm", "linkedin_invite"].includes(m.kind));
  // Outreach has no reply or stage column. Require an explicit marker in the saved note.
  const replies = messages?.filter(m => /^(?:\[reply\]|replied\b|reply received\b)/i.test(m.note?.trim() ?? ""));
  return [application, cold, { source: "LinkedIn", sent: messages?.length ?? null, replies: replies?.length ?? 0, interviews: null }];
}
