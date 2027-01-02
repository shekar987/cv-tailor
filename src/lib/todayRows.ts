import type { RouteSupabase } from "./routeAuth";
import type { NeedRow } from "./needsYou.ts";
import { storedInList } from "./applicationRows.ts";
import { isEnding } from "./closing.ts";
import { londonToday } from "./todayView.ts";
import { STATUSES, CLOSED_STATUSES, isWriteAgainDate } from "./tracker.ts";

const ended = storedInList(STATUSES.filter(s => CLOSED_STATUSES.has(s)));
const endings = storedInList(STATUSES.filter(s => isEnding(s)));
const base = "id,company_name,role,status,source,date_applied,followup_date";
const contact = base + ",last_contact_from,last_contact_at";
const referral = contact + ",referral,referrer_name,referral_status";
const closed = referral + ",closed_at,outcome:pending_outcome->>outcome,outcome_date:pending_outcome->>date,dismissed:pending_outcome->dismissed";
const cold = closed + ",contact_email";
const pageSize = 500;

type Light = NeedRow & {outcome?: string; outcome_date?: string; dismissed?: boolean};

/** Ended applications whose day to write again has come. An old chase date left on one is not that. */
async function readWriteAgain(db: RouteSupabase, userId: string): Promise<NeedRow[]> {
  const {data,error} = await db.from("applications").select(base).eq("user_id",userId)
    .filter("status","in",endings).lte("followup_date",londonToday()).order("followup_date",{ascending:false}).limit(pageSize);
  if (error || !data) throw new Error("Could not read applications");
  return (data as unknown as NeedRow[]).filter(row => isWriteAgainDate(row.followup_date,row.date_applied));
}

export async function readTodayRows(db: RouteSupabase, userId: string): Promise<NeedRow[]> {
  const [live, again] = await Promise.all([readLiveRows(db,userId), readWriteAgain(db,userId)]);
  return [...live, ...again];
}

async function readLiveRows(db: RouteSupabase, userId: string): Promise<NeedRow[]> {
  for (const columns of [cold + ",next_deadline", cold, closed, referral, contact, base]) {
    function query(fields: string) {
      const q = db.from("applications").select(fields).eq("user_id",userId).not("status","in",ended);
      return columns.includes("closed_at") ? q.is("closed_at",null) : q;
    }

    // Only tag membership is needed. The database matches a whole marker line
    // and returns IDs only. No note contents cross the database boundary.
    async function flagged(tag: string) {
      const ids = new Set<string>();
      for (let offset = 0; ; offset += pageSize) {
        const {data,error} = await query("id").filter("notes","match",`(^|\\n)\\[jh:${tag}\\]\\r?(\\n|$)`)
          .order("id").range(offset,offset+pageSize-1);
        if (error || !data) throw new Error("Could not read application flags");
        for (const row of data as unknown as {id:string}[]) ids.add(row.id);
        if (data.length < pageSize) return ids;
      }
    }

    const rows: Light[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const {data,error} = await query(columns).order("id").range(offset,offset+pageSize-1);
      if (error?.code === "42703" || error?.code === "PGRST204") break;
      if (error || !data) throw new Error("Could not read applications");
      rows.push(...data as unknown as Light[]);
      if (data.length === pageSize) continue;
      if (!rows.length) return [];
      const [pending, own] = await Promise.all([flagged("referral-pending"),flagged("own-answer")]);
      return rows.map(({outcome,outcome_date,dismissed,...row}) => ({
        ...row,
        pending_outcome: outcome ? {outcome,date:outcome_date,dismissed} : null,
        applicationFlags: pending.has(row.id) || own.has(row.id)
          ? {referralPending:pending.has(row.id),ownAnswer:own.has(row.id)} : undefined,
      }));
    }
  }
  throw new Error("Could not read applications");
}
