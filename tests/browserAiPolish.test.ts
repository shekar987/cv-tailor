/**
 * Unit tests for src/lib/browserAi/polish.ts
 *
 * The engine is mocked via structural typing so no browser APIs or @mlc-ai/web-llm
 * runtime are needed. `import type` in polish.ts means the library is never
 * required at runtime in this test environment.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { polishSmartMatch } from "../src/lib/browserAi/polish.ts";
import type { SmartMatchResult } from "../src/lib/smartMatch.ts";
import { normalizePreferences } from "../src/lib/preferences.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeResult(experience: string, summary = ""): SmartMatchResult {
  return {
    sections: { summary, skills: "", experience, projects: {} },
    coverage: 0.5,
    gaps: [],
    evidenceIds: [],
    isFreeMatch: true,
    coveredBy: {},
  };
}

/** Build a minimal mock engine that always returns the given text. */
function makeEngine(response: string | null) {
  return {
    chat: {
      completions: {
        create: async () => {
          if (response === null) throw new Error("model error");
          return {
            choices: [{ message: { content: response }, finish_reason: "stop" }],
          };
        },
      },
    },
  } as unknown as import("@mlc-ai/web-llm").MLCEngineInterface;
}

const BASE_BULLET =
  "• Built and owned the data ingestion pipeline handling 150,000 requests per day at Northgate";

// experience string in the format formatExperience() produces
const EXPERIENCE_WITH_BULLET = BASE_BULLET;

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("polishSmartMatch", () => {
  test("accepts a valid rephrase that keeps numbers and proper nouns", async () => {
    const original =
      "Built and owned the data ingestion pipeline handling 150,000 requests per day at Northgate";
    // slightly rephrased but same numbers and no new proper nouns
    const rephrased =
      "Owned the data ingestion pipeline processing 150,000 daily requests at Northgate";

    const result = await polishSmartMatch({
      engine: makeEngine(rephrased),
      result: makeResult(EXPERIENCE_WITH_BULLET),
      jdText: "data pipeline infrastructure Kubernetes",
      cvText: `Software Engineer at Northgate
Owned the data ingestion pipeline processing 150,000 daily requests`,
      retiredClaims: [],
    });

    assert.ok(result.lines.length > 0, "should return at least one line");
    const bulletLine = result.lines.find((l) => l.original === original);
    assert.ok(bulletLine, "should include an entry for the bullet");
    assert.equal(bulletLine!.kept, true, "valid rephrase should be kept");
    assert.equal(result.keptCount, 1);
  });

  test("rejects an output that inflates a number (10 → 100)", async () => {
    // Uses a small number with a COUNT_NOUN unit so extractFigures picks it up
    const original =
      "• Led a cross-functional team of 10 engineers to deliver the platform migration";
    const inflated =
      "Led a cross-functional team of 100 engineers to deliver the platform migration";

    const result = await polishSmartMatch({
      engine: makeEngine(inflated),
      result: makeResult(original),
      jdText: "team leadership platform",
      cvText: "Led a cross-functional team of 10 engineers",
      retiredClaims: [],
    });

    const bulletLine = result.lines.find((l) =>
      l.original.includes("10 engineers")
    );
    assert.ok(bulletLine, "should return an entry for the bullet");
    assert.equal(bulletLine!.kept, false, "inflated number must be rejected");
    assert.match(bulletLine!.reason ?? "", /changed a number/);
    assert.equal(bulletLine!.polished, bulletLine!.original, "falls back to original");
  });

  test("rejects an output that inflates a large number (150,000 → 1,500,000)", async () => {
    const original =
      "Built and owned the data ingestion pipeline handling 150,000 requests per day at Northgate";
    const inflated =
      "Built and owned the data ingestion pipeline handling 1,500,000 requests per day at Northgate";

    const result = await polishSmartMatch({
      engine: makeEngine(inflated),
      result: makeResult(EXPERIENCE_WITH_BULLET),
      jdText: "data pipeline",
      cvText: "150,000 requests",
      retiredClaims: [],
    });

    const bulletLine = result.lines.find((l) => l.original === original);
    assert.ok(bulletLine, "should return an entry for the bullet");
    assert.equal(bulletLine!.kept, false, "inflated number must be rejected");
    assert.match(bulletLine!.reason ?? "", /changed a number/);
  });

  test("rejects an output that introduces a new tool not in cvText", async () => {
    const original =
      "Built and owned the data ingestion pipeline handling 150,000 requests per day at Northgate";
    const withNewTool =
      "Built and owned the Kubernetes-orchestrated data ingestion pipeline handling 150,000 requests per day at Northgate";

    const result = await polishSmartMatch({
      engine: makeEngine(withNewTool),
      result: makeResult(EXPERIENCE_WITH_BULLET),
      jdText: "data pipeline Kubernetes",
      cvText: "Software Engineer at Northgate. Built data ingestion pipeline handling 150,000 requests.",
      retiredClaims: [],
    });

    const bulletLine = result.lines.find((l) => l.original === original);
    assert.ok(bulletLine, "should return an entry for the bullet");
    assert.equal(bulletLine!.kept, false, "new tool must be rejected");
    assert.match(bulletLine!.reason ?? "", /added new term/);
  });

  test("rejects an output that introduces a new employer name", async () => {
    const original =
      "Built and owned the data ingestion pipeline handling 150,000 requests per day at Northgate";
    const withNewEmployer =
      "Built and owned the data ingestion pipeline handling 150,000 requests per day at Google";

    const result = await polishSmartMatch({
      engine: makeEngine(withNewEmployer),
      result: makeResult(EXPERIENCE_WITH_BULLET),
      jdText: "data pipeline",
      cvText: "Software Engineer at Northgate. 150,000 requests per day.",
      retiredClaims: [],
    });

    const bulletLine = result.lines.find((l) => l.original === original);
    assert.ok(bulletLine, "should return an entry for the bullet");
    assert.equal(bulletLine!.kept, false, "new employer must be rejected");
    assert.match(bulletLine!.reason ?? "", /added new term/);
  });

  test("falls back gracefully when engine throws", async () => {
    const result = await polishSmartMatch({
      engine: makeEngine(null), // throws on call
      result: makeResult(EXPERIENCE_WITH_BULLET),
      jdText: "data pipeline",
      cvText: "150,000 requests",
      retiredClaims: [],
    });

    assert.ok(result.lines.length > 0, "should return lines even on engine error");
    for (const line of result.lines) {
      assert.equal(line.kept, false, "all lines should be un-kept on engine error");
      assert.equal(line.polished, line.original, "falls back to original");
    }
    assert.equal(result.keptCount, 0);
  });

  test("falls back when engine returns empty string", async () => {
    const result = await polishSmartMatch({
      engine: makeEngine(""),
      result: makeResult(EXPERIENCE_WITH_BULLET),
      jdText: "data pipeline",
      cvText: "150,000 requests",
      retiredClaims: [],
    });

    for (const line of result.lines) {
      assert.equal(line.kept, false);
      assert.equal(line.polished, line.original);
    }
  });

  test("also polishes the summary when one is provided", async () => {
    const summary =
      "Full-stack engineer with 4 years at Northgate building distributed data systems.";
    const polishedSummary =
      "Full-stack engineer with 4 years at Northgate delivering distributed data pipeline systems.";

    const result = await polishSmartMatch({
      engine: makeEngine(polishedSummary),
      result: makeResult("", summary),
      jdText: "data pipeline distributed systems",
      cvText: "4 years at Northgate. Distributed data pipeline.",
      retiredClaims: [],
    });

    const summaryLine = result.lines.find((l) => l.original === summary);
    assert.ok(summaryLine, "should include an entry for the summary");
    assert.equal(summaryLine!.kept, true);
    assert.equal(result.keptCount, 1);
  });

  test("rejects a rewrite that invents a number the original line did not have", async () => {
    const original = "Built APIs for the billing service and kept them stable at Northgate";
    const invented = "Built 12 APIs for the billing service and kept them stable at Northgate";
    const result = await polishSmartMatch({
      engine: makeEngine(invented),
      result: makeResult(`• ${original}`),
      jdText: "APIs billing",
      cvText: original,
      retiredClaims: [],
    });
    const line = result.lines.find((l) => l.original === original);
    assert.ok(line, "should return an entry for the bullet");
    assert.equal(line!.kept, false, "an invented figure must be rejected");
    assert.match(line!.reason ?? "", /changed a number/);
    assert.equal(line!.polished, original);
  });
});

// ── Lazy load ────────────────────────────────────────────────────────────────
// The model runtime (@mlc-ai/web-llm) must not be imported or constructed when
// a page loads. Pages may import it only from a click handler, via a dynamic
// import of the engine module. A mount effect may check WebGPU (capabilities)
// and nothing else.

const VALUE_IMPORT =
  /^(?:import|export)\s+(?!type\b)[\s\S]*?\sfrom\s+["']([^"']+)["']/gm;

function valueImportSpecs(src: string): string[] {
  return [...src.matchAll(VALUE_IMPORT)].map((m) => m[1]);
}

function resolveSpec(fromFile: string, spec: string): string | null {
  let base: string | null = null;
  if (spec.startsWith("@/")) base = path.join("src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  if (!base) return null;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  return candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? null;
}

/** A file on the static import graph that value-imports @mlc-ai/web-llm, if any. */
function staticWebLlmImporter(entry: string): string | null {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop();
    if (!file || seen.has(file)) continue;
    seen.add(file);
    const src = fs.readFileSync(file, "utf8");
    if (/^(?:import|export)\s+(?!type\b)[\s\S]*?\sfrom\s+["']@mlc-ai\/web-llm["']/m.test(src)) return file;
    for (const spec of valueImportSpecs(src)) {
      const next = resolveSpec(file, spec);
      if (next) stack.push(next);
    }
  }
  return null;
}

function dynamicImportIndexes(src: string, spec: string): number[] {
  const re = new RegExp(`import\\(\\s*["']${spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']\\s*\\)`, "g");
  return [...src.matchAll(re)].map((m) => m.index ?? -1);
}

describe("browser AI loads only after a click", () => {
  test("the tailor page does not import @mlc-ai/web-llm until the polish button is clicked", () => {
    const src = fs.readFileSync(new URL("../src/app/app/page.tsx", import.meta.url), "utf8");
    assert.equal(src.includes("@mlc-ai/web-llm"), false, "the page must not name the model package");
    assert.equal(staticWebLlmImporter("src/app/app/page.tsx"), null, "a static import must not reach web-llm");
    for (const spec of valueImportSpecs(src)) {
      assert.doesNotMatch(spec, /browserAi\/(engine|worker)|@mlc-ai\/web-llm/);
    }
    // The result type is erased. It must stay a type import so polish.ts is not evaluated on load.
    assert.match(src, /import type \{ PolishResult \} from "@\/lib\/browserAi\/polish"/);

    const engineAt = dynamicImportIndexes(src, "@/lib/browserAi/engine");
    assert.deepEqual(engineAt.length, 1);
    const beforeEngine = src.slice(Math.max(0, engineAt[0] - 400), engineAt[0]);
    assert.match(beforeEngine, /onClick=\{async \(\) => \{/);
    assert.match(beforeEngine, /setPolishLoading\(true\)/);
    assert.doesNotMatch(beforeEngine, /useEffect/, "the model import must not sit in a mount effect");

    const capAt = src.indexOf('import("@/lib/browserAi/capabilities")');
    assert.ok(capAt > 0, "WebGPU may be checked on mount");
    const beforeCap = src.slice(Math.max(0, capAt - 180), capAt);
    assert.match(beforeCap, /useEffect\(\(\) => \{\s*$/);
    assert.equal(dynamicImportIndexes(src, "@/lib/browserAi/engine").length, 1);
    assert.equal(src.slice(0, capAt).includes("browserAi/engine"), false);
  });

  test("settings imports the engine only from the clear-cache button", () => {
    const src = fs.readFileSync(new URL("../src/app/settings/page.tsx", import.meta.url), "utf8");
    assert.equal(src.includes("@mlc-ai/web-llm"), false);
    assert.equal(staticWebLlmImporter("src/app/settings/page.tsx"), null);
    for (const spec of valueImportSpecs(src)) {
      assert.doesNotMatch(spec, /browserAi\/(engine|worker)|@mlc-ai\/web-llm/);
    }
    const engineAt = dynamicImportIndexes(src, "@/lib/browserAi/engine");
    assert.equal(engineAt.length, 1);
    const before = src.slice(Math.max(0, engineAt[0] - 250), engineAt[0]);
    assert.match(before, /onClick=\{async \(\) => \{/);
    assert.match(before, /clearModelCache/);
    assert.doesNotMatch(before, /useEffect/);
  });

  test("the model worker is constructed only inside getOrLoadEngine", () => {
    const src = fs.readFileSync(new URL("../src/lib/browserAi/engine.ts", import.meta.url), "utf8");
    const fn = src.indexOf("export function getOrLoadEngine");
    const call = src.indexOf("CreateWebWorkerMLCEngine(");
    assert.ok(fn > 0 && call > fn, "construction must be inside getOrLoadEngine");
    assert.equal(src.slice(0, fn).includes("CreateWebWorkerMLCEngine("), false);
    assert.match(src, /new Worker\(new URL\("\.\/worker\.ts"/);
    assert.ok(src.indexOf('new URL("./worker.ts"') > fn);
  });

  test("useLaptopAi defaults to shown and only an explicit false hides the button", () => {
    assert.equal("useLaptopAi" in normalizePreferences({}), false);
    assert.equal("useLaptopAi" in normalizePreferences({ useLaptopAi: "no" }), false);
    assert.equal(normalizePreferences({ useLaptopAi: true }).useLaptopAi, true);
    assert.equal(normalizePreferences({ useLaptopAi: false }).useLaptopAi, false);
  });
});

describe("applyPolishedLines", () => {
  test("writes a kept bullet into experience and the summary into summary, and undo puts the original back", async () => {
    const { applyPolishedLines } = await import("../src/lib/browserAi/polish.ts");
    assert.equal(typeof applyPolishedLines, "function");
    const summary = "Full-stack engineer with 4 years at Northgate building distributed data systems.";
    const bullet = "Built and owned the data ingestion pipeline handling 150,000 requests per day at Northgate";
    const experience = `Engineer | Northgate | 2022 — 2024\n• ${bullet}\n• Kept the on-call rota`;
    const lines = [
      { original: summary, polished: "Full-stack engineer with 4 years at Northgate delivering distributed data pipeline systems.", kept: true },
      { original: bullet, polished: "Owned the data ingestion pipeline processing 150,000 daily requests at Northgate", kept: true },
      { original: "This bullet is not in the CV at all and must be left untouched entirely", polished: "A different sentence that must not appear", kept: true },
    ];
    const applied = applyPolishedLines(summary, experience, lines, new Set());
    assert.equal(applied.summary, lines[0].polished);
    assert.match(applied.experience, /Owned the data ingestion pipeline processing 150,000 daily requests at Northgate/);
    assert.doesNotMatch(applied.experience, /A different sentence/);
    assert.match(applied.experience, /• Kept the on-call rota/);
    assert.match(applied.experience, /Engineer \| Northgate/);
    const undone = applyPolishedLines(summary, experience, lines, new Set([0, 1]));
    assert.equal(undone.summary, summary);
    assert.equal(undone.experience, experience);
  });

  test("polish and undo update the editable preview in place for downloads", () => {
    const src = fs.readFileSync(new URL("../src/app/app/page.tsx", import.meta.url), "utf8");
    const buttonAt = src.indexOf("Polish on this laptop (free, private)");
    assert.ok(buttonAt > 0);
    const clickAt = src.lastIndexOf("onClick={async () => {", buttonAt);
    const handler = src.slice(clickAt, buttonAt);
    assert.match(handler, /applyPolishedLines\(/);
    assert.match(handler, /applyPreviewPolish\(/);
    assert.doesNotMatch(handler, /setPreviewKey\(/);
    const undoAt = src.indexOf('undone ? "Restore improvement" : "Undo"');
    const undoClick = src.lastIndexOf("onClick=", undoAt);
    const undoHandler = src.slice(undoClick, undoAt);
    assert.match(undoHandler, /applyPolishedLines\(/);
    assert.match(undoHandler, /applyPreviewPolish\(/);
    assert.doesNotMatch(undoHandler, /setPreviewKey\(/);
  });

  test("a kept line that adds a claim the CV cannot support is not written in", async () => {
    const { applyPolishedLines } = await import("../src/lib/browserAi/polish.ts");
    const original = "Built and owned the data ingestion pipeline handling 150,000 requests per day at Northgate";
    const rewritten = "Built and owned the Kubernetes data ingestion pipeline handling 150,000 requests per day at Northgate";
    const experience = `• ${original}`;
    const applied = applyPolishedLines("", experience, [{ original, polished: rewritten, kept: true }], new Set(), {
      registry: null,
      sources: [original],
      grafts: [{ term: "Kubernetes", status: "gap" }],
    });
    assert.equal(applied.experience, experience);
    assert.equal(applied.lines[0].kept, false);
    assert.match(applied.lines[0].reason ?? "", /claims/);
  });

  test("the tailor page passes the claims sources into the apply step", () => {
    const page = fs.readFileSync(new URL("../src/app/app/page.tsx", import.meta.url), "utf8");
    const polish = fs.readFileSync(new URL("../src/lib/browserAi/polish.ts", import.meta.url), "utf8");
    assert.match(polish, /checkClaims\(/);
    const buttonAt = page.indexOf("Polish on this laptop (free, private)");
    const handler = page.slice(page.lastIndexOf("onClick={async () => {", buttonAt), buttonAt);
    assert.match(handler, /grafts:\s*runGrafts/);
    assert.match(handler, /sources:\s*\[masterCvText/);
  });
});

describe("polish reset", () => {
  test("a new job and a new tailored CV clear the polish result", () => {
    const src = fs.readFileSync(new URL("../src/app/app/page.tsx", import.meta.url), "utf8");
    assert.match(src, /function clearPolish\(\) \{[^}]*setPolishResult\(null\)/);
    const clearRun = src.slice(src.indexOf("function clearRun()"), src.indexOf("function clearResult()"));
    assert.match(clearRun, /clearPolish\(\)/);
    const change = src.slice(src.indexOf("function changeJobDescription"), src.indexOf("async function handleImport"));
    assert.match(change, /setResult\(null\);[\s\S]{0,160}clearPolish\(\)/);
    const fresh = [...src.matchAll(/setResult\(fresh\);/g)];
    assert.equal(fresh.length, 2);
    for (const spot of fresh) {
      assert.match(src.slice(spot.index ?? 0, (spot.index ?? 0) + 48), /setResult\(fresh\);\s*clearPolish\(\)/);
    }
  });
});

test("polish skips a bullet edited while the model was running", async () => {
  const { applyPolishedLines } = await import("../src/lib/browserAi/polish.ts");
  const original = "Built 6 tools";
  const live = "- Built 6 tools by hand\n- Edited another line";
  const applied = applyPolishedLines("", live, [{ original, polished: "Delivered 6 tools", kept: true }]);
  assert.equal(applied.experience, live);
  assert.equal(applied.lines[0].kept, false);
});
