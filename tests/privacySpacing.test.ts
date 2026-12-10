import { test, describe } from "node:test";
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

// General regex check: does any line end with a closing inline tag and the
// next non-empty line start with a letter? That would render as a joined word.
// Tags that are mid-line (followed by space or more content) are fine.
function findJoinedWords(source: string): string[] {
  const INLINE_CLOSE = /<\/(strong|em|a|Link|span)>/;
  const lines = source.split("\n");
  const hits: string[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const trimmed = lines[i].trimEnd();
    if (INLINE_CLOSE.test(trimmed) && trimmed.endsWith(">")) {
      // Find next non-empty line
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === "") j++;
      if (j < lines.length && /^[a-zA-Z]/.test(lines[j].trim())) {
        hits.push(`Line ${i + 1}: …${trimmed.slice(-40)} | next: ${lines[j].trim().slice(0, 40)}`);
      }
    }
  }
  return hits;
}

// ── privacy/page.tsx ────────────────────────────────────────────────────────

const privacySrc = readFileSync(
  resolve(process.cwd(), "src/app/privacy/page.tsx"),
  "utf8"
);
const privacyRendered = simulateJsxWhitespace(privacySrc);

// Specific-string regression guard (original tests)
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
      !privacyRendered.includes(bad),
      `Found "${bad}" — add {' '} after the </strong> on that line`
    );
  });
}

describe("privacySpacing — general inline-tag check", () => {
  test("privacy page: no closing inline tag at end of line followed by text on next line", () => {
    const hits = findJoinedWords(privacySrc);
    assert.deepEqual(
      hits,
      [],
      `Found potential joined words in privacy/page.tsx:\n${hits.join("\n")}`
    );
  });

  test("terms page: no closing inline tag at end of line followed by text on next line", () => {
    const termsSrc = readFileSync(
      resolve(process.cwd(), "src/app/terms/page.tsx"),
      "utf8"
    );
    const hits = findJoinedWords(termsSrc);
    assert.deepEqual(
      hits,
      [],
      `Found potential joined words in terms/page.tsx:\n${hits.join("\n")}`
    );
  });
});
