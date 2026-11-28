// POST /api/cold-leads: store a pre-verified cold lead and say whether it may
// be emailed. A catch-all address, a failed check, or a company contacted in
// the last 90 days is a hard block (409 when send is true; the lead is still
// stored so the next check remembers it). No model call.
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { coldLeadDecision, readColdLead, type ColdContact } from "@/lib/coldLeads";
import { readApplicationPages, type OrderableQuery } from "@/lib/applicationRows";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";
import { requireAgentLoggedBy } from "@/lib/applicationFields";
import { cameFromPage } from "@/lib/pageOnly";

export const runtime = "nodejs";

const MIGRATION_HINT =
  "Cold leads need the database migration supabase/migrations/20261128120000_unconfirmed_and_outreach.sql. Run it in the Supabase SQL editor, then try again.";

function missing(error: { code?: string } | null): boolean {
  return error?.code === "PGRST205" || error?.code === "42P01" || error?.code === "42703";
}

export async function POST(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;
    const burst = await checkBurstLimit(userId, "cold-leads", { limit: 60, windowSeconds: 3600 });
    if (!burst.ok) {
      return NextResponse.json({ error: `Too many cold-lead writes. Please wait ${burst.retryAfterSeconds}s.` }, { status: 429, headers: { "Retry-After": String(burst.retryAfterSeconds) } });
    }
    const body = await readJsonBody(req);
    if (!body) return invalidBody();
    const read = readColdLead(body);
    if ("error" in read) return NextResponse.json({ error: read.error }, { status: 400 });
    if (!cameFromPage(req.headers)) {
      const logged = requireAgentLoggedBy(body.logged_by);
      if ("error" in logged) return NextResponse.json({ error: logged.error, field: "logged_by" }, { status: 400 });
    }
    const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
    const { lead } = read;

    const [tracker, stored] = await Promise.all([
      readApplicationPages<{ company_name: string | null; date_applied: string | null; created_at: string | null }>(
        () => supabase.from("applications").select("company_name, date_applied, created_at").eq("user_id", userId) as unknown as OrderableQuery
      ),
      supabase.from("cold_leads").select("company, last_contact_on").eq("user_id", userId).limit(2000),
    ]);
    if (stored.error && missing(stored.error)) return NextResponse.json({ error: MIGRATION_HINT, errorType: "needs_migration" }, { status: 503 });
    if (stored.error) {
      console.error("cold leads read error:", stored.error.message);
      return NextResponse.json({ error: "Could not check that lead" }, { status: 500 });
    }
    const contacts: ColdContact[] = [];
    if (!tracker.error) {
      for (const row of tracker.rows) {
        contacts.push({ company: row.company_name ?? "", on: row.date_applied ?? row.created_at });
      }
    }
    for (const row of (stored.data ?? []) as { company: string; last_contact_on: string | null }[]) {
      contacts.push({ company: row.company, on: row.last_contact_on });
    }
    if (lead.lastContactOn) contacts.push({ company: lead.company, on: lead.lastContactOn });
    const decision = coldLeadDecision(lead, contacts, today);

    const sending = body.send === true;
    const record = {
      user_id: userId,
      name: lead.name,
      role: lead.role,
      company: lead.company,
      email: lead.email,
      source_url: lead.sourceUrl,
      verify_result: lead.verify,
      last_contact_on: sending && decision.mayEmail ? today : lead.lastContactOn,
      updated_at: new Date().toISOString(),
    };
    const found = await supabase.from("cold_leads").select("id").eq("user_id", userId).eq("email", lead.email).maybeSingle();
    if (found.error && missing(found.error)) return NextResponse.json({ error: MIGRATION_HINT, errorType: "needs_migration" }, { status: 503 });
    if (found.error) {
      console.error("cold leads lookup error:", found.error.message);
      return NextResponse.json({ error: "Could not save that lead" }, { status: 500 });
    }
    const write = found.data
      ? await supabase.from("cold_leads").update(record).eq("id", found.data.id).eq("user_id", userId).select("id").single()
      : await supabase.from("cold_leads").insert(record).select("id").single();
    const data = write.data;
    const error = write.error;
    if (error && missing(error)) return NextResponse.json({ error: MIGRATION_HINT, errorType: "needs_migration" }, { status: 503 });
    if (error) {
      console.error("cold leads write error:", error.message);
      return NextResponse.json({ error: "Could not save that lead" }, { status: 500 });
    }
    if (sending && !decision.mayEmail) {
      return NextResponse.json(
        { error: "cold_lead_blocked", errorType: "cold_lead_blocked", message: decision.reasons.join(" "), reasons: decision.reasons, id: data?.id, mayEmail: false },
        { status: 409 }
      );
    }
    return NextResponse.json({ ok: true, id: data?.id, mayEmail: decision.mayEmail, reasons: decision.reasons });
  } catch (err) {
    console.error("cold leads error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not save that lead" }, { status: 500 });
  }
}
