import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyRetired, applyRetiredToBullets, applyRetiredToProfile, findRetired, formatRetiredClaims, mergeReports, normalizeRetiredClaims, parseRetiredClaims, retiredBlockMessage,
  MAX_RETIRED_CLAIMS,
} from "../src/lib/retiredClaims.ts";
import { fixAreasCount } from "../src/lib/letterLint.ts";
import { normalizePreferences } from "../src/lib/preferences.ts";

const RULES = parseRetiredClaims(`idempotent Payments => Payments
sharded platform architecture
exactly once => idempotently
Lead Engineer (Placement) => Research Assistant, Web (Acme Tool)`);

test("a list reads one rule a line, with or without a replacement", () => {
  assert.deepEqual(parseRetiredClaims("foo bar\nbaz qux => quux\n→ nothing\n\nx\nFOO BAR"), [
    { phrase: "foo bar", replacement: null },
    { phrase: "baz qux", replacement: "quux" },
  ]);
  assert.equal(parseRetiredClaims(5).length, 0);
  assert.equal(parseRetiredClaims(Array.from({ length: MAX_RETIRED_CLAIMS + 9 }, (_, i) => `phrase number ${i}`).join("\n")).length, MAX_RETIRED_CLAIMS);
});

test("the list round-trips, and a stored value is re-bounded on read", () => {
  assert.deepEqual(parseRetiredClaims(formatRetiredClaims(RULES)), RULES);
  assert.deepEqual(normalizeRetiredClaims(RULES), RULES);
  assert.deepEqual(normalizeRetiredClaims("nope"), []);
  assert.deepEqual(normalizeRetiredClaims([{ phrase: 5 }, null, { phrase: "ok phrase", replacement: 7 }]), [{ phrase: "ok phrase", replacement: null }]);
});

test("preferences keep the list through a read and a save", () => {
  assert.deepEqual(normalizePreferences({ retiredClaims: RULES }).retiredClaims, RULES);
  assert.deepEqual(normalizePreferences({}).retiredClaims, []);
});

test("matching ignores case, hyphens against spaces, and bold between words, never part of a word", () => {
  assert.deepEqual(findRetired("Built IDEMPOTENT payments here.", RULES), ["idempotent Payments"]);
  assert.deepEqual(findRetired("Handled each one exactly-once.", RULES), ["exactly once"]);
  assert.deepEqual(findRetired("Handled **exactly** once.", RULES), ["exactly once"]);
  assert.deepEqual(findRetired("Inexactly oncely worded.", RULES), []);
  assert.deepEqual(findRetired("", RULES), []);
});

test("a replacement keeps the rest of the sentence and the case of its start", () => {
  const r = applyRetired("Rate limiting, and idempotent Payments processing. Idempotent payments too.", RULES);
  assert.equal(r.text, "Rate limiting, and Payments processing. Payments too.");
  assert.deepEqual(r.report.replaced, [{ from: "idempotent Payments", to: "Payments" }]);
  assert.equal(findRetired(r.text, RULES).length, 0);
});

test("the rewrite reads on the sentence it was asked for", () => {
  const r = applyRetired("Used idempotent workers, processing each event exactly once under duplicate delivery", RULES);
  assert.equal(r.text, "Used idempotent workers, processing each event idempotently under duplicate delivery");
});

test("a job title stays in its header even with an explicit replacement, and education stays untouched", () => {
  const experience = "Lead Engineer (Placement) | Acme University | Jun 2026 – Present\n• Built it\nMSc Computing (with Placement) | Acme University | 2025";
  const r = applyRetired(experience, RULES);
  assert.equal(r.text, experience);
  assert.deepEqual(r.report.replaced, []);
  assert.deepEqual(findRetired(r.text, RULES), ["Lead Engineer (Placement)"]);
});

test("with no replacement: the sentence goes, the bullet goes when nothing else is in it", () => {
  const r = applyRetired("Built a sharded platform architecture. Shipped it in June.\n• Designed a sharded platform architecture\n• Kept this one", RULES);
  assert.equal(r.text, "Shipped it in June.\n• Kept this one");
  assert.deepEqual(r.report.removed, ["sharded platform architecture"]);
});

test("a skills line loses the item, not the line; a sentence with a colon is not a list", () => {
  assert.equal(applyRetired("Technical Tools: Python, sharded platform architecture, Docker", RULES).text, "Technical Tools: Python, Docker");
  assert.equal(applyRetired("Skills: Python | sharded platform architecture | Docker", RULES).text, "Skills: Python | Docker");
  assert.equal(applyRetired("Note: I built a sharded platform architecture, and more.", RULES).text, "");
});

test("a job header is never deleted: the check reports it for the user", () => {
  const header = "Architect of sharded platform architecture | Acme | 2025";
  const r = applyRetired(header, RULES);
  assert.equal(r.text, header);
  assert.deepEqual(findRetired(r.text, RULES), ["sharded platform architecture"]);
  const marker = "@@JOB@@Sharded platform architecture lead@@2025";
  assert.equal(applyRetired(marker, RULES).text, marker);
});

test("the built-in phrases hold for everyone, with no list at all", () => {
  assert.deepEqual(findRetired("Microservices: listed in my functional competencies", []), ["listed in my functional competencies"]);
  const letter = "Here is why:\n1. Python: three years of it.\n2. Microservices: listed in my functional competencies\nThanks.";
  assert.equal(applyRetired(letter, []).text, "Here is why:\n1. Python: three years of it.\nThanks.");
  assert.equal(applyRetired("Here, these are the one areas where I help:", []).text, "Here, this is the one area where I help:");
  assert.equal(applyRetired("One of the one areas", []).text, "One of the one area");
});

test("the letter's count never prints the one areas: the root of it", () => {
  const letter = "Having read it, these are the four areas where I can add value from the start:\n\n1. Python: built a service.\n\nKind regards,";
  const r = fixAreasCount(letter);
  assert.match(r.text, /this is the one area where I can add value from the start:/);
  assert.deepEqual(findRetired(r.text, []), []);
  const two = fixAreasCount("These are the four areas:\n\n1. One thing.\n2. Another thing.\n");
  assert.match(two.text, /These are the two areas:/);
});

test("a list keeps brackets and separators, and an unlabelled list loses one item", () => {
  assert.equal(applyRetired("Tools: AWS (Lambda, S3), sharded platform architecture, Docker", RULES).text, "Tools: AWS (Lambda, S3), Docker");
  assert.equal(applyRetired("Tools: AWS, Docker | sharded platform architecture | Redis", RULES).text, "Tools: AWS, Docker | Redis");
  assert.equal(applyRetired("React, sharded platform architecture, Docker", RULES).text, "React, Docker");
  assert.equal(applyRetired("• React, sharded platform architecture, Docker", RULES).text, "• React, Docker");
});

test("a phrase never matches across a line, and curly quotes and dashes count", () => {
  const rules = parseRetiredClaims("event driven\nmy team's platform");
  assert.deepEqual(findRetired("- event\n- driven", rules), []);
  assert.deepEqual(findRetired("An event–driven system", rules), ["event driven"]);
  assert.deepEqual(findRetired("my team’s platform", rules), ["my team's platform"]);
});

test("a replacement holding its own phrase settles instead of holding for ever", () => {
  const rules = parseRetiredClaims("React => React.js\nGo");
  assert.equal(rules.length, 2, "two letters is a phrase");
  const once = applyRetired("Built with React and Vue", rules).text;
  assert.equal(once, "Built with React.js and Vue");
  assert.equal(applyRetired(once, rules).text, once, "running it again changes nothing");
  assert.deepEqual(findRetired(once, rules), []);
});

test("what the preview cannot edit is fixed, and addresses and names are left alone", () => {
  const profile = {
    name: "Sharded Platform Architecture Ltd",
    email: "alex@example.com",
    tagline: "Engineer | exactly once",
    education: [{ degree: "MSc", note: "Built a sharded platform architecture." }],
    certifications: ["Kept", "sharded platform architecture"],
    projects: [{ name: "Sharded platform architecture", tech: "React, sharded platform architecture, Docker" }],
  };
  const out = applyRetiredToProfile(profile, RULES);
  assert.equal(out.name, profile.name);
  assert.equal(out.tagline, "Engineer | idempotently");
  assert.equal(out.education[0].note, "");
  assert.deepEqual(out.certifications, ["Kept"]);
  assert.equal(out.projects[0].name, "Sharded platform architecture", "the check holds a name, which the user can edit");
  assert.equal(out.projects[0].tech, "React, Docker");
});

test("project bullets: replaced, or gone when nothing is left; other values untouched", () => {
  const r = applyRetiredToBullets({ "0": ["Built idempotent Payments flows", "Designed a sharded platform architecture", "Kept"], "1": "not a list" }, RULES);
  assert.deepEqual(r.projects, { "0": ["Built Payments flows", "Kept"], "1": "not a list" });
  assert.deepEqual(applyRetiredToBullets(null, RULES).projects, {});
});

test("reports merge without repeats, and the message names what is held", () => {
  const merged = mergeReports({ replaced: [{ from: "a", to: "b" }], removed: ["c"] }, { replaced: [{ from: "a", to: "b" }], removed: ["c", "d"] });
  assert.deepEqual(merged, { replaced: [{ from: "a", to: "b" }], removed: ["c", "d"] });
  assert.match(retiredBlockMessage(["sharded platform architecture"]), /"sharded platform architecture"/);
});

import { finishWording } from "../src/lib/retiredClaims.ts";

test("finished wording keeps surrounding evidence and removes a literal trailing plus in every section", () => {
  const rules = parseRetiredClaims("Available immediately\nProduct+");
  const output = finishWording({
    headline: "Engineer | AVAILABLE immediately",
    summary: "Available immediately. Built APIs with Product+ and Python.",
    experience: "• Cut latency 30% using PRODUCT+ and SQL.\n• Built Productive tools.",
    skills: "Languages: Python, Product+, C++",
    projects: {0: ["Used Product+ and Docker to test APIs.", "Product+"]},
    coverLetter: "Dear team,\nI built APIs using Product+. Available immediately.\nRegards"
  },rules);
  assert.equal(output.headline, "Engineer");
  assert.equal(output.summary, "Built APIs with Python.");
  assert.equal(output.experience, "• Cut latency 30% using SQL.\n• Built Productive tools.");
  assert.equal(output.skills, "Languages: Python, C++");
  assert.deepEqual(output.projects, {0:["Used Product+ and Docker to test APIs."]});
  assert.equal(output.coverLetter, "Dear team,\nI built APIs.\nRegards");
  assert.deepEqual(output.retiredClaims.removed.sort(), ["Available immediately","Product+"]);
  assert.deepEqual(output.retiredClaims.remaining, ["Product+"]);
});

test("a final pass honours user replacements, preserves unrelated text and protects headers", () => {
  const output = finishWording({experience:"Engineer Product+ | Acme | 2025\n• Built JavaScript tools with Java.",
    summary:"C++ developer", skills:"SQL, Product+"},parseRetiredClaims("Product+\nJava => Kotlin"));
  assert.equal(output.experience,"Engineer Product+ | Acme | 2025\n• Built JavaScript tools with Kotlin.");
  assert.equal(output.summary,"C++ developer");
  assert.equal(output.skills,"SQL");
});

test("omitting availability leaves no empty sentence, bullet or stranded introduction", () => {
  const out = finishWording({summary:"I am available immediately. I build APIs.",
    experience:"• Available immediately.\n• Shipped APIs. Available immediately.",
    coverLetter:"I build APIs. I am available immediately."},parseRetiredClaims("Available immediately"));
  assert.equal(out.summary,"I build APIs.");
  assert.equal(out.experience,"• Shipped APIs.");
  assert.equal(out.coverLetter,"I build APIs.");
});
const excluded = "AssetGuard+\nAssetGuard\nAvailable immediately\nJava";
type Example = [field: "experience" | "summary" | "coverLetter" | "skills" | "headline", before: string, after: string | null, rules?: string];
// null means keep the original and block download until the user edits it.
const examples: Example[] = [
  ["experience", "• Cut deployment time by 40% on AssetGuard+ using Docker.", "• Cut deployment time by 40% using Docker."],
  ["experience", "• Led AssetGuard+ and cut downtime by 15%.", null],
  ["experience", "• Worked on AssetGuard for two years.", "• Worked for two years."],
  ["experience", "• Reduced AssetGuard's query time by 30%.", null],
  ["coverLetter", "At AssetGuard+ I cut defects by 20%.", "I cut defects by 20%."],
  ["summary", "My work on AssetGuard cut query time.", "My work cut query time."],
  ["summary", "I am based in London. Available immediately for hybrid roles in London.", "I am based in London."],
  ["coverLetter", "I can start as I am available immediately.", "I can start."],
  ["summary", "I build JavaScript and Java apps.", null],
  ["skills", "Products: AssetGuard+", ""],
  ["experience", "Engineer | AssetGuard+ | 2022 – Present", null],
  ["summary", "AssetGuard+ reduced latency by 30%.", null],
  ["experience", "• Built AssetGuard for 12 teams.", null],
  ["experience", "• Built AssetGuard for 12 teams.", "• Built the dashboard for 12 teams.", "AssetGuard => the dashboard"],
  ["skills", "Tools: JavaScript, JAVA, Go", "Tools: JavaScript, Go"],
  ["headline", "Backend engineer | AVAILABLE IMMEDIATELY", "Backend engineer"],
  ["coverLetter", "I improved AssetGuard+’s test suite.", null],
  ["experience", "• Maintained AssetGuard+ for 3 years.", null, "Maintained AssetGuard+ for 3 years"],
  ["experience", "Java Developer | Acme | 2023 – 2025", null, "Java => Kotlin\n2023 => 2024"],
  ["summary", "I write Python. Available immediately.", "I write Python."],
];

for (const [field, before, after, custom] of examples) {
  test("own wording — " + before, () => {
    const rules = parseRetiredClaims(custom ?? excluded);
    const result = finishWording({[field]: before}, rules);
    assert.equal(result[field], after ?? before);
    const remaining = findRetired(result[field], rules);
    assert.deepEqual(result.retiredClaims.remaining, remaining);
    assert.equal(remaining.length > 0, after === null);
    if (after === null) {
      assert.match(retiredBlockMessage(remaining), /Edit it in the preview/);
      assert.deepEqual(result.retiredClaims.removed, []);
      assert.deepEqual(result.retiredClaims.replaced, []);
    } else {
      assert.ok(result.retiredClaims.locations.length);
    }
    assert.equal(finishWording({[field]:result[field]}, rules)[field], result[field]);
  });
}

test("project bullets keep numbers and unsafe objects, including mixed case and a trailing plus", () => {
  const lines = ["Designed ASSETGUARD+ for 3 teams.", "AssetGuard+ cut costs by 50%.", "Cut costs by 15% on AssetGuard+."];
  const out = finishWording({projects: {0: lines}}, parseRetiredClaims(excluded));
  assert.deepEqual(out.projects[0], [lines[0], lines[1], "Cut costs by 15%."]);
  assert.ok(out.retiredClaims.remaining.includes("AssetGuard+"));
});

test("headers cannot be replaced, including separate title, employer and date lines", () => {
  const rules = parseRetiredClaims("Engineer => Developer\nAssetGuard+ => Other\n2023 => 2024");
  for (const experience of ["Engineer — AssetGuard+\t2023 – Present", "Engineer\nAssetGuard+\n2023 – Present\n• Built services.",
    "@@JOB@@Engineer | AssetGuard+ | 2023", "Engineer | AssetGuard+"]) {
    const out = finishWording({experience},rules);
    assert.equal(out.experience,experience);
    assert.ok(out.retiredClaims.remaining.length);
  }
});

test("the preview profile cannot silently drop a blocked headline or rewrite a date", () => {
  const rules = parseRetiredClaims("Java\n2024 => 2026");
  const profile = {tagline:"Java engineer", education:[{dates:"2024"}]};
  assert.deepEqual(applyRetiredToProfile(profile, rules), profile);
});

test("download guard returns 422 for retained wording in headers, headlines and letters", async () => {
  const {cvBodyText, retiredRefusal} = await import("../src/lib/documentGuard.ts");
  const rules = parseRetiredClaims(excluded);
  for (const text of [
    cvBodyText({experience:"Engineer | AssetGuard+ | 2024"}),
    cvBodyText({profile:{tagline:"Java engineer"}}),
    "I developed AssetGuard+.",
  ]) {
    const response = retiredRefusal(text, rules);
    assert.equal(response?.status,422);
    assert.equal((await response!.json()).errorType,"retired_claim");
  }
  assert.equal(retiredRefusal("I build JavaScript apps.",rules),null);
});

test("an experience header with a bullet marker is still immutable", () => {
  const experience = "• Engineer | AssetGuard+ | 2023 – 2024";
  const out = finishWording({experience},parseRetiredClaims("AssetGuard+ => Team"));
  assert.equal(out.experience,experience);
  assert.ok(out.retiredClaims.remaining.length);
});

test("a short replacement cannot cut into a longer, unreplaced product name", () => {
  const out = finishWording({summary:"AssetGuard+ reduced costs."},parseRetiredClaims("AssetGuard+\nAssetGuard => Team"));
  assert.equal(out.summary, "AssetGuard+ reduced costs.");
  assert.ok(out.retiredClaims.remaining.length);
});

test("Smart Match keeps the other tool and employer in generated evidence", () => {
  const out = finishWording({summary:"I build software with Product+ and Go.",
    coverLetter:"At Acme, I built APIs using Product+ and Go."},parseRetiredClaims("Product+"));
  assert.equal(out.summary,"I build software with Go.");
  assert.equal(out.coverLetter,"At Acme, I built APIs using Go.");
});

import { availabilityCvSentence } from "../src/lib/rightToWorkText.ts";
test("the actual eligibility closing sentence honours the saved exclusion", () => {
  for (const canWorkFullTime of ["yes","no"] as const) {
    const line = availabilityCvSentence({availability:{status:"now",from:null},canWorkFullTime,
      rightToWork:{status:"unknown",countries:[],permissionEnds:null}});
    const rules = parseRetiredClaims("Available immediately");
    const out = finishWording({summary:"Built APIs.\n"+line},rules);
    assert.equal(out.summary,"Built APIs.");
    assert.deepEqual(out.retiredClaims.remaining,[]);
  }
});
test("project headings are checked after attaching labels without editing personal names or links", async () => {
  const { documentProjects } = await import("../src/lib/retiredClaims.ts");
  const rows = [{name:"Old Atlas (Team project) | 2024",links:["https://example.org/atlas"]},{name:"Pine"}];
  const out = documentProjects(rows,parseRetiredClaims("Old Atlas"));
  assert.equal(out[0].name,"Project | 2024");
  assert.equal(out[1].name,"Pine");
  assert.deepEqual(out[0].links,rows[0].links);
  assert.equal(documentProjects(rows,parseRetiredClaims("Old Atlas => Atlas"))[0].name,"Atlas (Team project) | 2024");
  assert.equal(rows[0].name,"Old Atlas (Team project) | 2024");
});
