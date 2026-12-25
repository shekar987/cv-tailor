import type { RouteSupabase } from "./routeAuth";
import { MAX_TRACKED_APPLICATIONS, readApplicationPages, type OrderableQuery } from "./applicationRows.ts";
import { readFlags, type FlaggedRow } from "./applicationFlags.ts";

export async function readApplicationFlags(db: RouteSupabase, userId: string) {
  const {rows,error} = await readApplicationPages<FlaggedRow>(() => db.from("applications")
    .select("id,company_name,role,tailor_session_id,notes")
    .eq("user_id",userId).like("notes","%[jh:%") as unknown as OrderableQuery, MAX_TRACKED_APPLICATIONS);
  if (error) throw new Error("Could not check application flags.");
  return rows.filter(row => {
    const flags = readFlags(row.notes);
    return flags.ownAnswer || flags.referralPending;
  });
}
