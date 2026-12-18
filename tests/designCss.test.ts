import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cssVariables,
  reducedMotionVariables,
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

function lookProperties(look: "verdict" | "trace" | "board"): Record<string, string> {
  const plain = stripMedia(stripComments(css));
  const blocks = blocksFor(plain, `[data-look="${look}"]`);
  assert.ok(blocks.length > 0, `${look} has a variable block`);
  return Object.assign({}, ...blocks.map(declarations));
}

test("design.css contains every token variable, unchanged", () => {
  for (const look of ["verdict", "trace", "board"] as const) {
    const found = lookProperties(look);
    const expected = cssVariables(look);
    for (const key of Object.keys(expected)) {
      assert.equal(found[key], expected[key], `${look} ${key}`);
    }
    const names = Object.keys(found).filter((key) => key.startsWith("--jh-"));
    assert.deepEqual(names.sort(), Object.keys(expected).sort());
  }
});

test("reduced motion in design.css zeroes every duration", () => {
  const media = stripComments(css).match(
    /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\}/,
  );
  assert.ok(media, "prefers-reduced-motion block");
  const inner = media[1]!.slice(media[1]!.indexOf("{") + 1);
  const found = declarations(inner);
  const expected = reducedMotionVariables();
  assert.equal(Object.keys(expected).length, 3);
  for (const key of Object.keys(expected)) {
    assert.equal(found[key], "0ms", key);
    assert.equal(found[key], expected[key], key);
  }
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

test("the stylesheet is imported once, and the preview is not in the nav", () => {
  const layout = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  assert.equal([...layout.matchAll(/import "\.\/design\.css"/g)].length, 1);
  const page = readFileSync(new URL("../src/app/design/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("index: false"));
  const verdictAt = page.indexOf('data-look="verdict"');
  const traceAt = page.indexOf('data-look="trace"');
  assert.ok(verdictAt !== -1 && verdictAt < traceAt);
  assert.ok(page.includes('data-look="board"'));
  assert.ok(page.includes("verdictFontClass"));
  assert.ok(page.includes("bigShouldersStencilClass"));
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
  assert.match(fonts, /weight:\s*"500"/);
  assert.match(css, /@property\s+--n\s*\{[^}]*syntax:\s*"<integer>"/);
  assert.match(css, /@property\s+--n\s*\{[^}]*initial-value:\s*0/);
  assert.match(
    css,
    new RegExp(
      `::view-transition-old\\(root\\),\\s*::view-transition-new\\(root\\)\\s*\\{[^}]*animation-duration:\\s*${VIEW_TRANSITION_MS}ms`,
    ),
  );
  for (const name of ["apply", "skip", "ready", "needs-you", "sent-postmark"]) {
    assert.match(css, new RegExp(`\\.jh-stamp--${name}\\b`));
  }
  assert.match(css, /\[data-look="verdict"\] \.jh-btn--primary\s*\{[^}]*background:\s*var\(--jh-stamp\)/);
  assert.match(css, /\[data-look="verdict"\] \.jh-btn--primary\s*\{[^}]*color:\s*var\(--jh-ink\)/);
  assert.match(css, /\[data-look="verdict"\] \.jh-btn--secondary\s*\{[^}]*background:\s*var\(--jh-ink\)/);
  assert.match(css, /\[data-look="verdict"\] \.jh-btn--quiet\s*\{[^}]*border:\s*1px solid var\(--jh-ink\)/);
  assert.match(css, /\[data-look="verdict"\] \.jh-btn:hover\s*\{[^}]*box-shadow:\s*var\(--jh-shadow-hover\)/);
  const header = readFileSync(
    new URL("../src/components/ui/AppHeader.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(header.includes("/design"), false);
});
