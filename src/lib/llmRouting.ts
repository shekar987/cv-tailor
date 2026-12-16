// The quota + provider routing brain, shared by every route that spends a
// paid model run (/api/tailor, /api/research). Extracted verbatim from the
// tailor route so both endpoints meter the same wallet the same way:
//
//   1. check_and_increment_tailor_count  — the daily quota (fail-closed)
//   2. check_and_increment_claude_lifetime — decides the path:
//        reason = 'unlimited'            → owner account; honour the client's
//                                          provider choice; env keys
//        reason = 'ok'                   → free Claude credit just spent
//        reason = 'claude_limit_reached' → route to the user's own OpenRouter key
//        anything else / DB error        → fail closed (503)
//
// A granted route carries a refund() that gives both incremented counters
// back — call it when the paid run throws after metering. Best effort: a
// missing refund function (migration not applied) is logged, never surfaced.

import { createClient } from "@/lib/supabase/server";
import { callClaude, callLLM, ProviderCreditError, ProviderRateLimitError, type Provider } from "@/lib/claude";
import { decrypt } from "@/lib/keyEncryption";
import { DAILY_TAILOR_LIMIT, CLAUDE_LIFETIME_LIMIT } from "@/lib/limits";
import { isAdminEmail } from "@/lib/admin";
import { routeWhenClaudeExhausted, type OwnKeyLookup } from "@/lib/fallbackRoute";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const WINDOW_MS = 24 * 60 * 60 * 1000;

export const UNAVAILABLE = { error: "Service temporarily unavailable. Please try again in a moment." };

// For unlimited users only — reads provider from the request body, then env, then defaults.
export function resolveProvider(bodyProvider: unknown): Provider {
  if (bodyProvider === "anthropic" || bodyProvider === "openrouter" || bodyProvider === "gemini") {
    return bodyProvider;
  }
  const envProvider = process.env.LLM_PROVIDER;
  if (envProvider === "anthropic" || envProvider === "openrouter" || envProvider === "gemini") {
    return envProvider;
  }
  return "anthropic";
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return "shortly";
  const totalMinutes = Math.ceil(ms / 60_000);
  const hours    = Math.floor(totalMinutes / 60);
  const minutes  = totalMinutes % 60;
  if (hours   === 0) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  if (minutes === 0) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${hours} hour${hours === 1 ? "" : "s"} ${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export type RouteDenied = { ok: false; status: number; body: Record<string, unknown> };

// The signed-in session's address, when the server client can read it.
// A failure is not an admin: a user key must not be used on a guess.
export async function sessionIsAdmin(supabase: Supabase): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data?.claims) return false;
    const email = typeof data.claims.email === "string" ? data.claims.email : null;
    return isAdminEmail(email);
  } catch {
    return false;
  }
}

// The user's own OpenRouter key, decrypted for this request only — never
// logged, never returned to the client. Used by Path C below and by the
// routes' fallback when the shared account cannot serve a run
// (lib/fallbackRoute). geminiOnly: the user saved a Gemini key but no
// OpenRouter key (a different message from "no key at all").
export async function loadOwnOpenRouterKey(
  supabase: Supabase,
  userId: string
): Promise<{ key: string | null; geminiOnly: boolean; error: "lookup" | "decrypt" | null }> {
  // key_enc is column-revoked from `authenticated`; this SECURITY DEFINER
  // RPC is the only read path. Check BOTH data and error: a failed lookup
  // previously read as "no key saved", which told a user who had saved a
  // key that they had none.
  const [orLookup, geminiLookup] = await Promise.all([
    supabase.rpc("get_encrypted_key", { p_user_id: userId, p_provider: "openrouter" }),
    supabase.rpc("get_encrypted_key", { p_user_id: userId, p_provider: "gemini" }),
  ]);
  if (orLookup.error || geminiLookup.error) {
    console.error("Key lookup RPC failed:", orLookup.error?.message ?? geminiLookup.error?.message ?? "unknown");
    return { key: null, geminiOnly: false, error: "lookup" };
  }
  try {
    const key = orLookup.data ? decrypt(orLookup.data) : null;
    return { key, geminiOnly: !key && !!geminiLookup.data, error: null };
  } catch (e) {
    console.error("OpenRouter key decryption failed (KEY_ENCRYPTION_SECRET rotation?):", e instanceof Error ? e.message : String(e));
    return { key: null, geminiOnly: !!geminiLookup.data, error: "decrypt" };
  }
}

// One small, unmetered model call on the pre-check's routing (/api/analyze):
// an unlimited account's provider choice, checked against the profile row
// and never trusted from the body; otherwise the shared Claude account, and
// the user's own OpenRouter key once when that account is out of credit or
// rate-limited (lib/fallbackRoute). For calls that are not a tailor — the
// claims repair behind "Fix it" — so no quota slot is spent.
export async function callForUser(
  supabase: Supabase,
  userId: string,
  bodyProvider: unknown,
  options: { system: string; userInput: string; expectJson?: boolean; maxTokens?: number }
): Promise<{ result: unknown; provider: Provider; fallback: boolean }> {
  const chosen = bodyProvider === "openrouter" || bodyProvider === "gemini" ? bodyProvider : null;
  if (chosen) {
    const { data: prof } = await supabase.from("profiles").select("is_unlimited").eq("id", userId).maybeSingle();
    if (prof?.is_unlimited === true) {
      let apiKeyOverride: string | undefined;
      if (chosen === "openrouter" && !process.env.OPENROUTER_API_KEY) {
        if (!(await sessionIsAdmin(supabase))) throw new Error("OpenRouter is not available on this account");
        const own = await loadOwnOpenRouterKey(supabase, userId);
        if (!own.key) throw new Error("OpenRouter is selected but no OpenRouter key is available");
        apiKeyOverride = own.key;
      }
      return { result: await callLLM({ provider: chosen, apiKeyOverride, ...options }), provider: chosen, fallback: false };
    }
  }
  try {
    return { result: await callClaude(options), provider: "anthropic", fallback: false };
  } catch (e) {
    if (!(e instanceof ProviderCreditError) && !(e instanceof ProviderRateLimitError)) throw e;
    if (!(await sessionIsAdmin(supabase))) throw e;
    const own = await loadOwnOpenRouterKey(supabase, userId);
    if (!own.key) throw e;
    console.warn(`callForUser fallback: anthropic → openrouter (own_key) after ${e instanceof ProviderCreditError ? "provider_credit" : "provider_limit"}`);
    return { result: await callLLM({ provider: "openrouter", apiKeyOverride: own.key, ...options }), provider: "openrouter", fallback: true };
  }
}

// The wallet a multi-call feature (the mock interview) was charged to at its
// start; every later call goes to the same one. callForUser is not enough:
// it sends every ordinary user to the shared Claude account, which would put
// an own-key user's whole interview on the owner's bill.
export type LlmPath = "claude" | "own_key" | "unlimited";

export function llmPathOf(route: RouteGranted): LlmPath {
  return route.reason === "own_key" ? "own_key" : route.reason === "unlimited" ? "unlimited" : "claude";
}

export async function callOnPath(
  supabase: Supabase,
  userId: string,
  path: LlmPath,
  bodyProvider: unknown,
  options: { system: string; userInput: string; expectJson?: boolean; maxTokens?: number }
): Promise<unknown> {
  if (path === "own_key") {
    if (await sessionIsAdmin(supabase)) {
      const own = await loadOwnOpenRouterKey(supabase, userId);
      if (!own.key) throw new Error("The OpenRouter key this interview started on is no longer available");
      return callLLM({ provider: "openrouter", apiKeyOverride: own.key, ...options });
    }
  }
  if (path === "unlimited") {
    // Re-checked on every call: the path is stored in a row the user can write.
    const { data: prof } = await supabase.from("profiles").select("is_unlimited").eq("id", userId).maybeSingle();
    if (prof?.is_unlimited === true && (bodyProvider === "openrouter" || bodyProvider === "gemini")) {
      let apiKeyOverride: string | undefined;
      if (bodyProvider === "openrouter" && !process.env.OPENROUTER_API_KEY) {
        if (!(await sessionIsAdmin(supabase))) throw new Error("OpenRouter is not available on this account");
        const own = await loadOwnOpenRouterKey(supabase, userId);
        if (!own.key) throw new Error("OpenRouter is selected but no OpenRouter key is available");
        apiKeyOverride = own.key;
      }
      return callLLM({ provider: bodyProvider, apiKeyOverride, ...options });
    }
  }
  try {
    return await callClaude(options);
  } catch (e) {
    // The shared account ran out mid-interview: the admin's own key, once.
    // A non-admin stays on the error. Their key is not a fallback.
    if (!(e instanceof ProviderCreditError) && !(e instanceof ProviderRateLimitError)) throw e;
    if (!(await sessionIsAdmin(supabase))) throw e;
    const own = await loadOwnOpenRouterKey(supabase, userId);
    if (!own.key) throw e;
    return callLLM({ provider: "openrouter", apiKeyOverride: own.key, ...options });
  }
}

export type RouteGranted = {
  ok: true;
  provider: Provider;
  apiKeyOverride: string | undefined;
  // "unlimited" — owner account (client-chosen provider honoured);
  // "ok" — a free Claude credit was just spent; "own_key" — user's OpenRouter key.
  reason: "unlimited" | "ok" | "own_key";
  refund: () => Promise<void>;
};

export async function resolveLlmRoute(
  supabase: Supabase,
  userId: string,
  opts: {
    bodyProvider?: unknown;
    // Shown when the user's only saved key is Gemini, which Path C never
    // routes to. The default explains the tailoring pipeline's constraint;
    // routes with a different run shape pass their own honest wording.
    geminiOnlyMessage?: string;
  } = {}
): Promise<RouteGranted | RouteDenied> {
  // ── Daily quota (all users, all providers) ────────────────────────────────
  // The quota is the wallet's last line of defence, so it fails CLOSED: if
  // the counter can't be read, no paid run happens.
  const { data: rpcResult, error: rpcError } = await supabase.rpc(
    "check_and_increment_tailor_count",
    {
      uid:            userId,
      daily_limit:    DAILY_TAILOR_LIMIT,
      window_seconds: Math.floor(WINDOW_MS / 1000),
    }
  );
  if (rpcError || !rpcResult) {
    console.error("Rate limit RPC error:", rpcError?.message ?? "no result");
    return { ok: false, status: 503, body: UNAVAILABLE };
  }
  if (!rpcResult.allowed) {
    if (rpcResult.reason === "limit_reached") {
      const resetAt   = rpcResult.reset_at as string;
      const remaining = formatDuration(new Date(resetAt).getTime() - Date.now());
      return {
        ok: false,
        status: 429,
        body: {
          error: `You have reached today's limit (${DAILY_TAILOR_LIMIT} tailored CVs in 24 hours). You can tailor again in ${remaining}.`,
          errorType: "user_limit",
          resetAt,
        },
      };
    }
    // profile_not_found / forbidden: the account row the quota lives on is
    // missing or invisible. Running unmetered would be the wrong default.
    console.error("Rate limit RPC refused:", rpcResult.reason ?? "unknown reason");
    return {
      ok: false,
      status: 503,
      body: { error: "Your account isn't fully set up yet. Sign out and back in, and if this persists, contact support." },
    };
  }

  // ── Lifetime Claude counter → routing decision ────────────────────────────
  const { data: lifetimeResult, error: lifetimeError } = await supabase.rpc(
    "check_and_increment_claude_lifetime",
    { uid: userId, lifetime_limit: CLAUDE_LIFETIME_LIMIT }
  );

  if (lifetimeError || !lifetimeResult) {
    console.error("Claude lifetime RPC error:", lifetimeError?.message ?? "no result");
    return { ok: false, status: 503, body: UNAVAILABLE };
  }

  const lifetimeReason = lifetimeResult.reason as string | undefined;

  // Both counters have been incremented at this point. If the paid run then
  // fails — provider 429, upstream outage, transport error — give the slot
  // back; the user got nothing for it.
  async function refund() {
    const calls = [supabase.rpc("refund_tailor_count", { uid: userId })];
    if (lifetimeReason === "ok") calls.push(supabase.rpc("refund_claude_lifetime", { uid: userId }));
    const settled = await Promise.allSettled(calls);
    for (const s of settled) {
      if (s.status === "rejected") console.error("Quota refund failed:", s.reason instanceof Error ? s.reason.message : String(s.reason));
      else if (s.value.error) console.error("Quota refund RPC error:", s.value.error.message);
    }
  }

  // Path A: unlimited account — the only path that honours a client-chosen provider.
  if (lifetimeReason === "unlimited") {
    return { ok: true, provider: resolveProvider(opts.bodyProvider), apiKeyOverride: undefined, reason: "unlimited", refund };
  }

  // Path B: user has free Claude credits (counter just incremented).
  if (lifetimeReason === "ok") {
    return { ok: true, provider: "anthropic", apiKeyOverride: undefined, reason: "ok", refund };
  }

  // Path C: Claude credits exhausted. Admin only may use a saved OpenRouter
  // key. A non-admin is not looked up and is not charged the daily slot:
  // Smart Match does not spend it. Gemini stays out of this rotation (its
  // free tier cannot finish one tailor).
  if (lifetimeReason === "claude_limit_reached") {
    const admin = await sessionIsAdmin(supabase);
    const own: OwnKeyLookup = admin
      ? await loadOwnOpenRouterKey(supabase, userId)
      : { key: null, error: null, geminiOnly: false };
    const decision = routeWhenClaudeExhausted(admin, own, opts.geminiOnlyMessage);
    if (decision.kind === "own_key" && own.key) {
      return { ok: true, provider: "openrouter", apiKeyOverride: own.key, reason: "own_key", refund };
    }
    if (!admin) await refund();
    if (decision.kind === "deny") return { ok: false, status: decision.status, body: decision.body };
  }

  // 'profile_not_found', 'forbidden' (auth.uid() was null inside the RPC) or
  // anything unexpected: fail closed rather than run on the owner's key.
  console.error("Unexpected routing state; lifetime reason:", lifetimeReason ?? "undefined");
  return { ok: false, status: 503, body: UNAVAILABLE };
}
