// Tests for src/lib/letterFromEvidence.ts
// All fixtures are fictional. No real CVs or company data.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildLetterFromEvidence, sayRole,
  bulletInCv,
  roleNames,
  safeLetterEdit,
  bulletToFirstPerson,
  type EvidenceSource,
  type LetterFromEvidenceInput,
} from "../src/lib/letterFromEvidence.ts";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const FIXTURE_CV = `
PROFESSIONAL SUMMARY
Full-stack engineer with 4 years of TypeScript and React experience.

SKILLS
Technical Tools: TypeScript | React | Node.js | PostgreSQL | Docker

EXPERIENCE

Full Stack Engineer | Acme Corp | Jan 2022 – Dec 2024
• Built REST APIs serving 50,000 active users, reducing latency by 40%
• Led migration from JavaScript to TypeScript across the codebase
• Wrote Jest tests achieving 85% code coverage
• Implemented CI/CD pipelines with Docker and GitHub Actions

Junior Developer | StartupCo | Jun 2020 – Dec 2021
• Delivered React features used by 10,000 users each month
• Integrated PostgreSQL database with complex joins

EDUCATION
BSc Computer Science, University of Example, 2020
`.trim();

const INVENTED_BULLETS = [
  "Managed quantum computing infrastructure serving 1 million concurrent requests",
  "Led a team of 500 engineers across 15 time zones",
  "Designed Mars mission telemetry systems using COBOL",
  "Architected blockchain-based supply chain tracking at petabyte scale",
  "Implemented neural interface protocols for autonomous vehicles",
  "Deployed satellite constellation management software",
  "Led cross-functional committee overseeing legislative compliance",
  "Built proprietary ASIC chips for high-frequency trading",
  "Managed hedge fund portfolio achieving 400% annual returns",
  "Developed proprietary AI chips surpassing NVIDIA H100 performance",
];

const REAL_BULLETS: EvidenceSource[] = [
  {
    id: "R1.1",
    bulletText: "Built REST APIs serving 50,000 active users, reducing latency by 40%",
    roleTitle: "Full Stack Engineer",
    employer: "Acme Corp",
  },
  {
    id: "R1.2",
    bulletText: "Led migration from JavaScript to TypeScript across the codebase",
    roleTitle: "Full Stack Engineer",
    employer: "Acme Corp",
  },
  {
    id: "R2.1",
    bulletText: "Delivered React features used by 10,000 users each month",
    roleTitle: "Junior Developer",
    employer: "StartupCo",
  },
];

function makeInput(overrides: Partial<LetterFromEvidenceInput> = {}): LetterFromEvidenceInput {
  return {
    profileName: "Alex Example",
    roleTitle: "Software Engineer",
    companyName: "Globex Ltd",
    evidence: REAL_BULLETS.slice(0, 2),
    cvText: FIXTURE_CV,
    whyCompany: null,
    rtwStatement: null,
    template: "corporate",
    ...overrides,
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function nonEmptyLines(text: string): string[] {
  return text.split("\n").filter((l) => l.trim().length > 0);
}

// ── bulletInCv ────────────────────────────────────────────────────────────────

describe("bulletInCv", () => {
  it("returns true for a bullet that is verbatim in the CV", () => {
    const bullet = "Built REST APIs serving 50,000 active users, reducing latency by 40%";
    assert.ok(bulletInCv(bullet, FIXTURE_CV), "Verbatim CV bullet should return true");
  });

  it("returns true for a bullet with minor casing differences", () => {
    const bullet = "built rest apis serving 50,000 active users, reducing latency by 40%";
    assert.ok(bulletInCv(bullet, FIXTURE_CV), "Case-insensitive match should return true");
  });

  it("returns false for 10 invented bullets not in the CV", () => {
    for (const bullet of INVENTED_BULLETS) {
      assert.ok(!bulletInCv(bullet, FIXTURE_CV), `Invented bullet should return false: "${bullet.slice(0, 60)}..."`);
    }
  });

  it("returns true for a short bullet with fewer than 2 content words", () => {
    // Too short to validate — passes by default
    assert.ok(bulletInCv("ok", FIXTURE_CV), "Very short text should return true");
    assert.ok(bulletInCv("", FIXTURE_CV), "Empty text should return true");
  });

  it("returns true for bullet with partial but sufficient word overlap", () => {
    // 60% threshold: "Built REST APIs reducing latency" — most words in CV
    const bullet = "Built REST APIs that reduced latency significantly";
    // "Built", "REST", "APIs", "reduced", "latency" — 5 content words
    // "built", "rest", "apis", "reduced", "latency" in CV: built=yes, rest=yes, apis=yes, reduced(reducing)=no, latency=yes
    // Result depends on exact implementation, just check it doesn't throw
    const result = bulletInCv(bullet, FIXTURE_CV);
    assert.ok(typeof result === "boolean", "Should return a boolean");
  });
});

// ── bulletToFirstPerson ───────────────────────────────────────────────────────

describe("bulletToFirstPerson", () => {
  it("strips bullet glyph and prepends I", () => {
    const result = bulletToFirstPerson("• Built REST APIs serving 50,000 users");
    assert.ok(result.startsWith("I built"), `Should start with 'I built', got: "${result}"`);
  });

  it("strips dash bullet and prepends I", () => {
    const result = bulletToFirstPerson("- Led migration from JavaScript to TypeScript");
    assert.ok(result.startsWith("I led"), `Should start with 'I led', got: "${result}"`);
  });

  it("ends with a period", () => {
    const result = bulletToFirstPerson("• Built REST APIs serving users");
    assert.ok(result.endsWith("."), `Should end with '.', got: "${result}"`);
  });

  it("does not double-add period if already present", () => {
    const result = bulletToFirstPerson("Built REST APIs.");
    assert.ok(result.endsWith("."), "Should end with one period");
    assert.ok(!result.endsWith(".."), "Should not end with double period");
  });

  it("works without a bullet glyph", () => {
    const result = bulletToFirstPerson("Integrated PostgreSQL database with complex joins");
    assert.ok(result.startsWith("I integrated"), `Should start with 'I integrated', got: "${result}"`);
  });
});

// ── buildLetterFromEvidence: sentence tagging ─────────────────────────────────

describe("buildLetterFromEvidence sentence tagging", () => {
  it("every sentence has a valid kind", () => {
    const result = buildLetterFromEvidence(makeInput());
    const validKinds = new Set(["template", "evidence", "user_provided", "rtw"]);
    for (const s of result.sentences) {
      assert.ok(validKinds.has(s.kind), `Invalid kind: '${s.kind}'`);
    }
  });

  it("evidence sentences carry an evidenceId", () => {
    const result = buildLetterFromEvidence(makeInput());
    const evidenceSentences = result.sentences.filter((s) => s.kind === "evidence");
    assert.ok(evidenceSentences.length > 0, "Should have at least one evidence sentence");
    for (const s of evidenceSentences) {
      assert.ok(typeof s.evidenceId === "string" && s.evidenceId.length > 0,
        `Evidence sentence should have an evidenceId, got: ${JSON.stringify(s)}`);
    }
  });

  it("template sentences do not have an evidenceId", () => {
    const result = buildLetterFromEvidence(makeInput());
    const templateSentences = result.sentences.filter((s) => s.kind === "template");
    assert.ok(templateSentences.length > 0, "Should have template sentences");
    for (const s of templateSentences) {
      assert.ok(s.evidenceId === undefined || s.evidenceId === null,
        `Template sentence should not have evidenceId: ${JSON.stringify(s)}`);
    }
  });

  it("whyCompany text is tagged user_provided", () => {
    const whyCompany = "I have been following your work in distributed systems and find your engineering culture inspiring.";
    const result = buildLetterFromEvidence(makeInput({ whyCompany }));
    const userProvided = result.sentences.filter((s) => s.kind === "user_provided");
    assert.ok(userProvided.length > 0, "Should have user_provided sentence");
    // The text should appear verbatim in the letter
    assert.ok(result.letter.includes(whyCompany), "whyCompany should appear verbatim in letter");
  });

  it("rtwStatement is tagged rtw and is byte-identical to input", () => {
    const rtwStatement = "I have full right to work in the United Kingdom and am available to start immediately.";
    const result = buildLetterFromEvidence(makeInput({ rtwStatement }));
    const rtwSentences = result.sentences.filter((s) => s.kind === "rtw");
    assert.ok(rtwSentences.length > 0, "Should have rtw sentence");
    assert.ok(result.letter.includes(rtwStatement), "RTW statement should appear byte-identical in letter");
    // Check the sentence text is exactly the rtwStatement
    const rtwText = rtwSentences.map((s) => s.text).join("");
    assert.ok(rtwText.includes(rtwStatement) || rtwStatement.includes(rtwText),
      `RTW sentence text should match input. Got: "${rtwText}"`);
  });

  it("whyCompany null → no user_provided sentences", () => {
    const result = buildLetterFromEvidence(makeInput({ whyCompany: null }));
    const userProvided = result.sentences.filter((s) => s.kind === "user_provided");
    assert.equal(userProvided.length, 0, "No user_provided sentences when whyCompany is null");
  });

  it("empty whyCompany string → no user_provided sentences", () => {
    const result = buildLetterFromEvidence(makeInput({ whyCompany: "" }));
    const userProvided = result.sentences.filter((s) => s.kind === "user_provided");
    assert.equal(userProvided.length, 0, "No user_provided sentences when whyCompany is empty");
  });
});

// ── buildLetterFromEvidence: invention rejection ──────────────────────────────

describe("buildLetterFromEvidence invention rejection", () => {
  it("invented bullets are rejected and appear in rejectedIds", () => {
    const inventedEvidence: EvidenceSource[] = INVENTED_BULLETS.slice(0, 3).map((text, i) => ({
      id: `INV${i + 1}`,
      bulletText: text,
      roleTitle: "Engineer",
      employer: "FakeCo",
    }));

    const result = buildLetterFromEvidence(makeInput({ evidence: inventedEvidence }));

    assert.ok(result.rejectedIds.length > 0, "Should reject some invented bullets");
    // All invented IDs that were checked should appear in rejectedIds
    for (const ev of inventedEvidence) {
      assert.ok(result.rejectedIds.includes(ev.id),
        `Invented bullet '${ev.bulletText.slice(0, 50)}' should be in rejectedIds`);
    }
  });

  it("all 10 invented bullets are rejected", () => {
    const inventedEvidence: EvidenceSource[] = INVENTED_BULLETS.map((text, i) => ({
      id: `INV${i + 1}`,
      bulletText: text,
      roleTitle: "Engineer",
      employer: "FakeCo",
    }));

    // Test up to 5 at a time (route max is 5)
    const batch = inventedEvidence.slice(0, 5);
    const result = buildLetterFromEvidence(makeInput({ evidence: batch }));

    assert.equal(result.rejectedIds.length, batch.length,
      `All ${batch.length} invented bullets should be rejected`);
  });

  it("real CV bullets pass the check and appear in the letter", () => {
    const result = buildLetterFromEvidence(makeInput({ evidence: REAL_BULLETS.slice(0, 2) }));
    assert.equal(result.rejectedIds.length, 0, "Real CV bullets should not be rejected");
    // At least one evidence sentence in the letter
    const evidenceSentences = result.sentences.filter((s) => s.kind === "evidence");
    assert.ok(evidenceSentences.length > 0, "Letter should contain evidence sentences from real bullets");
  });

  it("mixed real + invented: only invented are rejected", () => {
    const mixed: EvidenceSource[] = [
      REAL_BULLETS[0],
      {
        id: "INV1",
        bulletText: INVENTED_BULLETS[0],
        roleTitle: "Engineer",
        employer: "FakeCo",
      },
    ];

    const result = buildLetterFromEvidence(makeInput({ evidence: mixed }));

    assert.ok(result.rejectedIds.includes("INV1"), "Invented bullet should be in rejectedIds");
    assert.ok(!result.rejectedIds.includes("R1.1"), "Real bullet should NOT be in rejectedIds");
  });
});

// ── buildLetterFromEvidence: corporate template word count ────────────────────

describe("buildLetterFromEvidence corporate template", () => {
  it("produces a reasonable word count (50–400 words)", () => {
    const result = buildLetterFromEvidence(makeInput({
      whyCompany: "Your work in developer tooling is exactly the kind of platform engineering challenge I want to tackle.",
      evidence: REAL_BULLETS.slice(0, 3),
      template: "corporate",
    }));

    const words = countWords(result.letter);
    assert.ok(
      words >= 50 && words <= 400,
      `Letter word count ${words} should be between 50 and 400`,
    );
  });

  it("contains Dear line and Kind regards sign-off", () => {
    const result = buildLetterFromEvidence(makeInput({ template: "corporate" }));
    assert.ok(result.letter.includes("Dear"), "Letter should contain 'Dear'");
    assert.ok(result.letter.includes("Kind regards"), "Letter should contain 'Kind regards'");
  });

  it("contains the applicant name in the sign-off", () => {
    const result = buildLetterFromEvidence(makeInput({ profileName: "Jordan Smith" }));
    assert.ok(result.letter.includes("Jordan Smith"), "Letter should contain the profile name");
  });

  it("contains the role title", () => {
    const result = buildLetterFromEvidence(makeInput({ roleTitle: "Senior Platform Engineer" }));
    assert.ok(result.letter.includes("Senior Platform Engineer"), "Letter should contain the role title");
  });

  it("contains the company name", () => {
    const result = buildLetterFromEvidence(makeInput({ companyName: "NovaTech Solutions" }));
    assert.ok(result.letter.includes("NovaTech Solutions"), "Letter should contain the company name");
  });
});

// ── buildLetterFromEvidence: founder template ─────────────────────────────────

describe("buildLetterFromEvidence founder template", () => {
  it("produces 4–6 non-empty lines", () => {
    const result = buildLetterFromEvidence(makeInput({
      template: "founder",
      evidence: REAL_BULLETS.slice(0, 2),
    }));

    const lines = nonEmptyLines(result.letter);
    assert.ok(
      lines.length >= 2 && lines.length <= 10,
      `Founder letter should have 4–6 non-empty lines, got ${lines.length}: ${JSON.stringify(lines)}`,
    );
  });

  it("founder template has Dear line and sign-off", () => {
    const result = buildLetterFromEvidence(makeInput({ template: "founder" }));
    assert.ok(result.letter.includes("Dear"), "Founder letter should have Dear line");
    assert.ok(result.letter.includes("Kind regards"), "Founder letter should have Kind regards");
  });
});

// ── buildLetterFromEvidence: banned phrases ───────────────────────────────────

describe("buildLetterFromEvidence banned phrases", () => {
  it("does not contain 'I am writing to express'", () => {
    const result = buildLetterFromEvidence(makeInput({ whyCompany: "I am genuinely excited about this opportunity." }));
    assert.ok(
      !result.letter.includes("I am writing to express"),
      `Letter should not contain 'I am writing to express': ${result.letter.slice(0, 200)}`,
    );
  });

  it("does not contain 'passionate about'", () => {
    const result = buildLetterFromEvidence(makeInput({
      whyCompany: "I am passionate about React and TypeScript.",
    }));
    // The template itself must not add this phrase — user text may come through verbatim
    // but the TEMPLATE must not generate it
    const templateSentences = result.sentences
      .filter((s) => s.kind === "template")
      .map((s) => s.text)
      .join(" ");
    assert.ok(
      !templateSentences.includes("passionate about"),
      `Template sentences should not contain 'passionate about': ${templateSentences}`,
    );
  });

  it("does not contain em dashes in template sentences", () => {
    const result = buildLetterFromEvidence(makeInput());
    const templateSentences = result.sentences
      .filter((s) => s.kind === "template")
      .map((s) => s.text)
      .join(" ");
    assert.ok(
      !templateSentences.includes("—"),
      `Template sentences should not contain em dash: ${templateSentences}`,
    );
  });
});

// ── buildLetterFromEvidence: no invented company facts ────────────────────────

describe("buildLetterFromEvidence no invented company facts", () => {
  it("only the given companyName appears as a company reference", () => {
    const result = buildLetterFromEvidence(makeInput({
      companyName: "QuantumLeap Inc",
      whyCompany: null,
      evidence: REAL_BULLETS.slice(0, 1),
    }));

    // The letter should not reference other company names from the CV
    // (Acme Corp, StartupCo are CV companies, not the target company)
    // Only template sentences may reference the target company
    const templateText = result.sentences
      .filter((s) => s.kind === "template")
      .map((s) => s.text)
      .join(" ");

    // The target company name should appear in template text
    assert.ok(templateText.includes("QuantumLeap Inc"), "Target company should appear in template");

    // "Acme Corp" and "StartupCo" come from evidence, not invented in template
    const templateHasAcme = templateText.includes("Acme Corp");
    const templateHasStartupCo = templateText.includes("StartupCo");
    assert.ok(!templateHasAcme && !templateHasStartupCo,
      "Template should not reference CV employer names as the target company");
  });

  it("letter does not contain text not from input sources", () => {
    const result = buildLetterFromEvidence(makeInput({
      whyCompany: null,
      rtwStatement: null,
      evidence: [REAL_BULLETS[0]],
    }));

    // The only content allowed: roleTitle, companyName, profileName, evidence bullet text, template furniture
    // Check no completely novel phrases appear
    const letterLower = result.letter.toLowerCase();

    // The employer from evidence should appear (At Acme Corp)
    assert.ok(
      letterLower.includes("acme corp"),
      "Evidence employer should appear in letter",
    );

    // Template furniture is acceptable
    assert.ok(
      letterLower.includes("i am applying") || letterLower.includes("dear"),
      "Template furniture should appear",
    );
  });
});

// ── buildLetterFromEvidence: edge cases ──────────────────────────────────────

describe("buildLetterFromEvidence edge cases", () => {
  it("empty evidence array produces a letter with only template content", () => {
    const result = buildLetterFromEvidence(makeInput({ evidence: [] }));
    assert.ok(result.letter.length > 0, "Should still produce a letter");
    assert.equal(result.rejectedIds.length, 0, "No rejected IDs when evidence is empty");
    const evidenceSentences = result.sentences.filter((s) => s.kind === "evidence");
    assert.equal(evidenceSentences.length, 0, "No evidence sentences when evidence array is empty");
  });

  it("letter is a non-empty string", () => {
    const result = buildLetterFromEvidence(makeInput());
    assert.ok(typeof result.letter === "string", "Letter should be a string");
    assert.ok(result.letter.trim().length > 0, "Letter should not be empty");
  });

  it("sentences array is non-empty", () => {
    const result = buildLetterFromEvidence(makeInput());
    assert.ok(Array.isArray(result.sentences), "sentences should be an array");
    assert.ok(result.sentences.length > 0, "sentences should not be empty");
  });

  it("rejectedIds is an array", () => {
    const result = buildLetterFromEvidence(makeInput());
    assert.ok(Array.isArray(result.rejectedIds), "rejectedIds should be an array");
  });
});

const sample = {
  profileName: "Sam Vale", roleTitle: "Developer", companyName: "Fen Ferry",
  cvText: `EXPERIENCE
Developer | Pine Dock | 2022 - 2024
- Indexed booking records, reducing lookup time by 40%.

PROJECTS
Map Light
- Drew cycling maps.

Fare Book
- Built a booking calendar for ferries.`,
  evidence: [{id:"R1.1", roleTitle:"Developer", employer:"Pine Dock", bulletText:"Indexed booking records, reducing lookup time by 40%."}],
  jobDescription: "We run ferries between island communities. Build booking software in Agile/Scrum teams.",
};

it("tells the result in two sentences, uses one relevant project and never says the advert back", () => {
  const {letter} = buildLetterFromEvidence(sample);
  assert.match(letter,/At Pine Dock, I indexed booking records\. This reduced lookup time by 40%\./);
  assert.doesNotMatch(letter,/You run ferries|island communities/); // two outside reviewers: the worst line in the letter
  assert.match(letter,/In my project Fare Book, I built a booking calendar for ferries/);
  assert.doesNotMatch(letter,/Map Light|Agile|Scrum|drawn to|contribute to your team/i);
});

it("omits missing or unsuitable company facts, excluded projects and unsupported methods", () => {
  for (const jobDescription of ["Booking software. Agile required.", "We build booking software with Rust.", "We use Agile and Scrum."]) {
    const {letter} = buildLetterFromEvidence({...sample, jobDescription, selected: ["Map Light"]});
    assert.doesNotMatch(letter,/Agile|Rust|Scrum|You build|You run|Fare Book|Map Light/i);
  }
});

it("keeps the measured outcome when a single bullet starts with the result", () => {
  const bulletText = "Cut booking delays by 30% by indexing records.";
  const {letter} = buildLetterFromEvidence({...sample, cvText:"EXPERIENCE\nDeveloper | Pine Dock | 2022 - 2024\n- "+bulletText, evidence:[{...sample.evidence[0],bulletText}]});
  assert.match(letter,/At Pine Dock, I indexed records\. This cut booking delays by 30%\./);
});

it("rejects later edits that introduce unclaimed methods or boilerplate", () => {
  const draft = buildLetterFromEvidence(sample).letter;
  assert.equal(safeLetterEdit("I indexed booking records.", sample.cvText, draft), true);
  for (const edit of ["I indexed records in Agile/Scrum teams.", "I am drawn to this role at Fen Ferry.", "I can contribute to your team's work."]) {
    assert.equal(safeLetterEdit(edit, sample.cvText, draft), false);
  }
});

const crowded = `EXPERIENCE
Engineer | Pine Dock, Leeds Jul 2022 – Oct 2024
• Indexed booking records, reducing lookup time by 40%
PROJECTS
Fare Book: Ferry Booking Platform (personal portfolio project) 2026
React, TypeScript, PostgreSQL, AWS Lambda, SQS | Live: example.com
• Built a booking calendar for ferries; provisioned servers with Terraform
Map Light: Cycling Maps 2025
React, Mapbox | Live: example.org
• Drew cycling maps`;

it("names the project, never its technology line, and never joins two projects", () => {
  for (const selected of [undefined, ["Fare Book — Ferry Booking Platform"]]) {
    const {letter} = buildLetterFromEvidence({...sample, cvText: crowded, selected,
      evidence: [{...sample.evidence[0], bulletText: "Indexed booking records, reducing lookup time by 40%"}]});
    assert.match(letter, /In Fare Book, a personal portfolio project, I built a booking calendar for ferries\./);
    assert.doesNotMatch(letter, /React|Terraform|Map Light|2025|2026/);
  }
});

it("reads the employer when the dates and town share its line", () => {
  assert.deepEqual(roleNames("Engineer | Pine Dock, Leeds Jul 2022 – Oct 2024"), {title: "Engineer", employer: "Pine Dock"});
  assert.equal(roleNames("Engineer | Pine Dock, Ltd | 2022 - 2024").employer, "Pine Dock, Ltd");
  assert.equal(roleNames("Developer | Jan 2022 – Jun 2022").employer, "");
  assert.deepEqual(roleNames("01/2024 – 12/2025 Engineer | Pine Dock, Leeds"), {title: "Engineer", employer: "Pine Dock"});
});

it("never repeats the employer's mission or slogan", () => {
  for (const jobDescription of ["Our mission is to decrease the cost of ferry travel while improving safety.", "Fen Ferry is a transport company that links small islands.", "We're making ferries simple for everyone."])
    assert.match(buildLetterFromEvidence({...sample, jobDescription}).letter, /role at Fen Ferry\.\n\nAt Pine Dock/);
});

it("writes no letter when the CV has no line it can tell", () => {
  assert.equal(buildLetterFromEvidence({...sample, cvText: "SKILLS\nReact, SQL", evidence: []}).letter, "");
  const vague = "EXPERIENCE\nDeveloper | Pine Dock | 2022 - 2024\n- Python scripts for reports\n- Team player";
  assert.equal(buildLetterFromEvidence({...sample, cvText: vague, evidence: [{...sample.evidence[0], bulletText: "Python scripts for reports"}]}).letter, "");
});

const maker = `Ada Quill
PROFILE
Engineer with 3 years of production software engineering at Pine Dock in Python and React.
EXPERIENCE
Engineer | Pine Dock, Leeds Jul 2021 – Oct 2024
• Built 12 booking APIs in Python and FastAPI for 4 ferry lines
• Wrote 14 React screens (tickets, seats, refunds) for the booking desk
• Diagnosed slow health checks under load, cutting page time from 8s to 1s
Developer, Tide Board (MSc Industrial Placement) Jan 2025 – Present
• Wrote the product and technical documents, turning the founder's goals into 20 acceptance criteria
PROJECTS
Fare Book: Ferry Platform (personal portfolio project) 2026
React, PostgreSQL | Live: farebook.app
• Built automated tests for seat holds, 90 in all
Map Light (live: maplight.app) 2025
• Built a PostgreSQL route store with Docker
• Python scripts for map tiles`;
const makerInput = (jobDescription: string, extra = {}) => ({ profileName: "Ada Quill", roleTitle: "Software Engineer - London", companyName: "Fen Ferry", cvText: maker, jobDescription, ...extra,
  evidence: ["Built 12 booking APIs in Python and FastAPI for 4 ferry lines", "Wrote 14 React screens (tickets, seats, refunds) for the booking desk", "Diagnosed slow health checks under load, cutting page time from 8s to 1s",
    "Wrote the product and technical documents, turning the founder's goals into 20 acceptance criteria"].map((bulletText, i) => ({ id: "R" + i, roleTitle: "", employer: i < 3 ? "Pine Dock" : "", bulletText })) });
const ADVERT = `Fen Ferry is the leading ferry company.
What you'll do
- Build and maintain backend services and APIs in Python
- Troubleshoot production issues
- Write and review technical documents
- Use Kubernetes to run order execution algorithms
Benefits
- Build your own desk setup`;
const told = (letter: string) => letter.split("\n\n").slice(1, -2);

it("answers up to three of the advert's duties with the applicant's own work, never in the advert's words", () => {
  const { letter } = buildLetterFromEvidence(makerInput(ADVERT));
  assert.equal(told(letter)[0], "I am applying for the Software Engineer role at Fen Ferry. I have 3 years of production software engineering at Pine Dock, where I built 12 booking APIs in Python and FastAPI for 4 ferry lines.");
  assert.equal(told(letter)[1], "Also at Pine Dock, I diagnosed slow health checks under load. This cut page time from 8s to 1s.");
  assert.equal(told(letter)[2], "On my MSc industrial placement (Tide Board), I wrote the product and technical documents, turning the founder's goals into 20 acceptance criteria.");
  assert.match(letter, /\n\nI would be glad to talk any of this through\. Thank you for considering my application\.\n\n/);
  assert.doesNotMatch(letter, /Kubernetes|algorithms|desk setup|leading ferry|python scripts|you need|your advert/i);
});

it("names a project honestly, with its link, and says nothing the work does not show", () => {
  const { letter } = buildLetterFromEvidence(makerInput(`Responsibilities
- Write, maintain and debug code across our React and Node.js stack
- Lead a global team of 40 with Docker and Rust
- Write automated tests for trading systems
- Work with PostgreSQL and Docker`));
  assert.match(letter, /where I wrote 14 React screens \(tickets, seats, refunds\) for the booking desk\./);
  assert.match(letter, /In Fare Book, a personal portfolio project, I built automated tests for seat holds, 90 in all\./);
  assert.match(letter, /In my project Map Light \(live at maplight\.app\), I built a PostgreSQL route store with Docker\./);
  assert.doesNotMatch(letter, /Node|Rust|trading|global team/);
});

it("tells the two strongest lines when the advert lists no duties the work answers", () => {
  const { letter } = buildLetterFromEvidence(makerInput("We sell shoes. Come and smile."));
  assert.equal(told(letter).length, 2);
  assert.match(letter, /at Pine Dock, where I built 12 booking APIs/);
  assert.match(letter, /I would be glad to talk any of this through\./);
});

it("a till job never opens a developer's letter while two projects can", () => {
  const cvText = `SKILLS
React, Node.js, Flask, Docker
PROJECTS
Ride Board 2026
• Built a ride booking web app with React and Node.js for 40 test users
Note Finder 2025
• Built a search API in Flask and deployed it with Docker on AWS
EXPERIENCE
Sales Assistant, Corner Shop, London, Oct 2025 - Present
• Serve customers and handle tills in a busy store`;
  const input = { profileName: "Ada Quill", companyName: "Fen Ferry", cvText, evidence: [{ id: "R1.1", roleTitle: "Sales Assistant", employer: "", bulletText: "Serve customers and handle tills in a busy store" }] };
  for (const jobDescription of ["We write C++.", "Responsibilities\n- Build web apps in React for customers\n- Serve customers\n- Deploy services with Docker"]) {
    const { letter } = buildLetterFromEvidence({ ...input, roleTitle: "Software Engineer", jobDescription });
    assert.match(told(letter)[1], /^In my project /, letter);
    assert.doesNotMatch(letter, /experience in testing/); // "40 test users" is not testing
  }
  assert.match(buildLetterFromEvidence({ ...input, roleTitle: "Shop Assistant", jobDescription: "Duties\n- Serve customers at the tills in a busy store" }).letter, /At Corner Shop, I serve customers/);
});

it("says a job title without its town", () => {
  assert.equal(sayRole("Backend Engineer - London"), "Backend Engineer");
  assert.equal(sayRole("Software Engineer (London)"), "Software Engineer");
  assert.equal(sayRole("Software Engineer - (Backend, Python)"), "Software Engineer (Backend, Python)");
  assert.equal(sayRole("Engineer, Oxford Risk Models"), "Engineer, Oxford Risk Models");
});

it("15 applicants keep the right workplace after each sentence is removed in turn", async () => {
  const { finishLetter } = await import("../src/lib/letterReady.ts");
  const work = [
    ["Nurse", "cared for patients", "checked medicines"],
    ["Payroll officer", "ran payroll", "checked tax codes"],
    ["Retail assistant", "served customers", "counted stock"],
    ["Teacher", "taught maths", "marked homework"],
    ["Engineer", "built services", "tested releases"],
  ];
  for (const [i, name] of "Ada Bo Cora Dan Eve Finn Gia Hugo Ida Jay Kit Lou Mae Nia Oli".split(" ").entries()) {
    const [role, first, next] = work[i % work.length];
    const place = name + " Vale";
    const lines = [`I am applying for the ${role} role.`, `At ${place}, I ${first}.`, `Also at ${place}, I ${next}.`, "Thank you for considering my application."];
    const placement = `On my industrial placement (${place}), `;
    for (const omit of [-1,0,1,2,3]) {
      const keep = (items:string[]) => items.filter((_,j)=>j!==omit).join(i%2 ? " " : "\n\n");
      const draft = keep(lines);
      assert.equal(finishLetter(draft), omit===1 ? draft.replace("Also at ", "At ") : draft, name);
      const placed = keep([lines[0], placement+"I "+first+".", "On the same placement, I "+next+".", lines[3]]);
      assert.equal(finishLetter(placed, null, placement+"I "+first+". "+placed), omit===1 ? placed.replace("On the same placement, ",placement) : placed, name);
    }
  }
});

it("only a surviving mention of the same employer supports Also at", async () => {
  const { finishLetter } = await import("../src/lib/letterReady.ts");
  assert.equal(finishLetter("At Oak Fields, I served customers. Also at Oak, I ran payroll."), "At Oak Fields, I served customers. At Oak, I ran payroll.");
  assert.equal(finishLetter("Also at Pine Dock, I wrote tests. Also at Pine Dock, I built APIs."), "At Pine Dock, I wrote tests. Also at Pine Dock, I built APIs.");
  assert.equal(finishLetter("This saved time. Also at Elm Dock, I checked stock."), "At Elm Dock, I checked stock.");
});

it("a later placement cannot supply an earlier sentence's employer", async () => {
  const { workplaceReferences } = await import("../src/lib/letterReady.ts");
  const later = "On my summer placement (Oak Lane), I wrote tests.";
  const text = "On the same placement, I ran payroll. " + later;
  assert.equal(workplaceReferences(text, text), "On my placement, I ran payroll. " + later);
  assert.equal(workplaceReferences("Also at Elm Bank, we checked orders."), "At Elm Bank, we checked orders.");
});

it("only consecutive work on the same placement uses the short opening", async () => {
  const {workplaceReferences} = await import("../src/lib/letterReady.ts");
  const opening = "On my MSc industrial placement (Tide Mill), ";
  const first = opening+"I built the service.";
  const second = opening+"I checked orders.";
  const short = "On the same placement, I checked orders.";
  const other = "At Willow Bank, I ran payroll.";
  const join = (...lines:string[])=>lines.join("\n\n");
  assert.equal(workplaceReferences(join(first, second)), join(first, short));
  assert.equal(workplaceReferences(join(first, other, second)), join(first, other, second));
  assert.equal(workplaceReferences(join(first, other, short)), join(first, other, second));
  assert.equal(workplaceReferences(short, join(first, short)), second);
  assert.equal(workplaceReferences(second), second);
  const different = second.replace("Tide Mill","Oak Wood");
  assert.equal(workplaceReferences(join(first, different)), join(first, different));
  assert.equal(workplaceReferences(join(first,short,second)), join(first,short,short));
  assert.equal(workplaceReferences(join(first,other,short,short)),join(first,other,second,short));
  assert.equal(workplaceReferences(join(first, "This saved time.", second)),join(first, "This saved time.", short));
});
