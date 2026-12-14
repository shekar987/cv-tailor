// FT-6A: a non-admin who has used their free AI CVs and has no own key
// is not stopped, and their CV is not sent to a model. POST /api/tailor
// returns this before resolveLlmRoute, so no credit is spent and no
// provider client is called. An admin (lib/admin isAdminEmail), an
// unlimited account, a saved OpenRouter key, or a free AI CV still left
// stays on the AI path. The daily cap is unchanged and is decided later.

export const SMART_MATCH_REDIRECT = "/api/tailor/smart" as const;

export type SmartMatchRedirect = { mode: "smart"; redirect: typeof SMART_MATCH_REDIRECT };

export type SmartMatchGateInput = {
  /** From isAdminEmail. Admins keep the existing AI path. */
  isAdmin: boolean;
  unlimited: boolean;
  claudeUsed: number;
  claudeLimit: number;
  /** A usable OpenRouter key. Gemini-only counts as no key that can tailor. */
  hasOwnKey: boolean;
};

/** The smart reply, or null when this account should still run the AI pipeline. */
export function smartMatchFallback(input: SmartMatchGateInput): SmartMatchRedirect | null {
  if (input.isAdmin || input.unlimited) return null;
  if (Math.max(input.claudeLimit - input.claudeUsed, 0) > 0) return null;
  if (input.hasOwnKey) return null;
  return { mode: "smart", redirect: SMART_MATCH_REDIRECT };
}

/** The HTTP answer POST /api/tailor gives for that account. Never 402 or 403. */
export function tailorPostWhenNoAiCredit(
  input: SmartMatchGateInput
): { status: 200; body: SmartMatchRedirect } | null {
  const body = smartMatchFallback(input);
  if (!body) return null;
  return { status: 200, body };
}

type AiBody<T> = { mode: "ai"; result: T };

/**
 * Runs the provider only when the account is still on the AI path.
 * The used-up, no-key case returns before callProvider, so the CV is not sent.
 */
export async function tailorWithoutProvider<T>(
  input: SmartMatchGateInput & { cvText: string },
  callProvider: (cvText: string) => Promise<T>
): Promise<
  | { status: 200; body: SmartMatchRedirect; providerCalls: 0 }
  | { status: 200; body: AiBody<T>; providerCalls: 1 }
> {
  const redirected = tailorPostWhenNoAiCredit(input);
  if (redirected) return { status: 200, body: redirected.body, providerCalls: 0 };
  const result = await callProvider(input.cvText);
  return { status: 200, body: { mode: "ai", result }, providerCalls: 1 };
}
