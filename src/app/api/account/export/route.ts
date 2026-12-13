import { NextResponse } from "next/server";
import { signedIn, unauthorized } from "@/lib/routeAuth";
import { isAdminEmail } from "@/lib/admin";
import { snapshotWithoutCaller, stripAgentMarks } from "@/lib/notePrivacy";
import { normalizeSentCv, publicSentCv } from "@/lib/sentCv";
import { readApplicationPages, type OrderableQuery } from "@/lib/applicationRows";
import { accountExportChunks } from "@/lib/account";

// GET /api/account/export — everything the signed-in user's account holds, as
// one JSON file (portability). Read as the user, so RLS scopes every table.
// Secrets never leave: the encrypted provider keys are listed by provider and
// hint only, and an uploaded CV's storage path is dropped (the file itself is
// downloadable from the tracker). A table that is not migrated in yet is
// reported as null with the reason instead of failing the whole export.

type Section = { rows: unknown[] | null; note?: string };

export async function GET() {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId, email } = caller;

    function section(table: string, data: unknown, error: { code?: string; message: string } | null): Section {
      if (error) {
        if (error.code === "PGRST205" || error.code === "42P01") return { rows: null, note: "table not present on this database" };
        if (error.code === "42703") return { rows: null, note: `a column is missing: ${error.message}` };
        console.error(`account export ${table}:`, error.message);
        return { rows: null, note: "could not be read" };
      }
      return { rows: (data ?? []) as unknown[] };
    }
    async function read(table: string, columns: string, order?: string): Promise<Section> {
      let q = supabase.from(table).select(columns).eq(table === "profiles" ? "id" : "user_id", userId);
      if (order) q = q.order(order, { ascending: true });
      const { data, error } = await q.limit(5000);
      return section(table, data, error);
    }
    // Finished events stay, and every notes change is kept, so these tables can pass
    // PostgREST's 1000 rows per request: read in pages.
    async function readPaged(table: string, order: string): Promise<Section> {
      const rows: unknown[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from(table).select("*").eq("user_id", userId).order(order, { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
        if (error) return section(table, null, error);
        rows.push(...(data ?? []));
        if ((data ?? []).length < 1000) return section(table, rows, null);
      }
    }
    // The tracker can pass PostgREST's 1000 rows per request; the other tables
    // are one row or a handful.
    async function readApplications(): Promise<Section> {
      const { rows, error } = await readApplicationPages(
        () => supabase.from("applications").select("*").eq("user_id", userId) as unknown as OrderableQuery
      );
      return section("applications", rows, error);
    }

    const [profile, masterCv, cvProfile, settings, applications, interviews, research, keys, events, availability, notesHistory, companyRules, idempotency, coldLeads, outreachLog, applyJobs, applyEvents] = await Promise.all([
      read("profiles", "tailor_count, tailor_count_reset_at, claude_tailors_used, is_unlimited, section_order"),
      read("master_cvs", "text, projects_pool, updated_at"),
      read("cv_profiles", "data, updated_at"),
      read("user_settings", "eligibility, claims, variants, preferences, updated_at"),
      readApplications(),
      read("mock_interviews", "id, application_id, type, persona, llm_path, status, plan, transcript, feedback, created_at, finished_at", "created_at"),
      read("company_profiles", "domain, data, fetched_at", "fetched_at"),
      read("user_api_keys", "provider, key_hint, updated_at"),
      readPaged("application_events", "created_at"),
      read("availability_windows", "*", "created_at"),
      // Chunk 21 (migration 20261110120000): every earlier version of the notes, and the
      // companies' reapply rules.
      readPaged("notes_history", "changed_at"),
      read("company_rules", "*", "created_at"),
      // Chunk 22 (migration 20261112120000): the Idempotency-Keys a script sent, with the answers kept.
      read("api_idempotency", "key, method, path, status_code, response, created_at", "created_at"),
      read("cold_leads", "id, name, role, company, email, source_url, verify_result, last_contact_on, created_at, updated_at", "created_at"),
      read("outreach_log", "id, kind, logged_on, note, logged_by, created_at", "created_at"),
      readPaged("apply_jobs", "created_at"),
      readPaged("apply_events", "ts"),
    ]);

    // An unfinished interview's plan holds the questions not yet asked; the
    // room reveals them one at a time, so the export does the same.
    if (interviews.rows) {
      interviews.rows = interviews.rows.map((r) => {
        const row = r as Record<string, unknown>;
        return row.status === "finished" ? row : { ...row, plan: null, planNote: "withheld until the interview is finished" };
      });
    }
    const admin = isAdminEmail(email);
    // The uploaded CV's and cover letter's records without their storage paths.
    // A non-admin export hides "Agent: …" marks in notes and the caller's name.
    if (applications.rows) {
      applications.rows = applications.rows.map((r) => {
        const row = { ...(r as Record<string, unknown>) };
        if ("sent_cv" in row) row.sent_cv = publicSentCv(normalizeSentCv(row.sent_cv));
        if ("sent_cover_letter" in row) row.sent_cover_letter = publicSentCv(normalizeSentCv(row.sent_cover_letter));
        if (!admin) {
          if (typeof row.notes === "string") row.notes = stripAgentMarks(row.notes);
          if ("tailored_cv" in row) row.tailored_cv = snapshotWithoutCaller(row.tailored_cv);
        }
        return row;
      });
    }
    if (!admin && notesHistory.rows) {
      notesHistory.rows = notesHistory.rows.map((r) => {
        const row = { ...(r as Record<string, unknown>) };
        if (typeof row.old_notes === "string") row.old_notes = stripAgentMarks(row.old_notes);
        return row;
      });
    }
    if (!admin && outreachLog.rows) {
      outreachLog.rows = outreachLog.rows.map((r) => {
        const row = { ...(r as Record<string, unknown>) };
        delete row.logged_by;
        return row;
      });
    }

    const payload = {
      exportedAt: new Date().toISOString(),
      account: { id: userId, email },
      profile,
      masterCv,
      cvProfile,
      settings,
      applications,
      mockInterviews: interviews,
      companyResearch: research,
      planEvents: events,
      availability,
      notesHistory,
      companyRules,
      idempotencyKeys: idempotency,
      coldLeads,
      outreachLog,
      applyJobs,
      applyEvents,
      providerKeys: { ...keys, note: keys.note ?? "hints only — the keys themselves are encrypted and never exported" },
    };
    const day = payload.exportedAt.slice(0, 10);
    const chunks = accountExportChunks(payload);
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = chunks.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      },
    });
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="jobhuntz-data-${day}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("account export error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not export your data" }, { status: 500 });
  }
}
