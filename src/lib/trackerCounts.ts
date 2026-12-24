// The tracker's counts (6 Nov 2026, Chunk 19): what GET /api/applications/counts
// answers and what /applications draws, from one place, so the tiles read the
// same number whether they came from the server (first paint) or the full list.
//
// "Follow-ups due" became "due this week". The old tile counted every live row
// whose follow-up date had passed, 240 on 6 Nov, most of them cadences that
// had run out weeks before: a number no one can act on. This week is Monday to
// Sunday of the week that holds `today`, earlier days included (a follow-up
// due on Monday is still this week's on Thursday).
//
// Relative .ts imports only, so it runs under node:test.
import { tabCounts, type TabKey } from "./applicationStage.ts";
import { SUBMITTED_UNCONFIRMED, isConfirmedApplication, isFollowupDueThisWeek, normalizeStatus, weekOf } from "./tracker.ts";
import { followupsDueToday, type DueTodayCount } from "./followupsDue.ts";
import { dayMonthYear } from "./planTime.ts";

export { isFollowupDueThisWeek, weekOf };

export function followupsDueThisWeek(rows: readonly { followup_date: string | null | undefined; status: unknown }[], today: string): number {
  return rows.filter((r) => isFollowupDueThisWeek(r, today)).length;
}

export const DAILY_TARGETS = {
  confirmedApplications: 15,
  coldEmails: 20,
  linkedinInvites: 10,
  linkedinDms: 15,
} as const;

export type DailyTargets = {
  /** Applied (and further) today, not cold emails, not Submitted, unconfirmed. */
  confirmed_today: number;
  confirmed_target: typeof DAILY_TARGETS.confirmedApplications;
  /** Forms submitted today that are still waiting on a confirmation. */
  unconfirmed_today: number;
  /** Every row still Submitted, unconfirmed, whichever day it was sent. */
  unconfirmed_open: number;
  cold_emails_today: number;
  cold_emails_target: typeof DAILY_TARGETS.coldEmails;
  /** Follow-ups due today or overdue (the same total as followups_due_today). */
  followups_due: number;
  /** Stamped note lines from today that say a follow-up was sent. */
  followups_sent_today: number;
  /** Null when no outreach log is available: unknown, never a pretend zero. */
  linkedin_invites_today: number | null;
  linkedin_invites_target: typeof DAILY_TARGETS.linkedinInvites;
  linkedin_dms_today: number | null;
  linkedin_dms_target: typeof DAILY_TARGETS.linkedinDms;
};

export type OutreachToday = { invites: number | null; dms: number | null };

export type TrackerCounts = {
  counts: Record<TabKey, number>;
  total: number;
  followups_due_this_week: number;
  /** "Follow-ups due today" (Chunk 23, lib/followupsDue): today or earlier, sent, live, no ending waiting. */
  followups_due_today: DueTodayCount;
  week: { from: string; to: string };
  daily: DailyTargets;
};

type DailyRow = {
  status: unknown;
  source?: string | null;
  date_applied?: string | null;
  notes?: string | null;
  last_contact_from?: string | null; followup_date?: string | null;
  pending_outcome?: unknown;
};

function onDay(date: string | null | undefined, today: string): boolean {
  return !!date && date.slice(0, 10) === today;
}

// Stamps can be "28 Nov 2026 09:00" or "[28 Nov 2026]". A mailbox
// review or a completed reminder isn't evidence of a sent message.
const FOLLOWUP_SENT_RE =
  /\bfollow[- ]?ups?\b[^.!\n]{0,48}\b(?:sent|emailed|replied|done)\b|\b(?:sent|emailed)\b[^.!\n]{0,48}\bfollow[- ]?ups?\b/i;
const NOT_SENT_RE =
  /\b(?:not|never|nothing|unsent|wasn't|wasn’t|didn't|didn’t|no (?:chase|message|email|follow[- ]?ups?)|follow[- ]?up reminder|cleared when marked)\b/i;

function confirmsFollowup(line: string): boolean {
  // Check each clause separately, so "Follow-up sent. No reply yet." counts.
  return line.split(/[.!?;]+/).some((part) => {
    const clause = part.replace(/\bGmail Sent\b/gi, "");
    return FOLLOWUP_SENT_RE.test(clause) && !NOT_SENT_RE.test(clause);
  });
}

export function followupsSentToday(rows: readonly { notes?: string | null }[], today: string): number {
  const label = dayMonthYear(today);
  let n = 0;
  for (const row of rows) {
    for (const line of (row.notes ?? "").split("\n")) {
      const text = line.trim();
      const stamp = text.startsWith("[") ? "[" + label + "]" : label;
      if (!text.startsWith(stamp) || /\d/.test(text.charAt(stamp.length))) continue;
      if (confirmsFollowup(text.slice(stamp.length))) n++;
    }
  }
  return n;
}

/**
 * The day's targets. LinkedIn invites and DMs stay null until an outreach log
 * supplies them: there is no zero to show when nothing records those sends.
 * `outreach` null means the log could not be read.
 */
export function dailyTargets(rows: readonly DailyRow[], today: string, outreach: OutreachToday | null = null): DailyTargets {
  let confirmed = 0;
  let unconfirmedToday = 0;
  let unconfirmedOpen = 0;
  let cold = 0;
  for (const row of rows) {
    const status = normalizeStatus(row.status);
    if (status === SUBMITTED_UNCONFIRMED) {
      unconfirmedOpen++;
      if (onDay(row.date_applied, today)) unconfirmedToday++;
    }
    if (!onDay(row.date_applied, today)) continue;
    if (row.source === "cold-email") {
      if (status && status !== "saved" && status !== "withdrawn") cold++;
      continue;
    }
    if (isConfirmedApplication(row.status)) confirmed++;
  }
  return {
    confirmed_today: confirmed,
    confirmed_target: DAILY_TARGETS.confirmedApplications,
    unconfirmed_today: unconfirmedToday,
    unconfirmed_open: unconfirmedOpen,
    cold_emails_today: cold,
    cold_emails_target: DAILY_TARGETS.coldEmails,
    followups_due: followupsDueToday(rows.map((r) => ({ last_contact_from: r.last_contact_from, followup_date: r.followup_date ?? null, status: r.status, pending_outcome: r.pending_outcome })), today).total,
    followups_sent_today: followupsSentToday(rows, today),
    linkedin_invites_today: outreach ? outreach.invites : null,
    linkedin_invites_target: DAILY_TARGETS.linkedinInvites,
    linkedin_dms_today: outreach ? outreach.dms : null,
    linkedin_dms_target: DAILY_TARGETS.linkedinDms,
  };
}

/**
 * The counts the page's tabs and tiles show, over every row: one per row, from its
 * STORED status alone (lib/applicationStage tabOfRow). Since Chunk JH-2 a row's stage
 * is moved when its event is logged, so there is no longer a second, event-derived tab.
 */
export function trackerCounts(
  rows: readonly { id: string; status: unknown; last_contact_from?: string | null; followup_date?: string | null; pending_outcome?: unknown; source?: string | null; date_applied?: string | null; notes?: string | null }[],
  today: string,
  outreach: OutreachToday | null = null
): TrackerCounts {
  return {
    counts: tabCounts(rows),
    total: rows.length,
    followups_due_this_week: followupsDueThisWeek(rows.map((r) => ({ last_contact_from: r.last_contact_from, followup_date: r.followup_date ?? null, status: r.status })), today),
    followups_due_today: followupsDueToday(rows.map((r) => ({ last_contact_from: r.last_contact_from, followup_date: r.followup_date ?? null, status: r.status, pending_outcome: r.pending_outcome })), today),
    week: weekOf(today),
    daily: dailyTargets(rows, today, outreach),
  };
}
