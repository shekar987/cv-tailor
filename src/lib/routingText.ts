// What runs the next tailor for this account, in one honest sentence
// (30 Sep audit, Phase 3; FT-6B rewrote the lines that named a key).
// Pure and import-free (tests/); the numbers come from lib/usage and the
// route order from lib/llmRouting resolveLlmRoute: the daily cap first,
// then the free Claude credits, then (admin only) OpenRouter, else Smart
// Match, which is free and built from the CV itself.

export type UsageLike = { dailyUsed: number; dailyLimit: number; claudeUsed: number; claudeLimit: number; unlimited: boolean };
export type RoutingSummary = {
  // "claude" | "openrouter" | "gemini" | "smart" | "none": what the next run would use.
  // "smart" is free and non-blocking: the free AI CVs are used and no key is saved.
  next: "claude" | "openrouter" | "gemini" | "smart" | "none" | "blocked";
  headline: string;
  detail: string;
};

const PROVIDER_LABEL: Record<string, string> = { anthropic: "Claude", openrouter: "OpenRouter", gemini: "Gemini" };

export const INCLUDED_CVS = "3 AI CVs included. After that, every CV is free with Smart Match.";
export const DAILY_LIMIT_LINE = "That's today's limit. Smart Match CVs are still free.";

export function accountAllowance(usage: UsageLike): string {
  if (usage.unlimited) return "Unlimited CVs";
  const left = Math.min(usage.claudeLimit - usage.claudeUsed, usage.dailyLimit - usage.dailyUsed);
  const free = "Smart Match CVs are always free.";
  return left > 0 ? `${left} of ${usage.claudeLimit} AI CVs left. ${free}` : free;
}

export function describeRouting(
  usage: UsageLike | null | undefined,
  hasOpenRouter: boolean,
  chosenProvider: string | null = null
): RoutingSummary {
  if (!usage) {
    return {
      next: "none",
      headline: INCLUDED_CVS,
      detail: "Smart Match builds your CV from your own CV lines. No AI and no cost.",
    };
  }
  const dailyLeft = Math.max(usage.dailyLimit - usage.dailyUsed, 0);
  const claudeLeft = Math.max(usage.claudeLimit - usage.claudeUsed, 0);
  if (usage.unlimited) {
    const label = PROVIDER_LABEL[chosenProvider ?? "anthropic"] ?? "Claude";
    return {
      next: label === "OpenRouter" ? "openrouter" : label === "Gemini" ? "gemini" : "claude",
      headline: `This account is unlimited: no daily limit and no count of free tailored CVs. ${usage.dailyUsed} tailored CV${usage.dailyUsed === 1 ? "" : "s"} so far today.`,
      detail: `Your next tailored CV uses ${label}${chosenProvider ? " (the provider picked on the Tailor page)" : ""}.`,
    };
  }
  if (dailyLeft === 0) {
    return {
      next: "smart",
      headline: DAILY_LIMIT_LINE,
      detail: "Smart Match reorders your own CV for this job.",
    };
  }
  if (claudeLeft > 0) {
    return {
      next: "claude",
      headline: `${dailyLeft} of ${usage.dailyLimit} left today. ${claudeLeft} of ${usage.claudeLimit} free tailored CV${usage.claudeLimit === 1 ? "" : "s"} left in total.`,
      detail: hasOpenRouter
        ? "Your next tailored CV is a free one. When the free ones are used, this account uses OpenRouter. The daily limit still applies."
        : INCLUDED_CVS,
    };
  }
  if (hasOpenRouter) {
    return {
      next: "openrouter",
      headline: `${dailyLeft} of ${usage.dailyLimit} left today. Your free tailored CVs are used.`,
      detail: "Your next tailored CV uses OpenRouter. Free models are slower, and some second attempts at wording are skipped. Every honesty check still runs.",
    };
  }
  return {
    next: "smart",
    headline: "Your free AI CVs are used. Every CV from now on is free with Smart Match.",
    detail: "Smart Match builds your CV from your own CV lines. No AI and no cost.",
  };
}

// The "Research company" button on the Tailor page (14 Nov 2026, Chunk 28).
// Company research counts as 1 tailored CV, and that was said only in the
// paragraph above a plain button; a new user has 3 in total. The button now
// carries the cost and what is left, in the order the route spends them
// (lib/llmRouting): today's limit first, then the free ones. The smaller of the two counts is
// the one named, because it is the one that runs out first. An unlimited
// account has no count; a usage that could not be read still names the cost.
export const RESEARCH_BUTTON = "Research company";

export function researchButtonLabel(usage: UsageLike | null | undefined): string {
  if (!usage) return `${RESEARCH_BUTTON} (uses 1 tailored CV)`;
  if (usage.unlimited) return RESEARCH_BUTTON;
  const dailyLeft = Math.max(usage.dailyLimit - usage.dailyUsed, 0);
  const freeLeft = Math.max(usage.claudeLimit - usage.claudeUsed, 0);
  if (dailyLeft === 0) return `${RESEARCH_BUTTON} (none left today)`;
  if (freeLeft > 0 && freeLeft <= dailyLeft) return `${RESEARCH_BUTTON} (uses 1 of your ${freeLeft} free)`;
  return `${RESEARCH_BUTTON} (uses 1 of today's ${dailyLeft})`;
}

export function resetsIn(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const minutes = Math.max(1, Math.round(ms / 60000));
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return "resets in " + [h && h + "h", m && m + "m"].filter(Boolean).join(" ");
}
