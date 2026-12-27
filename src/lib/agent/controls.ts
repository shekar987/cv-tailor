import type { RouteSupabase } from "../routeAuth";

export function needsCheck(step?: string | null, status?: string) {
  return status === "check_needed" || step === "submit_unconfirmed" || step === "captcha_after_submit";
}

export function controls(prefs: Record<string, unknown> = {}) {
  const value = prefs.agentDailySubmitCap;
  const cap = typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10 ? value : 10;
  // Off until the user has read what we tell employers and switched it on.
  return { paused: prefs.agentPaused === true, cap, oneClick: prefs.agentOneClick === true, notices: prefs.agentOneClickNotices === true };
}

export function capacity<P extends { paused: boolean; cap: number }>(policy: P, sent: number, pending: number) {
  return {
    ...policy, sent, pending,
    blocked: policy.paused || sent + pending >= policy.cap,
    active: !policy.paused && pending > 0 && sent + pending <= policy.cap,
  };
}

type Claim = { status: string; heartbeat_at?: string | null; claimed_at?: string | null };

export function claimExpiry(job: Claim) {
  if (job.status !== "claimed" && job.status !== "processing") return null;
  // A resumed claim may still carry the previous attempt's heartbeat.
  const last = Math.max(...[job.heartbeat_at, job.claimed_at]
    .map(value => Date.parse(value ?? "")).filter(Number.isFinite));
  return Number.isFinite(last) ? last + 2 * 3600000 : null;
}

export function claimRetry(job: Claim, checked: boolean, now = Date.now()) {
  const expiry = claimExpiry(job);
  if (expiry === null) return null;
  if (expiry > now) return "live";
  return checked ? "retry" : "check";
}

export async function readControls(db: RouteSupabase, userId: string, now = Date.now()) {
  const { data } = await db.from("user_settings").select("preferences")
    .eq("user_id", userId).maybeSingle().throwOnError();
  // heartbeat_at is stamped by update_job_status. Tracker edits can change updated_at.
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London" });
  const since = new Date(now - 26 * 3600000).toISOString();
  const { data: rows } = await db.from("apply_jobs").select("status,confirmation_url,heartbeat_at,claimed_at")
    .eq("user_id", userId)
    .or("status.in.(claimed,processing),and(status.eq.submitted,heartbeat_at.gte." + since + ")")
    .throwOnError();
  const sent = rows.filter(row => row.status === "submitted" && row.confirmation_url &&
    today.format(new Date(row.heartbeat_at)) === today.format(now)).length;
  const prefs = data?.preferences ?? {};
  return {
    ...capacity(controls(prefs), sent, rows.filter(row => claimRetry(row, false, now) === "live").length),
    hasCheckedJob: !!(prefs.first_verdict_at || prefs.first_tailored_at || prefs.first_download_at),
  };
}

const steps: Record<string, string> = {
  extension_start: "Started filling the form", extension: "Form update",
  fit_gate: "Checked job fit", tailored_cv: "Tailored CV ready",
  cv_wait: "Waiting for a CV", honesty_hold: "Check your CV",
  one_click: "You pressed Apply", one_click_off: "Apply needs a new press", cv_accepted: "CV accepted", approved_answer: "Answer saved", form_review: "Answers for this job", ask_first: "Form read", send_approved: "Send pressed", sent_by_user: "You sent it yourself", retry_checked: "Retry approved",
  observed: "Checked the form", submit_unconfirmed: "No confirmation received",
  captcha_after_submit: "Check the security challenge",
};
export function eventLabel(step: string) {
  return Object.hasOwn(steps, step) ? steps[step] : step.replaceAll("_", " ");
}

export function updateControls(current: Record<string, unknown>, body: Record<string, unknown>) {
  const { cap, paused, oneClick, notices } = body;
  if (typeof paused !== "boolean" && typeof oneClick !== "boolean" && cap === undefined) return null;
  if (oneClick === true && body.read !== true) return null;
  if (cap !== undefined && (typeof cap !== "number" || !Number.isInteger(cap) || cap < 1 || cap > 10))
    return null;
  const preferences = { ...current };
  if (typeof paused === "boolean") preferences.agentPaused = paused;
  if (cap !== undefined) preferences.agentDailySubmitCap = cap;
  if (typeof oneClick === "boolean") preferences.agentOneClick = oneClick;
  if (oneClick === true) preferences.agentOneClickNotices = notices === true;
  return preferences;
}
