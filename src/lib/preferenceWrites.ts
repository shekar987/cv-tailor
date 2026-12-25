import type { RouteSupabase } from "./routeAuth";

const keys = ["first_verdict_at","first_tailored_at","first_download_at"] as const;
type FirstDate = typeof keys[number];
export type FirstDates = Partial<Record<FirstDate,string>>;

export function firstDates(values: Record<string,unknown>): FirstDates {
  const dates: FirstDates = {};
  for (const key of keys) {
    const value = values[key];
    if (typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
      Number.isFinite(Date.parse(value))) dates[key] = value;
  }
  return dates;
}

// Preferences share one JSON column. Retry a racing insert or update against
// the latest row instead of writing an old snapshot from the browser.
async function change(db: RouteSupabase, userId: string,
  update: (current: Record<string,unknown>) => Record<string,unknown> | null) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const {data,error} = await db.from("user_settings").select("preferences,updated_at")
      .eq("user_id",userId).maybeSingle();
    if (error) throw error;
    const current = data?.preferences ?? {};
    if (typeof current !== "object" || Array.isArray(current)) throw Error("Invalid preferences");
    const patch = update(current);
    if (!patch) return;
    const preferences = {...current,...patch};
    if (!data) {
      const added = await db.from("user_settings").insert({user_id:userId,preferences,updated_at:new Date().toISOString()});
      if (added.error?.code === "23505") continue;
      if (added.error) throw added.error;
      return;
    }
    const updated_at = new Date(Math.max(Date.now(),Date.parse(data.updated_at)+1)).toISOString();
    const saved = await db.from("user_settings").update({preferences,updated_at})
      .eq("user_id",userId).eq("updated_at",data.updated_at).select("user_id").maybeSingle();
    if (saved.error) throw saved.error;
    if (saved.data) return;
  }
  throw Error("Preferences changed during save");
}

export function patchPreferences(db: RouteSupabase,userId: string,patch: Record<string,unknown>) {
  const edits = {...patch};
  for (const key of keys) delete edits[key];
  return change(db,userId,()=>edits);
}

export async function recordFirst(db: RouteSupabase,userId: string,key: FirstDate,when: string) {
  try {
    await change(db,userId,current=> current[key] != null ? null : {[key]:when});
  } catch {
    // Best effort. The next successful action can try again.
  }
}
