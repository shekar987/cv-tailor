import { tailorSource } from "./support/tailorSource.ts";
// Mobile layout contract for /today (JH-25). A 375px screen stacks the sidebar
// and hides the meta column, and nothing on the board uses a fixed width that
// would push documentElement.scrollWidth past 375.
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const css = readFileSync(new URL("../src/app/today/today.css", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/app/today/page.tsx", import.meta.url), "utf8");
const board = readFileSync(new URL("../src/app/today/TodayBoard.tsx", import.meta.url), "utf8");
const app = tailorSource();
const header = readFileSync(new URL("../src/components/ui/AppHeader.tsx", import.meta.url), "utf8");
const proxy = readFileSync(new URL("../src/lib/supabase/proxy.ts", import.meta.url), "utf8");
const stencil = readFileSync(new URL("../src/app/fonts/bigShouldersStencil.ts", import.meta.url), "utf8");

function mediaBlocks(source: string): { maxWidth: number; body: string }[] {
  const blocks: { maxWidth: number; body: string }[] = [];
  const re = /@media\s*\(\s*max-width:\s*(\d+)px\s*\)\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    const start = match.index + match[0].length;
    let depth = 1;
    let i = start;
    while (i < source.length && depth > 0) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") depth--;
      i++;
    }
    blocks.push({ maxWidth: Number(match[1]), body: source.slice(start, i - 1) });
  }
  return blocks;
}

describe("todayLayout (JH-25)", () => {
  it("stacks the sidebar at 900px and hides the meta column on a phone", () => {
    const stack = mediaBlocks(css).filter((block) => block.maxWidth >= 375 && block.maxWidth <= 900);
    assert.ok(stack.length > 0, "expected a max-width query that applies at 375px");
    const stacked = stack.filter((block) => block.body.includes(".td-layout"));
    assert.ok(stacked.length > 0, "the board layout query is missing");
    assert.match(
      stacked.map((block) => block.body).join("\n"),
      /\.td-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/,
    );

    const phone = mediaBlocks(css).filter((block) => block.maxWidth >= 375 && block.maxWidth <= 640);
    assert.ok(phone.some((block) => /\.td-meta\s*\{[^}]*display:\s*none/.test(block.body)));
    assert.ok(phone.some((block) => /\.td-h1\s*\{[^}]*font-size:\s*36px/.test(block.body)));
  });

  it("the headline is 56px and no element width exceeds a 375px screen", () => {
    assert.match(css, /\.td-h1\s*\{[^}]*font-size:\s*56px/);
    const widths = [...css.matchAll(/(?<![\w-])width:\s*(\d+)px/g)];
    for (const found of widths) {
      assert.ok(Number(found[1]) <= 343, `fixed width ${found[1]}px is wider than a 375px screen`);
    }
    assert.doesNotMatch(css, /overflow-x:\s*hidden/);
  });

  it("reduced motion turns the drop, the thump and the count off", () => {
    const reduced = css.slice(css.indexOf("prefers-reduced-motion"));
    assert.ok(reduced.length > 0);
    assert.match(reduced, /\.td-row[\s\S]*?animation:\s*none/);
    assert.match(reduced, /\.td-stamp--thump[\s\S]*?animation:\s*none/);
    assert.match(reduced, /--n:\s*var\(--jh-count-to/);
    assert.match(css, /@keyframes td-drop[\s\S]*?translateY\(-10px\)/);
    assert.match(css, /animation:\s*td-drop\s+0\.4s/);
    assert.match(css, /70ms/);
    assert.match(css, /@keyframes td-thump[\s\S]*?scale\(2\.2\)[\s\S]*?scale\(0\.95\)[\s\S]*?scale\(1\)/);
    assert.match(css, /rotate\(-6deg\)/);
    assert.match(css, /340ms/);
    assert.match(css, /translateY\(-3px\)/);
  });

  it("the page uses the self-hosted stamp face and claims only live actions", () => {
    assert.match(page, /bigShouldersStencil/);
    assert.match(page, /fonts\/bigShouldersStencil/);
    assert.equal(page.includes("next/font/google"), false);
    assert.equal(board.includes("next/font"), false);
    assert.match(stencil, /next\/font\/local/);
    assert.match(board, /Fill forms: coming soon/);
    assert.match(board, /<p className="td-soon">Fill forms: coming soon<\/p>/);
    assert.doesNotMatch(board, /<button[^>]*>\s*Fill forms/);
    assert.doesNotMatch(board, /<a[^>]*>\s*Fill forms/);
    assert.match(board, /Start with your CV/);
    assert.match(board, /Check your first job/);
    assert.match(board, /href="\/agent"/);
    assert.match(board, /Before anything is sent/);
    assert.match(board, /You see every form\. Nothing goes without your OK\./);
    assert.match(board, /See why/);
    assert.match(board, /Hide why/);
    assert.match(board, /Tailor CV/);
    assert.match(board, /Log applied/);
    assert.match(board, /Check the gap/);
    assert.match(board, /\/app\?job=\$\{encodeURIComponent/);
    assert.match(board, /\/api\/agent\/jobs/);
    assert.match(board, /\/api\/applications/);
    assert.match(board, /\/auth\/login\?next=\/today/);
    assert.match(board, /startViewTransition/);
    assert.doesNotMatch(board, /Matches your CV/);
  });

  it("Today is in the main nav and the page is signed-in", () => {
    assert.match(header, /href:\s*"\/today"/);
    assert.match(header, /label:\s*"Today"/);
    assert.match(header, /label:\s*"Tailor"/);
    assert.match(header, /label:\s*"Applications"/);
    assert.match(header, /label:\s*"Interviews"/);
    assert.match(header, /label:\s*"My CV"/);
    assert.match(proxy, /'\/today'/);
  });

  it("the tailor page prefills ?job= once and runs the existing import", () => {
    assert.match(app, /useSearchParams/);
    assert.match(app, /params\.get\("job"\)/);
    assert.match(app, /<Suspense fallback=\{null\}>/);
    assert.match(app, /function JobQueryPrefill/);
  });
});

it("counts checked jobs including stretches and hides sending details under More", () => {
  assert.match(board, /todaySummary\(total, skippedCount\)/);
  assert.match(board, /<details[^>]*>\s*<summary>More<\/summary>[^]*Before anything is sent[^]*Fill forms: coming soon[^]*<\/details>/);
  assert.doesNotMatch(board, /jobs you can win today/);
  assert.match(board, /className="td-where"[^]*row.age[^]*className="td-meta"/);
});

import { replyRates, rateLine } from "../src/lib/replyRates.ts";

it("counts each send once across 30 London dates and shows rates from five sends", () => {
  const sent = { date_applied: "2026-03-02", status: "applied" };
  const cold = { ...sent, source: "cold-email" };
  const message = { kind: "linkedin_dm", logged_on: "2026-03-31" };
  const rates = replyRates([
    sent, sent, { ...sent, status: "submitted_unconfirmed" }, { ...sent, status: "interview", last_contact_from: "them" },
    { ...sent, last_contact_from: "them" }, { ...sent, status: "saved" }, { ...sent, date_applied: "2026-03-01" },
    cold, { ...sent, role: "Cold email to Acme", last_contact_from: "them" },
  ], [message, { ...message, note: "no reply" }, { ...message, kind: "linkedin_invite", note: "Replied" },
    { ...message, logged_on: "2026-04-01" }], "2026-03-31");
  assert.deepEqual(rates.map(rateLine), [
    "Application · 2/5 · 40%", "Cold email · 1/2 · Not enough yet", "LinkedIn · 1/3 · Not enough yet"
  ]);
  assert.match(board, /<summary>More<\/summary>[^]*Recorded replies[^]*rateLine[^]*<\/details>/);
});

it("distinguishes unavailable LinkedIn data from zero sends", () => {
  assert.equal(rateLine(replyRates([], null, "2026-03-31")[2]), "LinkedIn · Unavailable");
  assert.equal(rateLine(replyRates([], [], "2026-03-31")[2]), "LinkedIn · 0/0 · Not enough yet");
});
