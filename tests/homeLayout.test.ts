// Mobile layout contract for the v2 home page (JH-23B, 13 Dec 2026).
// A max-width 960px query keeps the hero on one column inside a 375px screen.
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/app/(home)/page.tsx", import.meta.url), "utf8");
const layout = readFileSync(new URL("../src/app/(home)/layout.tsx", import.meta.url), "utf8");
const fonts = readFileSync(new URL("../src/app/design/fonts.ts", import.meta.url), "utf8");
const stencil = readFileSync(
  new URL("../src/app/fonts/bigShouldersStencil.ts", import.meta.url),
  "utf8",
);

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

function heroCss(source: string): string {
  const start = source.indexOf("Home page (JH-23");
  const end = source.indexOf("VerdictBoard (vb-*)");
  assert.ok(start !== -1 && end > start, "home page CSS block");
  return source.slice(start, end);
}

describe("homeLayout (JH-23B)", () => {
  it("a max-width of 960px or smaller sets the mobile home layout", () => {
    const blocks = mediaBlocks(css).filter(
      (block) => block.maxWidth <= 960 && block.body.includes(".hp-main"),
    );
    assert.ok(blocks.length > 0, "expected a max-width media query at 960px or smaller");
    const body = blocks.map((block) => block.body).join("\n");

    assert.match(
      body,
      /\.hp-main\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/,
    );
    assert.doesNotMatch(body, /\.hp-main\s*\{[^}]*grid-template-columns:\s*[^;]*1fr\s+1fr/);
    assert.match(body, /\.hp-h1\s*\{[^}]*font-size:\s*64px/);
    assert.match(body, /\.hp-win-stamp\s*\{[^}]*font-size:\s*88px/);
    assert.match(body, /\.hp-form\s*\{[^}]*flex-direction:\s*column/);
    assert.match(body, /\.hp-job-input\s*\{[^}]*width:\s*100%/);
    assert.match(body, /\.hp-form \.jh-btn\s*\{[^}]*width:\s*100%/);
    assert.match(body, /\.hp-strip-list\s*\{[^}]*flex-direction:\s*column/);
  });

  it("the hero has no fixed width over 343px", () => {
    const hero = heroCss(css);
    // Element widths only. A min-width breakpoint is not a fixed box.
    const widths = [...hero.matchAll(/(?<![\w-])width:\s*(\d+)px/g)];
    for (const found of widths) {
      assert.ok(
        Number(found[1]) <= 343,
        `fixed width ${found[1]}px in the hero is wider than a 375px screen with 16px padding`,
      );
    }
  });

  it("does not hide overflow with overflow-x hidden on html or body", () => {
    assert.doesNotMatch(
      css,
      /(?:^|\n)\s*html\s*\{[^}]*overflow-x:\s*hidden/,
    );
    assert.doesNotMatch(
      css,
      /(?:^|\n)\s*body\s*\{[^}]*overflow-x:\s*hidden/,
    );
    assert.doesNotMatch(
      css,
      /(?:^|\n)\s*html\s*,\s*body\s*\{[^}]*overflow-x:\s*hidden/,
    );
  });

  it("the WIN stamp stays with can and reduced motion shows scale 1", () => {
    assert.match(
      css,
      /\[data-look="verdict"\] \.hp-h1 \.hp-win-stamp\s*\{[^}]*display:\s*inline-flex/,
    );
    assert.match(
      css,
      /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)[\s\S]*?\.hp-win-stamp\s*\{[^}]*transform:\s*scale\(\s*1\s*\)/,
    );
    assert.match(page, /className="hp-h1"/);
    assert.ok(
      page.indexOf("hp-h1-text") !== -1 && page.indexOf("hp-h1-text") < page.indexOf("<WinStamp"),
      "the headline text comes before the WIN stamp",
    );
  });

  it("Big Shoulders Stencil is self-hosted from one server module", () => {
    assert.match(stencil, /next\/font\/local/);
    assert.match(stencil, /BigShouldersStencil-800\.woff2/);
    assert.match(stencil, /BigShouldersStencil-900\.woff2/);
    assert.match(stencil, /weight:\s*"800"/);
    assert.match(stencil, /weight:\s*"900"/);
    assert.match(stencil, /--font-big-shoulders-stencil/);
    assert.equal(page.includes("bigShouldersStencil"), false);
    assert.equal(page.includes("next/font"), false);
    assert.match(layout, /bigShouldersStencil/);
    assert.doesNotMatch(fonts, /Big_Shoulders_Stencil/);
    assert.doesNotMatch(fonts, /next\/font\/google[\s\S]*Big_Shoulders/);
  });

  it("the daily job feed and Chrome form filling are marked coming soon", () => {
    assert.match(page, /Daily job feed/);
    assert.match(page, /Chrome form filling/);
    const labels = page.match(/Coming soon/g) ?? [];
    assert.ok(labels.length >= 2, "each unreleased feature is labelled Coming soon");
  });
});

it("keeps can and win together and accepts pasted descriptions in normal case", () => {
  assert.match(page, /className="hp-ending">can\s*<WinStamp/);
  assert.match(css, /\.hp-ending\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(page, /className="hp-label">\s*Paste a job link or description/);
  assert.match(css, /\.hp-label\s*\{[^}]*text-transform:\s*none/);
  assert.match(page, /<textarea[^>]+id="hp-job-link"/);
});

it("an empty first click returns focus and stops before saving or navigating", () => {
  const submit = page.slice(page.indexOf("function handleSubmit"),page.indexOf("return (",page.indexOf("function handleSubmit")));
  assert.match(submit,/preventDefault\(\)[^]*if \(!job\.trim\(\)\)[^]*focus\(\)[^]*return;[^]*rememberPendingJob\(job\)[^]*window.location.href/);
  assert.match(page,/aria-describedby=[^]*id="hp-job-error" role="alert">Paste a job link or description first/);
});

it("empty submission has a reserved line below the verdict button", () => {
  assert.ok(page.indexOf("Get the verdict") < page.indexOf('id="hp-job-error"'));
  assert.match(page, /<div className="hp-feedback">\s*\{missingJob &&/);
  assert.match(css, /\.hp-feedback\s*\{[^}]*min-height:\s*1lh/);
});

it("the job field points to the live error while it is visible", () => {
  assert.match(page, /aria-describedby=\{missingJob \? "hp-job-error" : undefined\}/);
  assert.match(page, /id="hp-job-error" role="alert">Paste a job link or description first/);
});
