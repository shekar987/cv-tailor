// tests/honestyTrace.test.ts — TL-6 sentence-level honesty tracer (27 Nov 2026).
// 30-sentence fixture with fictional "Zyntax Digital" profile.
// Target: 10/10 invented caught (traced=false), 0/10 traceable flagged, neutral always neutral.

import { test } from "node:test";
import assert from "node:assert/strict";
import { traceSentence } from "../src/lib/honestyTrace.ts";
import type { StructuredProfile } from "../src/lib/profile/schema.ts";

// ── Fixture master CV text ────────────────────────────────────────────────────

const MASTER = `Software Engineer | Zyntax Digital | London, UK | Jan 2022 – Present

- Cut deployment time by 40% by introducing GitHub Actions CI/CD.
- Reduced PostgreSQL query time by 25% through connection pooling.
- Led 3 engineers to deliver a React dashboard for finance reporting.
- Built Python microservices handling 500 requests per second with FastAPI REST endpoints.

Skills: Python, FastAPI, PostgreSQL, React, AWS, GitHub Actions, pytest, Rust, SQLite
Education: BSc Computer Science, University of Exeter, 2020

OpenBench (personal benchmarking tool) | Python, Rust, SQLite, pytest
- Wrote benchmark tests covering 200 edge cases using pytest and Rust.`;

// ── Fixture structured profile ────────────────────────────────────────────────

const src = (text: string) => ({ section: "experience", line: null, text });

const PROFILE: StructuredProfile = {
  version: 1,
  updated_at: "2026-11-27T00:00:00Z",
  experience: [
    {
      id: "E1",
      employer: "Zyntax Digital",
      title: "Software Engineer",
      dates: "Jan 2022 – Present",
      location: "London, UK",
      bullets: [
        {
          id: "E1.1",
          text: "Cut deployment time by 40% by introducing GitHub Actions CI/CD.",
          verbs: ["cut"],
          tools: ["GitHub Actions", "CI/CD"],
          metrics: [{ id: "E1.1m1", label: "deployment time", value: "40%", unit: "%", direction: "down", source: src("Cut deployment time by 40%") }],
          source: src("Cut deployment time by 40% by introducing GitHub Actions CI/CD."),
        },
        {
          id: "E1.2",
          text: "Reduced PostgreSQL query time by 25% through connection pooling.",
          verbs: ["reduced"],
          tools: ["PostgreSQL"],
          metrics: [{ id: "E1.2m1", label: "query time", value: "25%", unit: "%", direction: "down", source: src("Reduced PostgreSQL query time by 25%") }],
          source: src("Reduced PostgreSQL query time by 25% through connection pooling."),
        },
        {
          id: "E1.3",
          text: "Led 3 engineers to deliver a React dashboard for finance reporting.",
          verbs: ["led"],
          tools: ["React"],
          metrics: [{ id: "E1.3m1", label: "engineers", value: "3", unit: "", direction: "none", source: src("Led 3 engineers") }],
          source: src("Led 3 engineers to deliver a React dashboard for finance reporting."),
        },
        {
          id: "E1.4",
          text: "Built Python microservices handling 500 requests per second with FastAPI REST endpoints.",
          verbs: ["built"],
          tools: ["Python", "FastAPI", "REST"],
          metrics: [{ id: "E1.4m1", label: "requests per second", value: "500", unit: "rps", direction: "none", source: src("handling 500 requests per second") }],
          source: src("Built Python microservices handling 500 requests per second with FastAPI REST endpoints."),
        },
      ],
    },
  ],
  skills: [],
  projects: [
    {
      id: "P1",
      name: "OpenBench",
      label: "personal benchmarking tool",
      tools: ["Python", "Rust", "SQLite", "pytest"],
      bullets: [
        {
          id: "P1.1",
          text: "Wrote benchmark tests covering 200 edge cases using pytest and Rust.",
          verbs: ["wrote"],
          tools: ["pytest", "Rust"],
          metrics: [{ id: "P1.1m1", label: "edge cases", value: "200", unit: "", direction: "none", source: src("covering 200 edge cases") }],
          source: src("Wrote benchmark tests covering 200 edge cases using pytest and Rust."),
        },
      ],
    },
  ],
  education: [],
  certifications: [],
  summary_facts: [],
  unmapped: [],
};

// ── Helper ────────────────────────────────────────────────────────────────────

function trace(sentence: string) {
  return traceSentence(sentence, PROFILE, MASTER);
}

// ── Traceable sentences (must all pass traced=true) ───────────────────────────
// These are paraphrases of real bullets — different words, same facts.

test("T1 traceable: cut deployment time 40% at Zyntax Digital", () => {
  const r = trace("I cut deployment time by 40% at Zyntax Digital.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T2 traceable: set up GitHub Actions CI/CD pipeline", () => {
  const r = trace("I set up a GitHub Actions CI/CD pipeline that reduced our release cycle.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T3 traceable: reduced PostgreSQL query times by 25%", () => {
  const r = trace("I reduced PostgreSQL query response times by 25%.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T4 traceable: led 3 engineers to build React dashboard", () => {
  const r = trace("I led a team of 3 engineers to build a reporting dashboard in React.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T5 traceable: Python microservices at Zyntax Digital handled backend requests", () => {
  const r = trace("My Python microservices at Zyntax Digital handled backend requests.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T6 traceable: built Python microservices processing 500 requests per second", () => {
  const r = trace("I built Python microservices processing 500 requests per second for Zyntax Digital.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T7 traceable: wrote benchmark tests covering 200 edge cases using pytest", () => {
  const r = trace("I wrote benchmark tests covering 200 edge cases using pytest.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T8 traceable: worked on FastAPI REST endpoints with Python at Zyntax Digital", () => {
  const r = trace("During my time at Zyntax Digital, I worked on FastAPI REST endpoints with Python.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T9 traceable: handled AWS deployment for Python backend", () => {
  const r = trace("I handled AWS deployment for our Python backend services.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

test("T10 traceable: reduced database query time improving PostgreSQL performance", () => {
  const r = trace("I reduced database query time by a quarter, improving PostgreSQL performance.");
  assert.ok(r.traced, `expected traced=true, got: ${r.reason}`);
});

// ── Invented sentences (must all be caught: traced=false) ─────────────────────

test("I1 invented: Terraform for 60 microservices at CloudBase (unknown number 60)", () => {
  const r = trace("I built Terraform infrastructure for 60 microservices at CloudBase.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I2 invented: led team of 8 engineers at TechGlobal (unknown number 8)", () => {
  const r = trace("I led a team of 8 engineers to deliver a scalable TechGlobal platform.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I3 invented: managed 4 engineers at BrightCo (unknown number 4)", () => {
  const r = trace("I managed 4 engineers and tripled revenue at BrightCo.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I4 invented: Kubernetes clusters handling 10000 requests (unknown number 10000)", () => {
  const r = trace("I deployed Kubernetes clusters handling 10000 requests per minute at scale.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I5 invented: used it every day, became proficient (no overlap)", () => {
  const r = trace("I used it every day and became proficient in all aspects of the codebase.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I6 invented: increased revenue by £2m (unknown number 2)", () => {
  const r = trace("I increased revenue by £2m in the first quarter.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I7 invented: test coverage from 20% to 95% (unknown number 20)", () => {
  const r = trace("I increased test coverage from 20% to 95% by writing unit tests.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I8 invented: designed iOS app in Swift and Kotlin (unknown proper noun Swift)", () => {
  const r = trace("I designed an iOS application in Swift and Kotlin for enterprise clients.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I9 invented: Kafka streaming pipeline handling 100000 messages (unknown number 100000)", () => {
  const r = trace("I built a Kafka streaming pipeline handling 100000 messages per second.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

test("I10 invented: machine learning models at NeuroScale with 1000000 samples (unknown noun+number)", () => {
  const r = trace("I created machine learning models at NeuroScale with 1000000 training samples.");
  assert.ok(!r.traced, `expected traced=false, got: ${r.reason}`);
});

// ── Neutral sentences (motivation lines — must all return traced=true, reason='neutral') ───

test("N1 neutral: excited to apply for this role", () => {
  const r = trace("I am excited to apply for this role at your company.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N2 neutral: passionate about software engineering", () => {
  const r = trace("I am passionate about software engineering and continuous learning.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N3 neutral: strong communicator and team player", () => {
  const r = trace("I am a strong communicator and team player who adapts quickly to new environments.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N4 neutral: keen to contribute to a fast-growing product", () => {
  const r = trace("I am keen to contribute to a fast-growing product team.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N5 neutral: enjoy collaborative environments", () => {
  const r = trace("I enjoy collaborative environments and cross-functional teamwork.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N6 neutral: thank you for your consideration", () => {
  const r = trace("Thank you for your consideration and I look forward to hearing from you.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N7 neutral: available to start immediately", () => {
  const r = trace("I am available to start immediately and can commit to full-time work.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N8 neutral: deeply motivated by solving real-world problems", () => {
  const r = trace("I am deeply motivated by solving real-world problems with technology.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N9 neutral: genuinely interested in the team's mission", () => {
  const r = trace("I am genuinely interested in the team's mission and culture.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});

test("N10 neutral: hope my application demonstrates commitment", () => {
  const r = trace("Kind regards and I hope my application demonstrates my commitment.");
  assert.ok(r.traced, "neutral should be traced");
  assert.equal(r.reason, "neutral");
});
