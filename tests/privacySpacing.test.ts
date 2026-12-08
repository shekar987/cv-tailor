import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Simulate JSX whitespace rules: when text follows a closing tag on a NEW line,
// JSX collapses the leading whitespace, joining the two strings without a space.
// {' '} is the explicit way to prevent this.
function simulateJsxWhitespace(source: string): string {
  // Replace explicit JSX spaces with a placeholder (before stripping tags/exprs)
  const withMarkers = source.replace(/\{['"]\s*['"]\}/g, "__JSXSPACE__");
  // Strip JSX/HTML tags
  const noTags = withMarkers.replace(/<[^>]+>/g, "");
  // Strip remaining JSX expressions
  const noExprs = noTags.replace(/\{[^}]*\}/g, "");
  // Simulate whitespace collapse: split on newlines, trim each line, join
  const collapsed = noExprs
    .split("\n")
    .map((l) => l.trim())
    .join("");
  // Restore explicit spaces
  return collapsed.replace(/__JSXSPACE__/g, " ");
}

const src = readFileSync(
  resolve(process.cwd(), "src/app/privacy/page.tsx"),
  "utf8"
);
const rendered = simulateJsxWhitespace(src);

// These strings would appear if a </strong> ends a line and the following text
// starts on the next line without an explicit {' '} between them.
const BAD_STRINGS = [
  "Cold leadsyou",
  "Outreach log.LinkedIn",
  "Reapply rulesyou",
  "Anthropic (Claude)receives",
  "OpenRouter or Google Geminireceive",
  "Company researchfetches",
  "text only:Jobhuntz",
];

for (const bad of BAD_STRINGS) {
  test(`privacy page: no "${bad}" (spaces after bold labels)`, () => {
    assert.ok(
      !rendered.includes(bad),
      `Found "${bad}" — add {' '} after the </strong> on that line`
    );
  });
}
