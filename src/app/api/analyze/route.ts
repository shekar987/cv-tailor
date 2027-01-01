import { advertEmployer } from "@/lib/advertEmployer";
import { firstCv } from "@/lib/firstCv";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { advertSponsorNote } from "@/lib/sponsorRegister";
import { signedIn, unauthorized, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { callClaude, callLLM, ProviderCreditError, ProviderRateLimitError } from "@/lib/claude";
import { loadOwnOpenRouterKey } from "@/lib/llmRouting";
import { chooseFallback, openRouterLimitMessage, fallbackExhaustedMessage } from "@/lib/fallbackRoute";
import { isAdminEmail } from "@/lib/admin";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { buildEvidenceMap } from "@/lib/evidenceMap";
import { applyModelRenames, classifyByRules, gapRenameInput, type GapCheck } from "@/lib/gapCheck";
import { supported, jobTerms } from "@/lib/tailorSupport";
import { normalizeClaims } from "@/lib/claims";
import { GAP_RENAME_PROMPT, JD_ANALYZER_PROMPT } from "@/prompts/steps";
import { withoutCompanyOnlyTerms } from "@/lib/atsMatch";
import { matchCoverage, shownEvidence } from "@/lib/coverage";
import {
  detectGates,
  mergeModelGates,
  compareGates,
  readVerdict,
  jdQuality,
  normalizeEligibility,
  isEligibilitySet,
} from "@/lib/knockouts";
import { MAX_CV_CHARS, MAX_JD_CHARS, MAX_ELIGIBILITY_JSON, MAX_POOL_CHARS, MAX_CLAIMS_JSON, CV_TOO_LONG, JD_TOO_LONG, POOL_TOO_LONG } from "@/lib/limits";
import { classifySeniority, seniorityFit } from "@/lib/seniority";
import { relatedEmployer, companyWindow, type LoggedRow } from "@/lib/applicationLog";
import { readApplicationPages, type OrderableQuery } from "@/lib/applicationRows";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";

// Rows the user already saved with this exact job description. Goes through
// an RPC because a 15k-char JD can't ride in a PostgREST filter URL; the
// function is SECURITY INVOKER so RLS applies. A missing function (migration
// not applied) or any error simply means "no duplicate check".
type DuplicateRow = { id: string; company_name: string; role: string; date_applied: string };
let warnedDuplicateLookup = false;
async function findDuplicates(
  supabase: Awaited<ReturnType<typeof createClient>>,
  jd: string
): Promise<DuplicateRow[] | null> {
  try {
    const { data, error } = await supabase.rpc("find_applications_by_jd", { p_jd: jd });
    if (error) {
      if (!warnedDuplicateLookup) {
        warnedDuplicateLookup = true;
        console.warn("analyze: duplicate-JD lookup unavailable:", error.message);
      }
      return null;
    }
    if (!Array.isArray(data) || data.length === 0) return null;
    return data
      .filter((r): r is DuplicateRow => !!r && typeof r === "object" && typeof (r as DuplicateRow).id === "string")
      .slice(0, 3)
      .map((r) => ({
        id: r.id,
        company_name: String(r.company_name ?? ""),
        role: String(r.role ?? ""),
        date_applied: String(r.date_applied ?? ""),
      }));
  } catch {
    return null;
  }
}

export const maxDuration = 300;

// The gap read is one small call; past this it gives up and the rules' read stands.
const GAP_CHECK_TIMEOUT_MS = 20_000;

export async function POST(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId, email } = caller;
    const admin = isAdminEmail(email);

    // Burst limit: this endpoint calls Claude on the owner's key with no DB
    // quota, so an unmetered loop here would drain the wallet. Gate it.
    // Deliberately NOT the tailor-count/lifetime RPCs — this call (JD
    // analysis alone, a fraction of a full tailor run) must not consume one of
    // the paid-tailor quota slots. Those RPCs only fire inside /api/tailor when
    // the full pipeline actually runs.
    const burst = await checkBurstLimit(userId, "analyze");
    if (!burst.ok) {
      return NextResponse.json(
        { error: `Too many requests. Please wait ${burst.retryAfterSeconds}s and try again.` },
        { status: 429, headers: { "Retry-After": String(burst.retryAfterSeconds) } }
      );
    }

    const body = await readJsonBody(req);
    if (!body) return invalidBody();

    const jobDescription = typeof body.jobDescription === "string" ? body.jobDescription.trim() : "";
    if (!jobDescription) {
      return NextResponse.json({ error: "No job description provided" }, { status: 400 });
    }
    if (jobDescription.length > MAX_JD_CHARS) {
      return NextResponse.json({ error: JD_TOO_LONG }, { status: 400 });
    }
    // cvText is optional: when present, this doubles as the pre-tailoring
    // gate (Step 1, the local keyword and eligibility checks, and since 5 Nov
    // one small gap-read call — lib/gapCheck). When absent, behaviour is the
    // original standalone analysis plus the free gate/quality/duplicate reads.
    const cvText = typeof body.cvText === "string" ? body.cvText : "";
    if (cvText.length > MAX_CV_CHARS) {
      return NextResponse.json({ error: CV_TOO_LONG }, { status: 400 });
    }
    // The user's eligibility answers, sent along by the client (never read
    // from a table here). Absent or empty → every gate is "unknown".
    if (body.eligibility !== undefined && JSON.stringify(body.eligibility).length > MAX_ELIGIBILITY_JSON) {
      return NextResponse.json({ error: "Eligibility profile is too large." }, { status: 400 });
    }
    const eligibility = normalizeEligibility(body.eligibility);
    // The project pool and the claims registry, sent along like the
    // eligibility answers, for the requirement → evidence map (free).
    const projectsPool = typeof body.projectsPool === "string" ? body.projectsPool : "";
    if (projectsPool.length > MAX_POOL_CHARS) {
      return NextResponse.json({ error: POOL_TOO_LONG }, { status: 400 });
    }
    if (body.claims !== undefined && JSON.stringify(body.claims).length > MAX_CLAIMS_JSON) {
      return NextResponse.json({ error: "Claims registry is too large." }, { status: 400 });
    }
    const claims = normalizeClaims(body.claims);

    // Free, and independent of the model call — run it alongside.
    const duplicatesPromise = findDuplicates(supabase, jobDescription);
    // Rows for the 90-day company window. A failed read leaves the pre-check
    // without it; the page can still compute the same function from its own list.
    const windowPromise = readApplicationPages<LoggedRow>(
      () => supabase.from("applications").select("id, company_name, role, status, date_applied, created_at").eq("user_id", userId) as unknown as OrderableQuery
    );

    // The shared account out of credit: the same analysis on the user's own
    // OpenRouter key, once (lib/fallbackRoute); without a key, the 503 below.
    let result: unknown;
    let fallback: { from: "anthropic"; to: "openrouter"; source: "own_key"; reason: "provider_credit" } | null = null;
    // The user's own key when the analysis fell back to it: the gap read takes the same path.
    let fallbackKey: string | null = null;
    // An unlimited account's provider choice applies to the pre-check too
    // (the owner's dropdown on /app). Checked against the profile row, never
    // trusted from the body. OpenRouter with no deployment key runs on the
    // user's own saved key, as the tailor route does.
    const chosen = body.provider === "openrouter" || body.provider === "gemini" ? body.provider : null;
    let pinned: { provider: "openrouter" | "gemini"; apiKeyOverride: string | undefined } | null = null;
    if (chosen) {
      const { data: prof } = await supabase.from("profiles").select("is_unlimited").eq("id", userId).maybeSingle();
      if (prof?.is_unlimited === true) {
        let apiKeyOverride: string | undefined;
        if (chosen === "openrouter" && !process.env.OPENROUTER_API_KEY) {
          if (!admin) return NextResponse.json({ error: "That provider is not available on this account.", errorType: "smart_match" }, { status: 402 });
          const own = await loadOwnOpenRouterKey(supabase, userId);
          if (!own.key) return NextResponse.json({ error: "OpenRouter is selected but no OpenRouter key is available — add one in Settings.", errorType: "needs_openrouter_key" }, { status: 402 });
          apiKeyOverride = own.key;
        }
        pinned = { provider: chosen, apiKeyOverride };
      }
    }
    try {
      if (pinned) {
        try {
          result = await callLLM({ provider: pinned.provider, apiKeyOverride: pinned.apiKeyOverride, system: JD_ANALYZER_PROMPT, userInput: jobDescription, expectJson: true });
        } catch (pErr) {
          if (pErr instanceof ProviderRateLimitError && pinned.provider === "openrouter") {
            return NextResponse.json({ limitReached: true, error: openRouterLimitMessage(pErr), errorType: "user_key_limit" }, { status: 429 });
          }
          throw pErr;
        }
      } else {
        result = await callClaude({
          system: JD_ANALYZER_PROMPT,
          userInput: jobDescription,
          expectJson: true,
        });
      }
    } catch (e) {
      if (!(e instanceof ProviderCreditError)) throw e;
      const own = admin ? await loadOwnOpenRouterKey(supabase, userId) : { key: null };
      const fb = chooseFallback({
        failedProvider: "anthropic",
        routeReason: "ok",
        ownKey: own.key,
        envOpenRouterKey: !!process.env.OPENROUTER_API_KEY,
        isAdmin: admin,
      });
      if (!fb || fb.source !== "own_key" || !fb.apiKeyOverride) throw e;
      console.warn(`Analyze fallback: anthropic → openrouter (${fb.source}) after provider_credit`);
      try {
        result = await callLLM({ provider: "openrouter", apiKeyOverride: fb.apiKeyOverride, system: JD_ANALYZER_PROMPT, userInput: jobDescription, expectJson: true });
      } catch (fbErr) {
        if (fbErr instanceof ProviderRateLimitError) {
          return NextResponse.json({ limitReached: true, error: fallbackExhaustedMessage("provider_credit", fbErr), errorType: "user_key_limit" }, { status: 429 });
        }
        throw fbErr;
      }
      fallback = { from: "anthropic", to: "openrouter", source: fb.source, reason: "provider_credit" };
      fallbackKey = fb.apiKeyOverride;
    }

    result = withoutCompanyOnlyTerms(result, jobDescription);
    const analysis = (result && typeof result === "object" ? result : {}) as {
      top_15_ats_keywords?: unknown;
      required_skills?: unknown;
      hard_gates?: unknown;
      role_title?: unknown;
      company_name?: unknown;
    };

    // Knockout gates: deterministic detection is the source of truth; the
    // model's hard_gates only add coverage and only when quoted verbatim.
    const gates = mergeModelGates(detectGates(jobDescription), analysis.hard_gates, jobDescription);
    const verdicts = compareGates(gates, eligibility, undefined, cvText);
    const duplicateOf = await duplicatesPromise;
    const windowRead = await windowPromise;
    const companyName = advertEmployer(body.companyName, analysis.company_name, jobDescription, analysis.role_title, body.companyFromAddress === true);
    analysis.company_name = companyName;
    const roleTitle = typeof analysis.role_title === "string" ? analysis.role_title.trim() : "";
    const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
    const recentCompanies = !windowRead.error && companyName
      ? companyWindow(windowRead.rows, { company_name: companyName, role: roleTitle || "Role", date_applied: today }, today)
      : null;
    const owner = windowRead.error ? null : relatedEmployer(windowRead.rows, companyName, jobDescription, today);
    const quality = jdQuality(jobDescription);
    // Seniority read (lib/seniority): which level the posting is written
    // for, against the candidate's stated years — before a credit is spent.
    const seniority = seniorityFit(
      classifySeniority(jobDescription, typeof analysis.role_title === "string" ? analysis.role_title : null),
      eligibility.yearsExperience,
      { earlyCareerOnly: eligibility.earlyCareerOnly }
    );

    if (cvText.trim()) {
      const checked = cvText+"\n"+supported(cvText,claims,jobTerms(analysis)).join("\n");
      const atsPreCheck = matchCoverage(checked, analysis.top_15_ats_keywords);
      const requiredPreCheck = matchCoverage(checked, analysis.required_skills);
      const read = readVerdict(verdicts, requiredPreCheck.total > 0 ? requiredPreCheck : null, atsPreCheck.total > 0 ? atsPreCheck : null);
      // For every requirement: where the master CV shows it — paid work, a
      // project only, a list only, or nowhere (lib/evidenceMap).
      const evidence = shownEvidence(buildEvidenceMap(result, cvText, projectsPool, claims), cvText, projectsPool, claims);
      // Each gap sorted before a credit is spent (lib/gapCheck): shown under
      // another word in the CV (a rename), or no evidence (a core gap). The free
      // rules first, then one small call on the same path as the analysis for
      // the rest; a failure leaves the rules' read, never a guess.
      const byRules = classifyByRules(evidence, cvText, projectsPool);
      let gapCheck: GapCheck = { items: byRules.items, model: "none" };
      if (byRules.askModel.length > 0) {
        const input = gapRenameInput(byRules.askModel, cvText, projectsPool);
        const call = { system: GAP_RENAME_PROMPT, userInput: input, expectJson: true as const, maxTokens: 1200, timeoutMs: GAP_CHECK_TIMEOUT_MS };
        try {
          const pending = pinned
            ? callLLM({ ...call, provider: pinned.provider, apiKeyOverride: pinned.apiKeyOverride })
            : fallbackKey
              ? callLLM({ ...call, provider: "openrouter", apiKeyOverride: fallbackKey })
              : callClaude(call);
          // The Claude path takes no deadline of its own: the pre-check never waits past this one.
          const raw = await Promise.race([
            pending,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("gap read timed out")), GAP_CHECK_TIMEOUT_MS)),
          ]);
          gapCheck = { items: applyModelRenames(byRules.items, raw, byRules.askModel, cvText, projectsPool), model: "ok" };
        } catch (gapErr) {
          console.warn("analyze: gap read failed:", gapErr instanceof Error ? gapErr.message : "unknown");
          gapCheck = { items: byRules.items, model: "failed" };
        }
      }
      firstCv(caller,"first_verdict_at");
      return NextResponse.json({
        result,
        atsPreCheck,
        requiredPreCheck,
        evidence,
        gapCheck,
        sponsorNote: advertSponsorNote(companyName, eligibility.rightToWork.status),
        knockouts: { profileSet: isEligibilitySet(eligibility), verdicts, read },
        seniority,
        jdQuality: quality,
        duplicateOf,
        companyWindow: recentCompanies,
        relatedEmployer: owner,
        fallback,
      });
    }

    const read = readVerdict(verdicts, null, null);
    firstCv(caller,"first_verdict_at");
    return NextResponse.json({
      result,
      sponsorNote: advertSponsorNote(companyName, eligibility.rightToWork.status),
      knockouts: { profileSet: isEligibilitySet(eligibility), verdicts, read },
      seniority,
      jdQuality: quality,
      duplicateOf,
      companyWindow: recentCompanies,
      relatedEmployer: owner,
      fallback,
    });
  } catch (error) {
    if (error instanceof ProviderCreditError) {
      console.error("Provider credit exhausted:", error.provider);
      return NextResponse.json(
        {
          error:
            "The pre-check is temporarily unavailable — the shared Claude account has run out of credit. " +
            "This isn't your account: add your own free OpenRouter key in Settings.",
          errorType: "provider_credit",
        },
        { status: 503 }
      );
    }
    if (error instanceof ProviderRateLimitError) {
      console.error("Provider rate limit:", error.provider, error.message);
      return NextResponse.json(
        { error: `The pre-check is busy right now (${error.provider === "anthropic" ? "Claude" : error.provider} is rate-limiting requests). Try again shortly.`, errorType: "provider_limit", retryAfter: error.retryAfterSeconds ?? null },
        { status: 429 }
      );
    }
    console.error("Analyze API error:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "The pre-check failed on our side, not yours. Try again; if it keeps failing, tailor without it." }, { status: 500 });
  }
}
