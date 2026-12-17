import type { RouteSupabase } from "../routeAuth";

export function needsCheck(step?: string, status?: string) {
  return status === "check_needed" || step === "submit_unconfirmed" || step === "captcha_after_submit";
}

export function controls(prefs: Record<string, unknown> = {}) {
  return { paused: prefs.agentPaused === true };
}

export async function readControls(db: RouteSupabase, userId: string) {
  const { data } = await db.from("user_settings").select("preferences")
    .eq("user_id", userId).maybeSingle().throwOnError();
  return controls(data?.preferences ?? {});
}
