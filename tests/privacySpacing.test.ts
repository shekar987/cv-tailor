import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { withoutAssets } from "./support/withoutAssets.mjs";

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

// ── The look and the way through (JH-126) ───────────────────────────────────
// The real layout and page, rendered.
async function legal(name: "privacy" | "terms") {
  const [{ default: Layout }, { default: Page }] = await withoutAssets(() => Promise.all([import(`../src/app/${name}/layout.tsx`), import(`../src/app/${name}/page.tsx`)]));
  const html = renderToStaticMarkup(createElement(Layout, null, createElement(Page)));
  const words = (part: string) => part.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const article = html.slice(html.indexOf("<article"), html.indexOf("</article>"));
  return { html, words, article, text: words(article) };
}

// What only the owner can decide. Nobody else may answer it, reword it or take it away.
const OWNER = {
  privacy: [
    "TODO(owner): state whether you operate as an individual or a company, your country or region, and the e-mail address people should use for privacy questions.",
    "TODO(owner): confirm the governing data-protection law (UK GDPR is assumed) and the contact address for exercising these rights.",
  ],
  terms: [
    "TODO(owner): have the liability wording and the governing law reviewed. England and Wales is assumed as the governing law and forum.",
    "TODO(owner): give the contact e-mail address for questions about these terms.",
  ],
};
// Each line of "In short", and the words of the page that make it true. Change the page, and its line goes with it.
const SHORT = {
  privacy: [
    ["Without an account, we compare your CV with jobs and do not store it.", ["compared with the public job list, and they are not stored or logged"]],
    ["With an account, only you can read what is in it.", ["Everything below is kept in your account and only you can read it."]],
    ["When AI writes your CV, its text goes to Anthropic. Anthropic's terms do not allow training on it.", ["Anthropic (Claude) receives the text of your CV", "Anthropic's API terms do not allow training on this data."]],
    ["You can download your data, or delete your account and everything in it at once.", ["Download everything gives you a JSON file", "Deleting your account removes every row and file listed above at once."]],
  ],
  terms: [
    ["We write only from what your own CV says. Nothing is invented.", ["writes a tailored CV and cover letter from what your CV already says", "It will not invent experience, skills, figures or dates for you"]],
    ["Read every line before you send it. The checks are not perfect.", ["Read every line before you send it.", "they are not perfect"]],
    ["Your CV and everything made from it are yours.", ["Your CV, your answers, your applications and everything generated from them are yours."]],
    ["It is free, and it does not promise an interview or a job.", ["Jobhuntz is provided free and as it is.", "It does not promise an interview or a job"]],
  ],
} as const;

describe("the legal pages look like the rest and are easy to find your way in (JH-126)", () => {
  for (const name of ["privacy", "terms"] as const) {
    test(`/${name} is on paper, and its wordmark goes home`, async () => {
      const { html } = await legal(name);
      assert.match(html, /^<div[^>]*><div data-look="verdict" class="[^"]*\bpaperPage\b[^"]*"><main class="page legalPage" id="content">/);
      assert.match(html, /<a[^>]*aria-label="Jobhuntz home"[^>]*href="\/"/);
      for (const link of ["/privacy", "/terms", "/"]) assert.ok(html.slice(html.indexOf("<footer")).includes(`href="${link}"`), link);
    });

    test(`/${name} keeps every decision that is the owner's, word for word`, async () => {
      const { html, words } = await legal(name);
      const shown = [...html.matchAll(/<p class="legalTodo" data-owner-todo="true">(.*?)<\/p>/g)].map(([, line]) => words(line));
      assert.deepEqual(shown, OWNER[name]);
    });

    test(`/${name} says it in short first, and nothing that the text does not say`, async () => {
      const { html, words, text } = await legal(name);
      const box = html.slice(html.indexOf('<section class="legalShort"'), html.indexOf("</section>"));
      assert.deepEqual([...box.matchAll(/<li>(.*?)<\/li>/g)].map(([, line]) => words(line)), SHORT[name].map(([line]) => line));
      for (const [line, proof] of SHORT[name]) for (const said of proof) assert.ok(text.includes(said), `"${line}" is no longer in the text: ${said}`);
      assert.ok(html.indexOf("legalShort") < html.indexOf("<nav") && html.indexOf("<nav") < html.indexOf("<article"));
    });

    test(`every heading of /${name} can be reached from On this page`, async () => {
      const { html, words, article } = await legal(name);
      const nav = html.slice(html.indexOf('<nav aria-label="On this page"'), html.indexOf("</nav>"));
      const links = [...nav.matchAll(/<a href="#([^"]+)">(.*?)<\/a>/g)].map(([, id, label]) => [id, words(label)]);
      const headings = [...article.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)].map(([, id, label]) => [id, words(label)]);
      assert.ok(links.length >= 8);
      assert.deepEqual(links, headings);
      assert.equal((article.match(/<h2/g) ?? []).length, headings.length, "a heading without an address");
      const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
      assert.equal(new Set(ids).size, ids.length, "one address for two places");
      if (name === "privacy") assert.ok(ids.includes("extension"), "the Chrome Web Store page links here");
    });
  }
});
