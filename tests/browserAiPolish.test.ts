/**
 * Unit tests for src/lib/browserAi/polish.ts
 *
 * The engine is mocked via structural typing so no browser APIs or @mlc-ai/web-llm
 * runtime are needed. `import type` in polish.ts means the library is never
 * required at runtime in this test environment.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { polishSmartMatch } from "../src/lib/browserAi/polish.ts";
import type { SmartMatchResult } from "../src/lib/smartMatch.ts";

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
});
