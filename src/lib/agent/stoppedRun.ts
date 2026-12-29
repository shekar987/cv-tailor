// A form that was being filled when Chrome was closed or the computer slept (JH-133). Nothing comes back from such a
// run, so time decides that it stopped, and its events say whether it can have sent anything. Pure, but for the one read.
import type { RouteSupabase } from "../routeAuth";

export type Claim = { status: string; heartbeat_at?: string | null; claimed_at?: string | null };

/** When the run last said something. Null: nothing is running. */
export function lastNews(job: Claim) {
  if (job.status !== "claimed" && job.status !== "processing") return null;
  // A resumed claim may still carry the previous attempt's heartbeat.
  const last = Math.max(...[job.heartbeat_at, job.claimed_at]
    .map(value => Date.parse(value ?? "")).filter(Number.isFinite));
  return Number.isFinite(last) ? last : null;
}

/** The extension says nothing between taking a job and its result, and its longest waits add up to about 12 minutes
 *  (tests/stoppedRun). A PC worker says every 20 seconds that it is alive. After this long without news a run has stopped. */
export const QUIET_MS = 30 * 60000;
export const quietAt = (job: Claim) => { const last = lastNews(job); return last === null ? null : last + QUIET_MS; };

/** The steps that say what kind of run it is. */
const RUN_STEPS = ["extension_start", "extension", "send_approved", "retry_checked"];
export const isRunStep = (step: string) => RUN_STEPS.includes(step);

/** `step`: the newest run step of the job. "filling": that run could not press Submit, because the extension does so only
 *  right after "send_approved". "sending": it may have. So it is too when we cannot tell, for example on a PC worker. */
export function stoppedRun(job: Claim, step: string | null | undefined, now = Date.now()): "filling" | "sending" | null {
  const quiet = quietAt(job);
  if (quiet === null || quiet > now) return null;
  return !job.heartbeat_at && (step === "extension_start" || step === "extension") ? "filling" : "sending";
}

/** The same for one job, read from its events. */
export async function readStoppedRun(db: RouteSupabase, userId: string, job: Claim & { id: string }) {
  if (lastNews(job) === null) return null;
  const { data } = await db.from("apply_events").select("step").eq("user_id", userId).eq("job_id", job.id)
    .in("step", RUN_STEPS).order("ts", { ascending: false }).limit(1).maybeSingle().throwOnError();
  return stoppedRun(job, data?.step);
}
