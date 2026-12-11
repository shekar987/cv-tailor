import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cssVariables,
  reducedMotionVariables,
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

function lookProperties(look: "trace" | "board"): Record<string, string> {
  const plain = stripMedia(stripComments(css));
  const blocks = blocksFor(plain, `[data-look="${look}"]`);
  assert.ok(blocks.length > 0, `${look} has a variable block`);
  return Object.assign({}, ...blocks.map(declarations));
}

test("design.css contains every token variable, unchanged", () => {
  for (const look of ["trace", "board"] as const) {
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
});

test("the stylesheet is imported once, and the preview is not in the nav", () => {
  const layout = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  assert.equal([...layout.matchAll(/import "\.\/design\.css"/g)].length, 1);
  const page = readFileSync(new URL("../src/app/design/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("index: false"));
  assert.ok(page.includes('data-look="trace"'));
  assert.ok(page.includes('data-look="board"'));
  const header = readFileSync(
    new URL("../src/components/ui/AppHeader.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(header.includes("/design"), false);
});
