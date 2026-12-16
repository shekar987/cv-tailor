// When the shared Claude account cannot serve a run (its balance is at zero,
// or Anthropic is rate-limiting it), the run is retried once on the user's
// own OpenRouter key — the key Settings already invites them to save for
// exactly this — instead of ending in a 503 that tells them to go and add
// the key they may already have. The owner's unlimited path may also fall
// back to the deployment's OpenRouter key.
//
// The decision is a pure function so it is unit-tested; the routes supply
// the lookups. Import-free.

export type FallbackReason = "provider_credit" | "provider_limit";
export type FallbackSource = "own_key" | "env_key";
export type Fallback = { provider: "openrouter"; apiKeyOverride: string | undefined; source: FallbackSource };

export type OwnKeyLookup = { key: string | null; error: "lookup" | "decrypt" | null; geminiOnly: boolean };

// Once the free AI CVs are used. A non-admin never reaches "own_key", even
// when a key is stored, and the denial does not name a key.
export function routeWhenClaudeExhausted(
  isAdmin: boolean,
  own: OwnKeyLookup,
  geminiOnlyMessage?: string,
): { kind: "own_key" } | { kind: "deny"; status: number; body: Record<string, unknown> } {
  if (!isAdmin) {
    return {
      kind: "deny",
      status: 402,
      body: {
        error: "Your free AI CVs are used. Every CV from now on is free with Smart Match.",
        errorType: "smart_match",
      },
    };
  }
  if (own.error === "lookup") {
    return {
      kind: "deny",
      status: 503,
      body: { error: "Couldn't check your saved API key just now. Please try again in a moment." },
    };
  }
  if (!own.key) {
    if (own.error === "decrypt") {
      return {
        kind: "deny",
        status: 422,
        body: {
          error: "We could not read your saved API key. Go to Settings and enter it again.",
          errorType: "key_decrypt_failed",
        },
      };
    }
    if (own.geminiOnly) {
      return {
        kind: "deny",
        status: 402,
        body: {
          needsKeys: true,
          error:
            geminiOnlyMessage ??
            "Your Gemini key cannot tailor a CV. Gemini's free plan allows 5 requests a minute and one CV needs 8. Add an OpenRouter key in Settings to continue.",
          errorType: "needs_openrouter_key",
        },
      };
    }
    return {
      kind: "deny",
      status: 402,
      body: {
        needsKeys: true,
        error: "You have used your 3 free tailored CVs. Add your own API key in Settings to continue.",
        errorType: "needs_keys",
      },
    };
  }
  return { kind: "own_key" };
}

export function chooseFallback(a: {
  // The provider whose run just failed.
  failedProvider: string;
  // How the run was routed: the owner's unlimited path, a free Claude credit,
  // or the user's own key (which never falls back — it already IS the fallback).
  routeReason: "unlimited" | "ok" | "own_key";
  ownKey: string | null;
  envOpenRouterKey: boolean;
  // FT-6B: source "own_key" only for the admin account. A non-admin never
  // falls back onto a saved key.
  isAdmin: boolean;
}): Fallback | null {
  if (a.routeReason === "own_key" || a.failedProvider === "openrouter") return null;
  if (a.isAdmin && a.ownKey) return { provider: "openrouter", apiKeyOverride: a.ownKey, source: "own_key" };
  if (a.routeReason === "unlimited" && a.envOpenRouterKey) return { provider: "openrouter", apiKeyOverride: undefined, source: "env_key" };
  return null;
}

// What to tell the user when the OpenRouter key itself is out of road.
export function openRouterLimitMessage(err: { message: string }): string {
  return /daily limit/i.test(err.message)
    ? "Your API key has used today's 50 free requests at OpenRouter. One tailored CV needs about 10. Add $10 of credit at openrouter.ai for 1,000 a day, or try again tomorrow."
    : "Your API key has reached its limit. Try again later.";
}

// Both roads closed: the shared account could not serve the run AND the
// key it fell back to is out of allowance. Say both — a message that only
// names OpenRouter reads as if Claude were fine.
export function fallbackExhaustedMessage(reason: FallbackReason, err: { message: string }): string {
  const first = reason === "provider_credit"
    ? "Our free AI service is not available, so Jobhuntz tried your own API key."
    : "Our free AI service is busy, so Jobhuntz tried your own API key.";
  return `${first} ${openRouterLimitMessage(err)}`;
}

export function fallbackNotice(f: { source: FallbackSource; reason: FallbackReason }): string {
  const why = f.reason === "provider_credit" ? "our free AI service is not available right now" : "our free AI service is busy";
  const on = f.source === "own_key" ? "your own API key" : "the deployment's OpenRouter key";
  return `This CV was written with ${on} because ${why}. It did not use one of your free tailored CVs.`;
}
