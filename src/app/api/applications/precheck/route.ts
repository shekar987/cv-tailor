// GET /api/applications/precheck?company=&role= (28 Nov 2026): the read-only check
// a sweep calls BEFORE it tailors or applies. It writes nothing and spends no
// credit. The answer is lib/applicationLog precheckApplication — the same 90-day
// same-role duplicate and live company cap as POST /api/applications/log.
//
// Call it once per role, with the company and title you are about to apply for:
//   GET /api/applications/precheck?company=Northwind&role=Junior%20Software%20Engineer
// verdict "ok" — no recent row, go ahead.
// verdict "warn" — one live application at this company. The log will still save
//   it and return the same warning. Applying is allowed.
// verdict "duplicate" or "company_cap" — do not tailor and do not apply. matches
//   are the rows that decided it (a rejected or withdrawn same role included).
//
// Signed in, 60 a minute (bucket "applications-precheck"). No model call.
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized } from "@/lib/routeAuth";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { MAX_COMPANY, MAX_ROLE } from "@/lib/applicationFields";
import { precheckApplication, windowRowsFilter, windowStart, type LoggedRow } from "@/lib/applicationLog";
import { readApplicationPages, type OrderableQuery } from "@/lib/applicationRows";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";

const PRECHECK_LIMIT = { limit: 60, windowSeconds: 60 };
const WITH_SOURCE = "id, company_name, role, status, date_applied, created_at, source";
const WITHOUT_SOURCE = "id, company_name, role, status, date_applied, created_at";

type DbRow = {
  id: string;
  company_name: string | null;
  role: string | null;
  status: string | null;
  date_applied: string | null;
  created_at: string | null;
  source?: string | null;
};

function isMissingColumn(err: { code?: string } | null): boolean {
  return err?.code === "42703" || err?.code === "PGRST204";
}

export async function GET(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;

    const burst = await checkBurstLimit(userId, "applications-precheck", PRECHECK_LIMIT);
    if (!burst.ok) {
      return NextResponse.json(
        { error: `Too many checks. Please wait ${burst.retryAfterSeconds}s and try again.` },
        { status: 429, headers: { "Retry-After": String(burst.retryAfterSeconds) } }
      );
    }

    const params = new URL(req.url).searchParams;
    const company = (params.get("company") ?? "").trim();
    const role = (params.get("role") ?? "").trim();
    if (!company || !role) {
      return NextResponse.json({ error: "Send company and role." }, { status: 400 });
    }
    if (company.length > MAX_COMPANY) {
      return NextResponse.json({ error: `Company name is too long (max ${MAX_COMPANY} characters).`, field: "company" }, { status: 400 });
    }
    if (role.length > MAX_ROLE) {
      return NextResponse.json({ error: `Role is too long (max ${MAX_ROLE} characters).`, field: "role" }, { status: 400 });
    }

    // The same window the log route reads: dated rows on or after the first day,
    // plus undated rows created on or after it (counted from the day they were created).
    const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
    const from = windowStart(today);
    const read = (columns: string) =>
      readApplicationPages<DbRow>(
        () =>
          supabase
            .from("applications")
            .select(columns)
            .eq("user_id", userId)
            .or(windowRowsFilter(from)) as unknown as OrderableQuery
      );
    let recent = await read(WITH_SOURCE);
    if (recent.error && isMissingColumn(recent.error)) recent = await read(WITHOUT_SOURCE);
    if (recent.error) {
      console.error("applications precheck read error:", recent.error.code ?? "unknown");
      return NextResponse.json({ error: "Could not read your applications" }, { status: 500 });
    }

    const rows: (LoggedRow & { source?: string | null })[] = recent.rows.map((row) => ({
      id: row.id,
      company_name: row.company_name ?? "",
      role: row.role ?? "",
      status: row.status ?? "",
      date_applied: row.date_applied,
      created_at: row.created_at,
      source: row.source ?? null,
    }));
    return NextResponse.json(precheckApplication(rows, { company_name: company, role }, today));
  } catch (err) {
    console.error("applications precheck error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not read your applications" }, { status: 500 });
  }
}
