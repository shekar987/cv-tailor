// Today's targets on /applications. Confirmed applications, unconfirmed
// submissions, cold emails and follow-ups are counted. LinkedIn invites and
// DMs stay "unknown" until a row is logged in the outreach log.
import type { DailyTargets as Daily } from "../../lib/trackerCounts.ts";

function figure(value: number | null, target: number): string {
  if (value === null) return `—/${target}`;
  return `${value}/${target}`;
}

export default function DailyTargetsStrip({
  daily,
  logging,
  onLog,
}: {
  daily: Daily;
  logging: string | null;
  onLog: (kind: "linkedin_invite" | "linkedin_dm") => void;
}) {
  const inviteKnown = daily.linkedin_invites_today !== null;
  const dmKnown = daily.linkedin_dms_today !== null;
  return (
    <section className="statGrid" data-daily-targets aria-label="Today's targets">
      <div className="statTile" data-daily="confirmed">
        <div className="statTile__value">{figure(daily.confirmed_today, daily.confirmed_target)}</div>
        <div className="statTile__label">Confirmed today</div>
        <div className="statTile__sub">Applied, excluding unconfirmed</div>
      </div>
      <div className="statTile" data-daily="unconfirmed">
        <div className="statTile__value">{daily.unconfirmed_today}</div>
        <div className="statTile__label">Unconfirmed today</div>
        <div className="statTile__sub">{daily.unconfirmed_open} still waiting on a confirmation</div>
      </div>
      <div className="statTile" data-daily="cold">
        <div className="statTile__value">{figure(daily.cold_emails_today, daily.cold_emails_target)}</div>
        <div className="statTile__label">Cold emails today</div>
      </div>
      <div className="statTile" data-daily="followups">
        <div className="statTile__value">{daily.followups_due}</div>
        <div className="statTile__label">Follow-ups due</div>
        <div className="statTile__sub">{daily.followups_sent_today} sent today</div>
      </div>
      <div className="statTile" data-daily="invites">
        <div className="statTile__value">{figure(daily.linkedin_invites_today, daily.linkedin_invites_target)}</div>
        <div className="statTile__label">LinkedIn invites</div>
        <div className="statTile__sub">{inviteKnown ? "Logged today" : "Unknown — not logged yet"}</div>
        <button type="button" className="linkBtn" disabled={logging !== null} onClick={() => onLog("linkedin_invite")}>
          {logging === "linkedin_invite" ? "Logging…" : "Log an invite"}
        </button>
      </div>
      <div className="statTile" data-daily="dms">
        <div className="statTile__value">{figure(daily.linkedin_dms_today, daily.linkedin_dms_target)}</div>
        <div className="statTile__label">LinkedIn DMs</div>
        <div className="statTile__sub">{dmKnown ? "Logged today" : "Unknown — not logged yet"}</div>
        <button type="button" className="linkBtn" disabled={logging !== null} onClick={() => onLog("linkedin_dm")}>
          {logging === "linkedin_dm" ? "Logging…" : "Log a DM"}
        </button>
      </div>
    </section>
  );
}
