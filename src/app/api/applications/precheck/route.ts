// GET /api/applications/precheck?company=&role= (28 Nov 2026): the read-only check
// a sweep calls BEFORE it tailors or applies. It writes nothing and spends no
// credit. The answer is lib/applicationLog precheckApplication — the same 90-day
// same-role duplicate and live company cap as POST /api/applications/log.
//
// Call it once per role, with the company and title you are about to apply for:
//   GET /api/applications/precheck?company=Northwind&role=Junior%20Software%20Engineer
// Optional url= or domain= is the posting you are about to open. It is compared
// with each row's contact_email and applied_from_email. The applications table
// has no posting-URL column. A shared mail host or job-board host is not the company.
// verdict "ok" — no recent row and no near name or domain, go ahead.
// verdict "warn" — not a clear check. Either one live application at this exact
//   company (the log will still save it), or a near company name or website
//   domain inside 90 days. matches are those rows. message names the rule
//   (whole-word prefix or website domain). When a matched row is Rejected, the
//   message says so.
// verdict "duplicate" or "company_cap" — do not tailor and do not apply. matches
//   are the rows that decided it (a rejected or withdrawn same role included).
//   A near name never produces these two verdicts.
//
// Signed in, 60 a minute (bucket "applications-precheck"). No model call.
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized } from "@/lib/routeAuth";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { MAX_COMPANY, MAX_ROLE } from "@/lib/applicationFields";
import { precheckApplication, windowStart, type LoggedRow } from "@/lib/applicationLog";
import { readApplicationPages, type OrderableQuery } from "@/lib/applicationRows";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";

const PRECHECK_LIMIT = { limit: 60, windowSeconds: 60 };
const MAX_LOOKUP = 2048;
// Newest columns first. contact_email and applied_from_email feed the domain
// warning; a database that has not had those migrations yet falls back.
const COLUMN_LADDER = [
  "id, company_name, role, status, date_applied, created_at, source, contact_email, applied_from_email",
  "id, company_name, role, status, date_applied, created_at, source",
  "id, company_name, role, status, date_applied, created_at",
] as const;

type DbRow = {
  id: string;
  company_name: string | null;
  role: string | null;
  status: string | null;
  date_applied: string | null;
  created_at: string | null;
  source?: string | null;
  contact_email?: string | null;
  applied_from_email?: string | null;
};

function isMissingColumn(err: { code?: string } | null): boolean {
  return err?.code === "42703" || err?.code === "PGRST204";
}

/** Optional url= / domain=. A missing or over-long value is ignored so the name check still runs. */
function lookupParam(params: URLSearchParams, key: string): string | null {
  const value = (params.get(key) ?? "").trim();
  if (!value || value.length > MAX_LOOKUP) return null;
  return value;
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
    const url = lookupParam(params, "url");
    const domain = lookupParam(params, "domain");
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
    // plus undated rows (counted from the day they were created).
    const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
    const from = windowStart(today);
    const read = (columns: string) =>
      readApplicationPages<DbRow>(
        () =>
          supabase
            .from("applications")
            .select(columns)
            .eq("user_id", userId)
            .or(`date_applied.gte.${from},date_applied.is.null`) as unknown as OrderableQuery
      );
    let recent = await read(COLUMN_LADDER[0]);
    for (let i = 1; i < COLUMN_LADDER.length && recent.error && isMissingColumn(recent.error); i++) {
      recent = await read(COLUMN_LADDER[i]);
    }
    if (recent.error) {
      console.error("applications precheck read error:", recent.error.code ?? "unknown");
      return NextResponse.json({ error: "Could not read your applications" }, { status: 500 });
    }

    const rows: (LoggedRow & { source?: string | null; contact_email?: string | null; applied_from_email?: string | null })[] = recent.rows.map((row) => ({
      id: row.id,
      company_name: row.company_name ?? "",
      role: row.role ?? "",
      status: row.status ?? "",
      date_applied: row.date_applied,
      created_at: row.created_at,
      source: row.source ?? null,
      contact_email: row.contact_email ?? null,
      applied_from_email: row.applied_from_email ?? null,
    }));
    return NextResponse.json(precheckApplication(rows, { company_name: company, role, url, domain }, today));
  } catch (err) {
    console.error("applications precheck error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not read your applications" }, { status: 500 });
  }
}
