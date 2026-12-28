import { isColdEmailRow } from "./applicationLog.ts";
import { applicationForm } from "./jobLinkForm.ts";
import { UNDATED_ENDINGS } from "./applicationFields.ts";
import { addDays } from "./planTime.ts";
import { isSubmitted, normalizeStatus, READY_TO_SUBMIT } from "./tracker.ts";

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

/** What a sent row counts for, or null when it was not sent. */
function result(row: Omit<Send, "date_applied">) {
  if (!normalizeStatus(row.status) || !isSubmitted(row.status)) return null;
  const stages = [row.status, ...(row.stages_reached ?? [])].map(stage => normalizeStatus(stage) ?? "");
  return {
    replied: row.last_contact_from === "them" || stages.some(stage => answered.has(stage)),
    interviewed: stages.some(stage => interviewed.has(stage)),
  };
}

export function replyRates(rows: Send[], outreach: Outreach[] | null, today: string): Rate[] {
  const from = addDays(today, -29);
  const within = (date: string | null) => date && date >= from && date <= today;
  const application = { source: "Application", sent: 0, replies: 0, interviews: 0 };
  const cold = { source: "Cold email", sent: 0, replies: 0, interviews: 0 };
  for (const row of rows) {
    const counts = within(row.date_applied) && result(row);
    if (!counts) continue;
    const rate = isColdEmailRow(row) ? cold : application;
    rate.sent++;
    if (counts.replied) rate.replies++;
    if (counts.interviewed) rate.interviews++;
  }
  const messages = outreach?.filter(m => within(m.logged_on) && ["linkedin_dm", "linkedin_invite"].includes(m.kind));
  // Outreach has no reply or stage column. Require an explicit marker in the saved note.
  const replies = messages?.filter(m => /^(?:\[reply\]|replied\b|reply received\b)/i.test(m.note?.trim() ?? ""));
  return [application, cold, { source: "LinkedIn", sent: messages?.length ?? null, replies: replies?.length ?? 0, interviews: null }];
}

export type FormSend = Omit<Send, "date_applied"> & { date_applied?: string | null; id: string; notes?: string | null };
export type QueuedLink = { application_id: string | null; job_url: string };
export type FormRate = { source: string; sent: number; replies: number; interviews: number };
export type ByForm = { byForm: FormRate[]; notKnown: number };

// Below this a count says more about luck than about the form.
export const MIN_FORM_SENT = 25;
export const formsToShow = (forms: FormRate[]) => forms.filter(form => form.sent >= MIN_FORM_SENT);

/** A parked row that was closed before it was sent: an ending with no date and no stage after Ready to submit. */
function neverSent(row: FormSend): boolean {
  const status = normalizeStatus(row.status);
  if (row.date_applied || !status || !UNDATED_ENDINGS.has(status)) return false;
  return !(row.stages_reached ?? []).some(stage => {
    const reached = normalizeStatus(stage);
    return reached && reached !== READY_TO_SUBMIT && !UNDATED_ENDINGS.has(reached);
  });
}

/** Every sent application by the form it went through, whatever its date. Cold emails are left out. */
export function ratesByForm(rows: FormSend[], queued: QueuedLink[]): ByForm {
  const links = new Map<string, string[]>();
  for (const { application_id, job_url } of queued) {
    if (application_id) links.set(application_id, [...(links.get(application_id) ?? []), job_url]);
  }
  const forms = new Map<string, FormRate>();
  let notKnown = 0;
  for (const row of rows) {
    const counts = isColdEmailRow(row) || neverSent(row) ? null : result(row);
    if (!counts) continue;
    const source = applicationForm(links.get(row.id), row.notes);
    if (!source) { notKnown++; continue; }
    const rate = forms.get(source) ?? { source, sent: 0, replies: 0, interviews: 0 };
    forms.set(source, rate);
    rate.sent++;
    if (counts.replied) rate.replies++;
    if (counts.interviewed) rate.interviews++;
  }
  return { byForm: [...forms.values()].sort((a, b) => b.sent - a.sent || a.source.localeCompare(b.source)), notKnown };
}
