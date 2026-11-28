// POST /api/outreach-log: one LinkedIn invite or DM, dated today (London).
// The applications counts read this table. Without it those two targets are
// unknown, not zero. No model call.
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";
import { agentName, readLoggedBy, requireAgentLoggedBy } from "@/lib/applicationFields";
import { cameFromPage } from "@/lib/pageOnly";

export const runtime = "nodejs";

const KINDS = ["linkedin_invite", "linkedin_dm"] as const;
const MIGRATION_HINT =
  "The outreach log needs the database migration supabase/migrations/20261128120000_unconfirmed_and_outreach.sql. Run it in the Supabase SQL editor, then try again.";

export async function POST(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;
    const burst = await checkBurstLimit(userId, "outreach-log", { limit: 60, windowSeconds: 3600 });
    if (!burst.ok) {
      return NextResponse.json({ error: `Too many outreach logs. Please wait ${burst.retryAfterSeconds}s.` }, { status: 429, headers: { "Retry-After": String(burst.retryAfterSeconds) } });
    }
    const body = await readJsonBody(req);
    if (!body) return invalidBody();
    const kind = body.kind;
    if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) {
      return NextResponse.json({ error: 'kind must be "linkedin_invite" or "linkedin_dm".' }, { status: 400 });
    }
    const fromPage = cameFromPage(req.headers);
    const logged = fromPage ? readLoggedBy(body.logged_by) : requireAgentLoggedBy(body.logged_by);
    if ("error" in logged) return NextResponse.json({ error: logged.error, field: "logged_by" }, { status: 400 });
    const note = typeof body.note === "string" ? body.note.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
    const { error } = await supabase.from("outreach_log").insert({
      user_id: userId,
      kind,
      logged_on: today,
      note: note || null,
      logged_by: agentName(logged.loggedBy) ?? (logged.loggedBy === "you" ? "you" : null),
    });
    if (error && (error.code === "PGRST205" || error.code === "42P01" || error.code === "42703")) {
      return NextResponse.json({ error: MIGRATION_HINT, errorType: "needs_migration" }, { status: 503 });
    }
    if (error) {
      console.error("outreach log error:", error.message);
      return NextResponse.json({ error: "Could not log that" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, kind, logged_on: today });
  } catch (err) {
    console.error("outreach log error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not log that" }, { status: 500 });
  }
}
