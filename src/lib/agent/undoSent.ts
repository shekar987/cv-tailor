import type { RouteSupabase } from "../routeAuth";

export const CHANGED = "This application has changed. Edit it in Applications.";
export const HAND = "You opened this form yourself";

type Job = {
  id: string; status: string; application_id: string | null; updated_at: string; confirmation_url: string | null;
};
type Receipt = {
  application: string; version: string; jobVersion: string; previous: string; originalNotes: string;
};
type Event = { ts: string; data: Receipt | null };
const waiting = ["queued", "needs_human", "dry_run_done"];

export function undoUntil(job: Job, event?: Event) {
  const r = event?.data;
  if (!event || !r?.version || !r.jobVersion || !r.application || !waiting.includes(r.previous) ||
    job.status !== "submitted" || job.confirmation_url || job.application_id !== r.application ||
    job.updated_at !== r.jobVersion) return null;
  const start = Date.parse(event.ts);
  const now = Date.now();
  return start <= now && now < start + 86400000 ? start + 86400000 : null;
}

/** Never delete a tracker row. Only our own saved version can resume a partial undo. */
export async function undoSent(db: RouteSupabase, userId: string, job: Job) {
  const events = () => db.from("apply_events").select("ts,data").eq("job_id", job.id)
    .eq("user_id", userId).order("ts", {ascending:false}).limit(1);
  const {data: event} = await events().eq("step","sent_by_user").maybeSingle().throwOnError();
  if (!event || !undoUntil(job, event)) return false;
  const receipt: Receipt = event.data;
  const [history, proof, prior] = await Promise.all([
    db.from("application_events").select("id").eq("user_id",userId)
      .eq("application_id",receipt.application).limit(1).throwOnError(),
    events().eq("step","extension").eq("data->>status","submitted").maybeSingle().throwOnError(),
    events().eq("step","one_click_off").maybeSingle().throwOnError(),
  ]);
  if (history.data.length || proof.data) return false;
  const own = () => db.from("applications");
  if (prior.data?.data?.undoVersion === receipt.jobVersion) {
    const {data} = await own().select("id").eq("user_id",userId).eq("id",receipt.application)
      .eq("status","saved").eq("updated_at",prior.data.data.savedVersion).maybeSingle().throwOnError();
    if (!data) return false;
  } else {
    const {data} = await own().update({status:"saved",date_applied:null,followup_date:null,
      notes:receipt.originalNotes}).eq("user_id",userId).eq("id",receipt.application)
      .eq("status","applied").eq("updated_at",receipt.version).eq("tailor_session_id","extension-"+job.id)
      .select("updated_at").maybeSingle().throwOnError();
    if (!data) return false;
    // Reserve the job for hand delivery before exposing it to any waiting browser.
    await db.from("apply_events").insert({job_id:job.id,user_id:userId,step:"one_click_off",message:HAND,
      data:{byHand:true,undoVersion:receipt.jobVersion,savedVersion:data.updated_at}}).throwOnError();
  }
  const {data} = await db.from("apply_jobs").update({status:receipt.previous,mode:"dry_run",
    claimed_by:null,claimed_at:null,heartbeat_at:null}).eq("user_id",userId).eq("id",job.id)
    .eq("status","submitted").eq("application_id",receipt.application).eq("updated_at",receipt.jobVersion)
    .is("confirmation_url",null).select("id").maybeSingle().throwOnError();
  return !!data;
}
