import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized, declaresMoreThan, payloadTooLarge } from "@/lib/routeAuth";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { MAX_APPLICATIONS, readApplicationPages, type OrderableQuery } from "@/lib/applicationRows";
import { coldEmailKey, coldEmailRecord, findRecentColdEmailMatches, MAX_BULK_ROWS, planBulkUpsert, readColdEmails, type ExistingRow } from "@/lib/coldEmails";
import { apiStatus, oldStatusLabel } from "@/lib/tracker";
import { guardNewApplication, readForce, readForceReason, type LoggedRow } from "@/lib/applicationLog";
import { coldLeadDecision, type ColdLeadResult } from "@/lib/coldLeads";

// POST /api/applications/bulk-upsert (6 Nov 2026, Chunk 18): cold emails a
// Gmail Sent sweep found, logged on the tracker. Body: an array of
// { company_name, role, contact_email, date_sent, followup_date, notes }, or
// { rows: [...] }. One row per (company, contact email); a missing one is
// inserted as Applied with source "cold-email"; an existing one is NEVER
// changed — not its status, not its notes (lib/coldEmails planBulkUpsert has
// no update in it). Posting the same payload twice inserts nothing the second
// time. No model call; burst-limited like the job import.
//
// Answers { inserted: [{ index, id }], existing: [{ index, id, status,
// matchedWithoutEmail }], duplicateInPayload: [index], problems: [{ index,
// error }] } — the sweep can see exactly what happened to each row it sent.

export const runtime = "nodejs";

const MIGRATION_HINT =
  "Logging cold emails needs the database migration supabase/migrations/20261106120000_applications_cold_email.sql. Run it in the Supabase SQL editor, then try again.";
const MAX_BODY_BYTES = 512 * 1024;
// date_applied and notes: a row logged by hand stands for an email only when its notes name
// the address or it is dated near the send (lib/coldEmails planBulkUpsert).
const EXISTING_COLUMNS = "id, company_name, contact_email, status, source, role, date_applied, notes";

function isMissingColumn(err: { code?: string } | null): boolean {
  return err?.code === "42703" || err?.code === "PGRST204";
}

// The source or contact-email CHECK refusing a row means the migration is missing;
// a status CHECK is the older spelling (lib/tracker oldStatusLabel).
function isMigrationCheck(err: { code?: string; message?: string } | null): boolean {
  return err?.code === "23514" && /applications_(?:source|contact_email)_check/.test(err.message ?? "");
}

function todayInLondon(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export async function POST(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;

    const limit = await checkBurstLimit(userId, "bulk-upsert", { limit: 20, windowSeconds: 3600 });
    if (!limit.ok) {
      const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
      return NextResponse.json({ error: `Too many cold-email syncs this hour. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` }, { status: 429 });
    }
    if (declaresMoreThan(req, MAX_BODY_BYTES)) return payloadTooLarge();

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Send a JSON array of rows, or { rows: [...] }." }, { status: 400 });
    }
    const read = readColdEmails(body, todayInLondon());
    if (read.tooMany) {
      return NextResponse.json({ error: `Send at most ${MAX_BULK_ROWS} rows at a time.` }, { status: 400 });
    }
    if (read.problems.some((p) => p.index < 0)) {
      return NextResponse.json({ error: read.problems[0].error, problems: read.problems }, { status: 400 });
    }

    // Every row the user has, to dedupe against (RLS: only theirs).
    const existingRead = await readApplicationPages<ExistingRow & { date_applied?: string | null }>(
      () => supabase.from("applications").select(EXISTING_COLUMNS) as unknown as OrderableQuery
    );
    if (existingRead.error) {
      if (isMissingColumn(existingRead.error)) {
        return NextResponse.json({ error: MIGRATION_HINT, errorType: "needs_migration" }, { status: 503 });
      }
      console.error("bulk-upsert read error:", existingRead.error.message);
      return NextResponse.json({ error: "Could not read your tracker" }, { status: 500 });
    }
    const forceReason = !Array.isArray(body) && body && typeof body === "object" ? readForceReason((body as { force_reason?: unknown }).force_reason) : { reason: null as string | null };
    if ("error" in forceReason) return NextResponse.json({ error: forceReason.error, field: "force_reason" }, { status: 400 });
    const force = !Array.isArray(body) && body && typeof body === "object" ? readForce((body as { force?: unknown }).force) : false;

    // Verified leads, when the table exists. A missing table does not stop the
    // sync: the company cap below still applies. A catch-all or a company
    // contacted in 90 days is not inserted.
    type LeadRow = { email: string; company: string; verify_result: string; last_contact_on: string | null };
    const leadsRead = await supabase.from("cold_leads").select("email, company, verify_result, last_contact_on").eq("user_id", userId).limit(2000);
    const leadsMissing = !!leadsRead.error && (leadsRead.error.code === "PGRST205" || leadsRead.error.code === "42P01" || leadsRead.error.code === "42703");
    const leads = leadsMissing ? null : ((leadsRead.data ?? []) as LeadRow[]);
    if (leadsRead.error && !leadsMissing) console.error("bulk-upsert leads read error:", leadsRead.error.message);

    const today = todayInLondon();
    const override = { force, reason: forceReason.reason };
    const applyCreateGuards = (existing: (ExistingRow & { date_applied?: string | null })[], planned: ReturnType<typeof planBulkUpsert>) => {
      const pool: LoggedRow[] = existing.map((r) => ({
        id: r.id,
        company_name: r.company_name ?? "",
        role: r.role ?? "",
        status: r.status ?? "applied",
        date_applied: r.date_applied ?? null,
      }));
      const contacts = existing.map((r) => ({ company: r.company_name ?? "", on: r.date_applied ?? null }));
      const refused: { index: number; error: string; errorType?: string; message?: string; matches?: unknown }[] = [];
      const companyWarnings: { index: number; message: string; matches: unknown }[] = [];
      const insert: typeof planned.insert = [];
      for (const item of planned.insert) {
        const lead = leads?.find((l) => l.email.toLowerCase() === item.row.contact_email.toLowerCase());
        if (lead && (lead.verify_result === "CATCHALL" || lead.verify_result === "FAIL" || lead.verify_result === "VERIFIED_MAILBOX")) {
          const decision = coldLeadDecision(
            { company: item.row.company_name, verify: lead.verify_result as ColdLeadResult },
            [...contacts, { company: lead.company, on: lead.last_contact_on }],
            today
          );
          if (!decision.mayEmail) {
            refused.push({ index: item.index, error: "cold_lead_blocked", errorType: "cold_lead_blocked", message: decision.reasons.join(" ") });
            continue;
          }
        }
        const guard = guardNewApplication(pool, { company_name: item.row.company_name, role: item.row.role, date_applied: item.row.date_sent }, today, override);
        if (!guard.ok) {
          refused.push({ index: item.index, error: String(guard.body.error), errorType: String(guard.body.errorType ?? guard.body.error), message: String(guard.body.message ?? ""), matches: guard.body.matches });
          continue;
        }
        if (guard.warning) companyWarnings.push({ index: item.index, message: guard.warning.message, matches: guard.warning.matches });
        insert.push(item);
        pool.push({ id: `new-${item.index}`, company_name: item.row.company_name, role: item.row.role, status: "applied", date_applied: item.row.date_sent });
        contacts.push({ company: item.row.company_name, on: item.row.date_sent });
      }
      return { plan: { ...planned, insert }, refused, companyWarnings };
    };

    // Plan, insert; when the unique index refuses a row a concurrent post just inserted
    // (23505: a sweep retrying a timed-out request), read again and re-plan once.
    let guarded = applyCreateGuards(existingRead.rows, planBulkUpsert(existingRead.rows, read.rows));
    let plan = guarded.plan;
    let inserted: { index: number; id: string }[] = [];
    for (let attempt = 0; ; attempt++) {
      if (existingRead.rows.length + plan.insert.length > MAX_APPLICATIONS) {
        return NextResponse.json(
          { error: `You can track up to ${MAX_APPLICATIONS} applications. These ${plan.insert.length} would pass it: delete some to add more.` },
          { status: 400 }
        );
      }
      if (plan.insert.length === 0) break;
      const records = (status: string) => plan.insert.map(({ row }) => ({ ...coldEmailRecord(row, status), user_id: userId }));
      const back = "id, company_name, contact_email";
      let { data, error } = await supabase.from("applications").insert(records("applied")).select(back);
      if (error && error.code === "23514" && !isMigrationCheck(error)) {
        // A database before the status migration stores the old label.
        ({ data, error } = await supabase.from("applications").insert(records(oldStatusLabel("applied") ?? "Applied")).select(back));
      }
      if (error && error.code === "23505" && attempt === 0) {
        const again = await readApplicationPages<ExistingRow & { date_applied?: string | null }>(() => supabase.from("applications").select(EXISTING_COLUMNS) as unknown as OrderableQuery);
        if (again.error) {
          console.error("bulk-upsert re-read error:", again.error.message);
          return NextResponse.json({ error: "Could not save those cold emails" }, { status: 500 });
        }
        existingRead.rows.splice(0, existingRead.rows.length, ...again.rows);
        guarded = applyCreateGuards(existingRead.rows, planBulkUpsert(existingRead.rows, read.rows));
        plan = guarded.plan;
        continue;
      }
      if (error) {
        if (isMissingColumn(error) || isMigrationCheck(error)) {
          return NextResponse.json({ error: MIGRATION_HINT, errorType: "needs_migration" }, { status: 503 });
        }
        if (error.code === "23505") {
          return NextResponse.json({ error: "Another sync is saving the same cold emails. Try again in a moment." }, { status: 409 });
        }
        console.error("bulk-upsert insert error:", error.message);
        return NextResponse.json({ error: "Could not save those cold emails" }, { status: 500 });
      }
      // Each new id matched back to its row by the dedupe key, never by position.
      const idByKey = new Map(((data ?? []) as { id: string; company_name: string; contact_email: string }[]).map((r) => [coldEmailKey(r.company_name, r.contact_email), r.id]));
      inserted = plan.insert
        .map(({ index, row }) => ({ index, id: idByKey.get(coldEmailKey(row.company_name, row.contact_email)) }))
        .filter((r): r is { index: number; id: string } => typeof r.id === "string");
      break;
    }

    const recentCompanyDuplicates = findRecentColdEmailMatches(existingRead.rows, plan.insert).map((m) => ({
      ...m,
      existingStatus: m.existingStatus === null ? null : apiStatus(m.existingStatus),
    }));

    return NextResponse.json({
      ok: true,
      inserted,
      // The API's spelling, as GET /api/applications answers it (the sweeps read exactly these).
      existing: plan.existing.map((e) => ({ ...e, status: e.status === null ? null : apiStatus(e.status) })),
      duplicateInPayload: plan.duplicateInPayload,
      recentCompanyDuplicates,
      refused: guarded.refused,
      companyWarnings: guarded.companyWarnings,
      problems: read.problems,
    });
  } catch (err) {
    console.error("bulk-upsert error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not save those cold emails" }, { status: 500 });
  }
}
