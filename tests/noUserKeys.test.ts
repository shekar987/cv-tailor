import { tailorSource } from "./support/tailorSource.ts";
// FT-6B: a non-admin never sees "API key" or "own key" on Settings, /app,
// interview or prep. The admin still has the Settings key section, and a
// saved key is a fallback only for that account.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { showSettingsKeys, settingsTagline } from "../src/lib/settingsKeys.ts";
import { describeRouting } from "../src/lib/routingText.ts";
import { chooseFallback, routeWhenClaudeExhausted } from "../src/lib/fallbackRoute.ts";
import { practiceQuestionsForResult } from "../src/lib/freePractice.ts";
import { isAdminEmail } from "../src/lib/admin.ts";
import { CLAUDE_LIFETIME_LIMIT } from "../src/lib/limits.ts";
import { INCLUDED_CVS } from "../src/lib/routingText.ts";

const ADMINS = "owner@example.com";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function noKeyWording(text: string, where: string) {
  assert.equal(/API key/i.test(text), false, `${where} says "API key"`);
  assert.equal(/own key/i.test(text), false, `${where} says "own key"`);
}

test("a non-admin does not see the Settings key section; an admin does", () => {
  assert.equal(isAdminEmail("alex.tester@example.com", ADMINS), false);
  assert.equal(showSettingsKeys("alex.tester@example.com", ADMINS), false);
  assert.equal(showSettingsKeys("owner@example.com", ADMINS), true);
  noKeyWording(settingsTagline(false), "user tagline");
  assert.match(settingsTagline(true), /API key/);

  const settings = source("../src/app/settings/page.tsx");
  assert.match(settings, /settingsTagline\(false\)/);
  assert.match(settings, /settingsTagline\(showKeys\)/);
  const gate = settings.indexOf("showKeys && SLOTS.map");
  assert.ok(gate > 0, "key cards render only when showKeys is set");
  const label = settings.lastIndexOf("API key");
  assert.ok(label > gate, "the key field label sits inside the gated cards");
});

test("Settings, /app, interview and prep copy for a non-admin never says API key or own key", () => {
  for (const file of [

    "../src/app/applications/[id]/interview/page.tsx",
    "../src/app/applications/[id]/prep/page.tsx",
  ]) {
    noKeyWording(source(file), file);
  }
  noKeyWording(tailorSource(), "Tailor");
  const usage = { dailyUsed: 0, dailyLimit: 3, claudeUsed: 0, claudeLimit: 3, unlimited: false };
  const states = [
    describeRouting(null, false),
    describeRouting(usage, false),
    describeRouting({ ...usage, claudeUsed: 3 }, false),
    describeRouting({ ...usage, dailyUsed: 3 }, false),
    describeRouting({ ...usage, unlimited: true }, false),
  ];
  for (const state of states) noKeyWording(`${state.headline} ${state.detail}`, state.next);
  assert.equal(describeRouting(usage, false).detail, "3 AI CVs included. After that, every CV is free with Smart Match.");
  assert.equal(describeRouting({ ...usage, dailyUsed: 3 }, false).headline, "That's today's limit. Smart Match CVs are still free.");
});

test("GET, POST and DELETE /api/keys are closed before a non-admin is looked up", () => {
  const route = source("../src/app/api/keys/route.ts");
  for (const method of ["GET", "POST", "DELETE"]) {
    const start = route.indexOf(`export async function ${method}`);
    assert.ok(start >= 0, method);
    const next = route.indexOf("export async function", start + 20);
    const body = route.slice(start, next === -1 ? undefined : next);
    assert.match(body, /adminCaller\(\)/, `${method} does not check the admin gate`);
  }
  assert.match(route, /showSettingsKeys\(caller\.email\)/);
  assert.match(route, /status: 404/);
});

test("own_key is reachable only for an admin", () => {
  const own = { key: "sk-or-v1-x", error: null as "lookup" | "decrypt" | null, geminiOnly: false };
  const user = routeWhenClaudeExhausted(false, own);
  assert.equal(user.kind, "deny");
  if (user.kind !== "deny") return;
  assert.equal(user.body.errorType, "smart_match");
  noKeyWording(JSON.stringify(user.body), "non-admin exhausted route");
  assert.equal(routeWhenClaudeExhausted(true, own).kind, "own_key");
  assert.equal(
    chooseFallback({ failedProvider: "anthropic", routeReason: "ok", ownKey: own.key, envOpenRouterKey: false, isAdmin: false }),
    null,
  );
  assert.equal(
    chooseFallback({ failedProvider: "anthropic", routeReason: "ok", ownKey: own.key, envOpenRouterKey: false, isAdmin: true })?.source,
    "own_key",
  );
});

test("the result screen's free letter and free practice are one tap each", () => {
  const page = tailorSource();
  assert.match(page, /data-letter-smart/);
  assert.match(page, /onClick=\{runFreeLetter\}/);
  assert.match(page, /data-free-practice/);
  assert.match(page, /onClick=\{startFreePractice\}/);
  assert.match(page, /startImmediately/);
  assert.doesNotMatch(page, /Why this company/);
  const questions = practiceQuestionsForResult({
    jobDescription: "Requirements\n- TypeScript services\n- Postgres",
    experience: "- Built the ledger in TypeScript",
    projects: { Jobhuntz: ["Shipped the tailor"] },
    company: "Northgate",
  });
  assert.equal(questions.length, 5);
  assert.match(questions[0].text, /TypeScript|experience/i);
});

test("the privacy page says keys are not collected from users", () => {
  const privacy = source("../src/app/privacy/page.tsx");
  assert.match(privacy, /Keys are not collected from users/);
  assert.doesNotMatch(privacy, /you add in Settings/);
  assert.doesNotMatch(privacy, /your own key/);
});

test("the terms ask nobody for a key, and say the same as Settings about free CVs", () => {
  const terms = source("../src/app/terms/page.tsx").replace(/\s+/g, " ");
  noKeyWording(terms, "the terms");
  assert.doesNotMatch(terms, /\bkeys?\b/i);
  assert.match(terms, /Three CVs written with AI are included, and every CV after that is free too: we make it from your own CV lines, without AI\./);
  assert.equal(CLAUDE_LIFETIME_LIMIT, 3);
  assert.match(INCLUDED_CVS, /^3 AI CVs included\. After that, every CV is free/);
  // The page promises it: "If these terms change, the date at the top moves".
  assert.match(terms, /updated="28 December 2026"/);
});

test("the privacy page calls the page by its name", () => {
  const privacy = source("../src/app/privacy/page.tsx");
  assert.doesNotMatch(privacy, /Customi[sz]e/);
  assert.match(privacy, /My CV for your CV and answers/);
});
