import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  charcoal,
  cssVariables,
  verdict,
  verdictReducedMotionVariables,
  VIEW_TRANSITION_MS,
} from "../src/lib/design/tokens.ts";

const css = readFileSync(new URL("../src/app/design.css", import.meta.url), "utf8");

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function stripMedia(source: string): string {
  let out = "";
  for (let i = 0; i < source.length; i++) {
    if (source.startsWith("@media", i)) {
      const open = source.indexOf("{", i);
      let depth = 1;
      let j = open + 1;
      while (depth > 0) {
        if (source[j] === "{") depth++;
        if (source[j] === "}") depth--;
        j++;
      }
      i = j - 1;
      continue;
    }
    out += source[i];
  }
  return out;
}

function declarations(block: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const raw of block.split(";")) {
    const decl = raw.trim();
    if (!decl) continue;
    const idx = decl.indexOf(":");
    if (idx === -1) continue;
    found[decl.slice(0, idx).trim()] = decl.slice(idx + 1).trim();
  }
  return found;
}

function blocksFor(source: string, selector: string): string[] {
  const found: string[] = [];
  let i = 0;
  while (i < source.length) {
    const at = source.indexOf(selector, i);
    if (at === -1) break;
    const prev = at === 0 ? "" : source[at - 1]!;
    if (prev && !/[\s{}]/.test(prev)) {
      i = at + 1;
      continue;
    }
    const after = source.slice(at + selector.length);
    const gap = after.match(/^\s*/)?.[0].length ?? 0;
    if (source[at + selector.length + gap] !== "{") {
      i = at + selector.length;
      continue;
    }
    const open = at + selector.length + gap;
    const close = source.indexOf("}", open);
    found.push(source.slice(open + 1, close));
    i = close + 1;
  }
  return found;
}

function lookProperties(): Record<string, string> {
  const plain = stripMedia(stripComments(css));
  const blocks = blocksFor(plain, '[data-look="verdict"]');
  assert.ok(blocks.length > 0, "the look has a variable block");
  return Object.assign({}, ...blocks.map(declarations));
}

test("design.css contains every token variable, unchanged", () => {
  const found = lookProperties();
  const expected = cssVariables();
  for (const key of Object.keys(expected)) assert.equal(found[key], expected[key], key);
  const names = Object.keys(found).filter((key) => key.startsWith("--jh-"));
  assert.deepEqual(names.sort(), Object.keys(expected).sort());
  assert.doesNotMatch(css, /data-look="(?!verdict)/, "one look");
});

test("reduced motion in design.css zeroes every duration", () => {
  const verdictBlock = stripComments(css).match(
    /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\[data-look="verdict"\]\s*\{([^}]*)\}/,
  );
  assert.ok(verdictBlock, "verdict reduced-motion block");
  const verdictFound = declarations(verdictBlock[1]!);
  const verdictExpected = verdictReducedMotionVariables();
  assert.deepEqual(Object.keys(verdictFound).sort(), Object.keys(verdictExpected).sort());
  for (const key of Object.keys(verdictExpected)) {
    assert.equal(verdictFound[key], "0ms", key);
    assert.equal(verdictFound[key], verdictExpected[key], key);
  }
});

test("the stylesheet is imported once, with the fonts of the paper look and no others", () => {
  const layout = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  assert.equal([...layout.matchAll(/import "\.\/design\.css"/g)].length, 1);
  const fonts = readFileSync(new URL("../src/app/design/fonts.ts", import.meta.url), "utf8");
  const stencil = readFileSync(
    new URL("../src/app/fonts/bigShouldersStencil.ts", import.meta.url),
    "utf8",
  );
  assert.match(stencil, /next\/font\/local/);
  assert.match(stencil, /weight:\s*"800"/);
  assert.match(stencil, /weight:\s*"900"/);
  assert.doesNotMatch(fonts, /Big_Shoulders_Stencil/);
  assert.match(fonts, /Familjen_Grotesk/);
  assert.match(fonts, /weight:\s*\["400", "500", "600", "700"\]/);
  assert.match(fonts, /JetBrains_Mono/);
  // Every font in this file is preloaded by every page on paper. Four that only a preview page used once went out with all of them.
  assert.equal(fonts.match(/variable: "--font-/g)?.length, 2);
  assert.match(fonts, /weight:\s*"500"/);
  assert.match(
    css,
    new RegExp(
      `::view-transition-old\\(root\\),\\s*::view-transition-new\\(root\\)\\s*\\{[^}]*animation-duration:\\s*${VIEW_TRANSITION_MS}ms`,
    ),
  );
  for (const name of ["apply", "skip", "ready"]) {
    assert.match(css, new RegExp(`\\.jh-stamp--${name}\\b`));
  }
  assert.match(css, /\[data-look="verdict"\] \.jh-btn--primary\s*\{[^}]*background:\s*var\(--jh-stamp\)/);
  assert.match(css, /\[data-look="verdict"\] \.jh-btn--primary\s*\{[^}]*color:\s*var\(--jh-ink\)/);
  assert.match(css, /\[data-look="verdict"\] \.jh-btn--secondary\s*\{[^}]*background:\s*var\(--jh-ink\)/);
  assert.match(css, /\[data-look="verdict"\] \.jh-btn:hover\s*\{[^}]*box-shadow:\s*var\(--jh-shadow-hover\)/);
});

// ── A page on paper is paper to every edge of the window (JH-140) ───────────
const app = new URL("../src/app/", import.meta.url);
const source = (path: string) => readFileSync(new URL(path, app), "utf8");
const light = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (one: string, other: string) => { const [low, high] = [light(one), light(other)].sort((a, b) => a - b); return (high! + 0.05) / (low! + 0.05); };

test("the window behind a page on paper is paper, and what stands under the page is drawn for it", () => {
  const globals = stripComments(source("globals.css"));
  const onPaper = 'html:has([data-look="verdict"] main)';
  // Paper past the end of the page and behind its corners, and a light scroll bar.
  assert.deepEqual(blocksFor(globals, onPaper).map(declarations), [{ background: verdict.paper, "color-scheme": "light" }]);
  // The feedback line is outside the page, so it does not get the page's colours. It has its own.
  const [foot] = blocksFor(globals, onPaper + " .appFooter").map(declarations);
  assert.equal(foot!["--bg"], verdict.paper);
  for (const name of ["--text", "--text-subtle", "--muted", "--amber", "--amber-bright", "--danger", "--success"])
    for (const ground of ["--bg", "--surface"]) assert.ok(contrast(foot![name]!, foot![ground]!) >= 4.5, `${name} on ${ground}`);
  // No page is named here. A rule for "main.authPage" once caught the 404 page as well: light words on paper.
  assert.equal(globals.match(/html:has\(/g)?.length, 2);
  assert.match(globals, new RegExp(`:root\\s*\\{[^}]*--bg:\\s*${charcoal};`), "the pages that are still dark");
});

test("the browser's own bar has the colour of the page, on every page", () => {
  const pages = readdirSync(app, { recursive: true }).map((path) => String(path).replaceAll("\\", "/")).filter((path) => /(?:^|\/)page\.tsx$/.test(path) && !path.startsWith("dev/"));
  const seen = { paper: 0, dark: 0 };
  for (const page of pages) {
    const folders = page.split("/").slice(0, -1);
    const chain = [page, ...folders.map((_, i) => folders.slice(0, folders.length - i).join("/") + "/layout.tsx"), "layout.tsx"].filter((path) => existsSync(new URL(path, app))).map(source);
    const paper = chain.some((code) => /<Paper>|<div\s[^>]*data-look="verdict"/.test(code));
    const bar = chain.map((code) => /export const viewport: Viewport = \{ themeColor: ([\w.]+) \};/.exec(code)?.[1]).find(Boolean);
    assert.equal(bar, paper ? "verdict.paper" : "charcoal", page);
    seen[paper ? "paper" : "dark"]++;
  }
  assert.deepEqual(seen, { paper: 22, dark: 3 });
  // The 404 page is on paper since JH-129, so it keeps the bar of the root layout.
  assert.match(source("not-found.tsx"), /<Paper>/);
  assert.doesNotMatch(source("not-found.tsx"), /themeColor/);
});
