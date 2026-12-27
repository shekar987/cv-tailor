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
    assert.doesNotMatch(board, /coming soon/);
    assert.match(board, /<Link href="\/agent">See your applications<\/Link>/);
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
  assert.match(board, /<details[^>]*>\s*<summary>More<\/summary>[^]*Before anything is sent[^]*See your applications[^]*<\/details>/);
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
    "Application: 5 sent, 2 answered, 1 interview", "Cold email: 2 sent, 1 answered, 0 interviews. Not enough yet", "LinkedIn: 3 sent, 1 answered. Not enough yet"
  ]);
  assert.match(board, /<summary>More<\/summary>[^]*Recorded replies[^]*rateLine[^]*<\/details>/);
});

it("distinguishes unavailable LinkedIn data from zero sends", () => {
  assert.equal(rateLine(replyRates([], null, "2026-03-31")[2]), "LinkedIn: unavailable");
  assert.equal(rateLine(replyRates([], [], "2026-03-31")[2]), "LinkedIn: 0 sent, 0 answered. Not enough yet");
});

it("an interview is an answer, but an answer is not always an interview", () => {
  const row = (status: string, more = {}) => ({ date_applied: "2026-03-20", status, ...more });
  const count = (...rows: ReturnType<typeof row>[]) => {
    const [application] = replyRates(rows, [], "2026-03-31");
    return [application.sent, application.replies, application.interviews];
  };
  for (const status of ["interview", "offer", "accepted", "Interview", "Accepted"]) assert.deepEqual(count(row(status)), [1, 1, 1], status);
  // A screening call, a test, a rejection and a plain message back are answers only.
  for (const status of ["screening", "assessment", "rejected"]) assert.deepEqual(count(row(status)), [1, 1, 0], status);
  assert.deepEqual(count(row("applied", { last_contact_from: "them" })), [1, 1, 0]);
  assert.deepEqual(count(row("rejected", { stages_reached: ["screening", "assessment"] })), [1, 1, 0]);
  // The stage reached still counts after the row has closed, and once only.
  assert.deepEqual(count(row("rejected", { stages_reached: ["screening", "interview", "offer"] })), [1, 1, 1]);
  assert.deepEqual(count(row("withdrawn", { stages_reached: ["interview"] })), [1, 1, 1]);
  assert.deepEqual(count(row("applied"), row("ghosted"), row("applied", { stages_reached: null })), [3, 0, 0]);
});

it("a source line shows answered and interviews side by side, with no percentage", () => {
  assert.equal(rateLine({ source: "Application", sent: 120, replies: 14, interviews: 2 }), "Application: 120 sent, 14 answered, 2 interviews");
  assert.equal(rateLine({ source: "Application", sent: 5, replies: 1, interviews: 1 }), "Application: 5 sent, 1 answered, 1 interview");
  assert.equal(rateLine({ source: "Cold email", sent: 4, replies: 2, interviews: 1 }), "Cold email: 4 sent, 2 answered, 1 interview. Not enough yet");
  // The outreach log has no stage, so LinkedIn interviews are unknown, not nought.
  const linkedIn = replyRates([], Array.from({ length: 6 }, () => ({ kind: "linkedin_dm", logged_on: "2026-03-31", note: "Replied" })), "2026-03-31")[2];
  assert.equal(linkedIn.interviews, null);
  assert.equal(rateLine(linkedIn), "LinkedIn: 6 sent, 6 answered, interviews not recorded");
});

it("the reply counts keep their old fields and explain what each count means", () => {
  const [application] = replyRates([{ date_applied: "2026-03-20", status: "interview" }], [], "2026-03-31");
  assert.deepEqual(application, { source: "Application", sent: 1, replies: 1, interviews: 1 });
  assert.match(board, /Answered means any reply, even a rejection or a test\./);
  assert.doesNotMatch(board, /Replies \/ sent/);
});
