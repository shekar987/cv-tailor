import type { RouteSupabase } from "../routeAuth";

export function needsCheck(step?: string, status?: string) {
  return status === "check_needed" || step === "submit_unconfirmed" || step === "captcha_after_submit";
}

export function controls(prefs: Record<string, unknown> = {}) {
  const value = prefs.agentDailySubmitCap;
  const cap = typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10 ? value : 10;
  return { paused: prefs.agentPaused === true, cap };
}

export function capacity(policy: ReturnType<typeof controls>, sent: number, pending: number) {
  return {
    ...policy, sent,
    blocked: policy.paused || sent + pending >= policy.cap,
    active: !policy.paused && pending > 0 && sent + pending <= policy.cap,
  };
}

export async function readControls(db: RouteSupabase, userId: string) {
  const { data } = await db.from("user_settings").select("preferences")
    .eq("user_id", userId).maybeSingle().throwOnError();
  // heartbeat_at is stamped by update_job_status. Tracker edits can change updated_at.
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London" });
  const since = new Date(Date.now() - 26 * 3600000).toISOString();
  const { data: rows } = await db.from("apply_jobs").select("status,confirmation_url,heartbeat_at")
    .eq("user_id", userId)
    .or("status.in.(claimed,processing),and(status.eq.submitted,heartbeat_at.gte." + since + ")")
    .throwOnError();
  const sent = rows.filter(row => row.status === "submitted" && row.confirmation_url &&
    today.format(new Date(row.heartbeat_at)) === today.format()).length;
  return capacity(controls(data?.preferences ?? {}), sent, rows.filter(row => row.status !== "submitted").length);
}
