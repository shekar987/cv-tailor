// GET /api/applications/counts (6 Nov 2026, Chunk 19): the tab counts and the
// follow-ups due this week, over every row of the caller's (RLS), without the
// rows. /applications reads it beside its first 50-row page, so the tabs and
// the tile are right before the full list has arrived. No model call.
//
// ?today=YYYY-MM-DD is the viewer's own date (the page's "today"); without it,
// London's. The week is Monday to Sunday (lib/trackerCounts).
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized } from "@/lib/routeAuth";
import { readApplicationPages, type OrderableQuery } from "@/lib/applicationRows";
import { trackerCounts, type OutreachToday } from "@/lib/trackerCounts";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

// The viewer's date, if it is within a day of London's (anything else is not a "today").
function todayFrom(param: string | null): string {
  const london = dayKey(Date.now(), DEFAULT_TIMEZONE);
  if (!param || !DATE_RE.test(param)) return london;
  const gap = Math.abs(Date.parse(`${param}T00:00:00Z`) - Date.parse(`${london}T00:00:00Z`));
  return Number.isFinite(gap) && gap <= DAY_MS ? param : london;
}

export async function GET(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;
    const today = todayFrom(new URL(req.url).searchParams.get("today"));

    // pending_outcome for "Follow-ups due today" (an ending waiting on a row leaves it out);
    // a database without migration 20261104130000 is read without it.
    type CountRow = { last_contact_from?: string | null; id: string; status: string; followup_date: string | null; pending_outcome?: unknown; date_applied?: string | null; source?: string | null; notes?: string | null };
    const readRows = (columns: string) => readApplicationPages<CountRow>(() => supabase.from("applications").select(columns) as unknown as OrderableQuery);
    // The tab counts read the stored status alone (Chunk JH-2), so events are no longer read here.
    // date_applied, source and notes feed the day's targets (confirmed, unconfirmed, cold emails, follow-ups sent).
    const firstRead = await readRows("id, status, last_contact_from, followup_date, pending_outcome, date_applied, source, notes");
    const missing = !!firstRead.error && (firstRead.error.code === "42703" || firstRead.error.code === "PGRST204");
    const rowsRead = missing ? await readRows("id, status, followup_date, date_applied, source") : firstRead;
    if (rowsRead.error) {
      console.error("applications counts read error:", rowsRead.error.message);
      return NextResponse.json({ error: "Could not count your applications" }, { status: 500 });
    }
    // LinkedIn invites and DMs live in the outreach log. A missing table is unknown, not zero.
    const outreachRead = await supabase.from("outreach_log").select("kind").eq("user_id", userId).eq("logged_on", today);
    const outreachMissing = !!outreachRead.error && (outreachRead.error.code === "PGRST205" || outreachRead.error.code === "42P01" || outreachRead.error.code === "42703");
    let outreach: OutreachToday | null = null;
    if (!outreachRead.error) {
      const kinds = (outreachRead.data ?? []) as { kind: string }[];
      outreach = {
        invites: kinds.filter((r) => r.kind === "linkedin_invite").length,
        dms: kinds.filter((r) => r.kind === "linkedin_dm").length,
      };
    } else if (!outreachMissing) {
      console.error("applications counts outreach read error:", outreachRead.error.message);
    }
    return NextResponse.json({ today, ...trackerCounts(rowsRead.rows, today, outreach) });
  } catch (err) {
    console.error("applications counts error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not count your applications" }, { status: 500 });
  }
}
