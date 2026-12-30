import type { RouteSupabase } from "../routeAuth";

export const CHANGED = "This application has changed. Edit it in Applications.";
export const HAND = "You opened this form yourself";

type Job = {
  id: string; status: string; application_id: string | null; updated_at: string; confirmation_url: string | null;
};
type Receipt = {
  stopped?: "sending" | "filling"; claimed_at?: string; heartbeat_at?: string;
  application: string; version: string; jobVersion: string; previous: string; originalNotes: string;
};
type Event = { ts: string; data: Receipt | null };
const waiting = ["queued", "needs_human", "dry_run_done"];

export function undoUntil(job: Job, event?: Event) {
  const r = event?.data;
  if (!event || !r?.version || !r.jobVersion || !r.application || !(waiting.includes(r.previous) || (r.stopped && ["claimed","processing"].includes(r.previous))) ||
    job.status !== "submitted" || job.confirmation_url || job.application_id !== r.application ||
    job.updated_at !== r.jobVersion) return null;
  const start = Date.parse(event.ts);
  const now = Date.now();
  return start <= now && now < start + 86400000 ? start + 86400000 : null;
}

/** Never delete a tracker row. Only our own saved version can resume a partial undo. */
export async function undoSent(db: RouteSupabase, userId: string, job: Job, retry = true): Promise<boolean> {
  const events = () => db.from("apply_events").select("ts,data").eq("job_id", job.id)
    .eq("user_id", userId).order("ts", {ascending:false}).limit(1);
  const {data: event} = await events().eq("step","sent_by_user").maybeSingle().throwOnError();
  if (!event?.data?.jobVersion || job.confirmation_url || job.application_id !== event.data.application) return false;
  const receipt: Receipt = event.data;
  const reservation = async () => (await events().eq("step","one_click_off")
    .eq("data->>undoVersion",receipt.jobVersion).maybeSingle().throwOnError()).data?.data;
  async function completed() {
    const {data} = await db.from("apply_jobs").select("id").eq("user_id",userId).eq("id",job.id)
      .eq("status",receipt.previous).eq("application_id",receipt.application).is("confirmation_url",null)
      .maybeSingle().throwOnError();
    return !!data && !!(await reservation());
  }
  if (job.status !== "submitted") return completed();
  if (!undoUntil(job, event)) return false;
  const [history, proof, prior] = await Promise.all([
    db.from("application_events").select("id").eq("user_id",userId)
      .eq("application_id",receipt.application).limit(1).throwOnError(),
    events().eq("step","extension").eq("data->>status","submitted").maybeSingle().throwOnError(),
    reservation(),
  ]);
  if (history.data.length || proof.data) return false;
  const session = "extension-"+job.id;
  const {data: row} = await db.from("applications").select("status,date_applied,followup_date,notes,updated_at")
    .eq("user_id",userId).eq("id",receipt.application).eq("tailor_session_id",session).maybeSingle().throwOnError();
  if (!row) return false;
  let savedVersion = row.updated_at;
  if (row.status === "saved") {
    // A lost reservation leaves no saved timestamp. Only the exact result of the first write can resume.
    if (row.date_applied !== null || row.followup_date !== null || row.notes !== receipt.originalNotes ||
        (prior && prior.savedVersion !== savedVersion)) return false;
  } else {
    if (prior || row.status !== "applied" || row.updated_at !== receipt.version) return false;
    const {data} = await db.from("applications").update({status:"saved",date_applied:null,followup_date:null,
      notes:receipt.originalNotes}).eq("user_id",userId).eq("id",receipt.application)
      .eq("status","applied").eq("updated_at",receipt.version).eq("tailor_session_id",session)
      .select("updated_at").maybeSingle().throwOnError();
    if (!data) {
      // Another device may have won the tracker write. Read its result before deciding.
      if (!retry) return completed();
      const {data: latest} = await db.from("apply_jobs").select("*").eq("user_id",userId)
        .eq("id",job.id).maybeSingle().throwOnError();
      return !!latest && undoSent(db,userId,latest,false);
    }
    savedVersion = data.updated_at;
  }
  if (!prior && !(await reservation())) {
    await db.from("apply_events").insert({job_id:job.id,user_id:userId,step:"one_click_off",message:HAND,
      data:{byHand:true,undoVersion:receipt.jobVersion,savedVersion}}).throwOnError();
  }
  const {data} = await db.from("apply_jobs").update({status:receipt.previous,mode:"dry_run",
    claimed_by:null,claimed_at:receipt.claimed_at ?? null,heartbeat_at:receipt.heartbeat_at ?? null})
    .eq("user_id",userId).eq("id",job.id).eq("status","submitted").eq("application_id",receipt.application)
    .eq("updated_at",receipt.jobVersion).is("confirmation_url",null).select("id").maybeSingle().throwOnError();
  return !!data || completed();
}
