// Unit tests for the claims registry and the deterministic claim check.
// node:test, zero dependencies: `npm test`. Every CV here is synthetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractFigures,
  checkClaims,
  seedClaims,
  seedClaimsFromCv,
  skillMentioned,
  sentencesMentioning,
  distinctiveTokens,
  demoteProjectTools,
  technicalTools,
  mergeClaims,
  normalizeClaims,
  normalizeSkillGuesses,
  renderClaimsBlock,
  claimMode,
  cvFingerprint,
  learningText,
  countUnconfirmed,
  looksLikeRefusal,
  namesRequirement,
  numberWordsToDigits,
  DEFAULT_CLAIMS_BLOCK,
  type ClaimsRegistry,
} from "../src/lib/claims.ts";

const keys = (t: string) => extractFigures(t).map((f) => f.key);

test("extractFigures keeps real figures with their units", () => {
  const t = "Cut p95 latency 40% (from 200ms to 120ms); saved £2.3m a year; grew to 150k users and 1,200 daily orders; 3x throughput; 99.9% uptime; 5+ years of Python; $1b GMV; 2.5x faster";
  const k = keys(t);
  for (const expect of ["40%", "200 ms", "120 ms", "£2.3 m", "150 k", "1200 order", "3 x", "99.9%", "5 yr", "$1 bn", "2.5 x"]) {
    assert.ok(k.includes(expect), `missing ${expect} in ${JSON.stringify(k)}`);
  }
  // "150k users": the k binds first; the noun is context, not a second figure
  assert.ok(!k.includes("150 user"));
});

test("extractFigures drops dates, phones, versions, classes, numbering and small bare integers", () => {
  const t = [
    "Backend Engineer | Acme | 2019 - 2023",
    "Jul 2022 to Present; joined 10 March 2021",
    "Tel +44 7700 900123; ref 20230917",
    "Java 17, Python 3.11, Angular 15, .NET 6, S3, EC2, p95, OAuth2, utf8",
    "BSc Computer Science, 2:1; stand-up at 09:30",
    "1. Led the migration 2) Second item",
    "step 2; 12th release; 21st century",
    "Ranked 4th",
  ].join("\n");
  assert.deepEqual(keys(t), []);
  // A count noun makes a small number a scale claim — kept.
  assert.deepEqual(keys("Led one of 3 teams across 2 regions"), ["3 team", "2 region"]);
});

test("extractFigures: ranges yield two figures, currency keeps small numbers, thousands separators and synonyms fold", () => {
  assert.deepEqual(keys("improved conversion 20-30% and cut cost 5 to 8 percent"), ["20%", "30%", "5%", "8%"]);
  assert.deepEqual(keys("£480 per day; USD 50 an hour"), ["£480", "$50"]);
  assert.deepEqual(keys("2,500 requests per second; 3 million rows; 45 minutes; 12 hrs"), ["2500 request", "3 m", "45 min", "12 h"]);
});

test("checkClaims: a figure absent from the master CV is a violation; the same figure in a different context is a warning", () => {
  const cv = "• Cut p95 API latency by 40% by restructuring the service layer.\n• Migrated 12 services to Kubernetes.";
  const registry: ClaimsRegistry = { version: 1, skills: [], confirmedAt: null, seededFrom: null };
  const ok = checkClaims([{ where: "cv", text: "Cut API latency 40% by restructuring the service layer" }], registry, [cv]);
  assert.deepEqual(ok.numberViolations, []);
  const absent = checkClaims([{ where: "cv", text: "Cut API latency 50% by restructuring the service layer" }], registry, [cv]);
  assert.equal(absent.numberViolations.length, 1);
  assert.equal(absent.numberViolations[0].kind, "absent");
  assert.equal(absent.numberViolations[0].figure, "50%");
  const drift = checkClaims([{ where: "coverLetter", text: "I reduced cloud spend by 40% across the platform estate" }], registry, [cv]);
  assert.equal(drift.numberViolations.length, 1);
  assert.equal(drift.numberViolations[0].kind, "context_mismatch");
  assert.equal(drift.numberViolations[0].where, "coverLetter");
  // the project pool is a source too
  const pool = "Widget tracker | 2024\n- Handled 2,500 requests per second in load tests.";
  const withPool = checkClaims([{ where: "cv", text: "Handled 2,500 requests per second" }], registry, [cv, pool]);
  assert.deepEqual(withPool.numberViolations, []);
});

test("extractFigures: 'from 40 minutes to 8' registers 8 min; a describing word between number and noun still counts", () => {
  assert.ok(keys("Deploy time cut from 40 minutes to 8.").includes("8 min"));
  assert.ok(keys("MTTR from 95 minutes to 22 after the rota change").includes("22 min"));
  assert.ok(keys("Caught 3 drift incidents before customers did").includes("3 incident"));
  assert.ok(keys("Covering the 12 core journeys").includes("12 journey"));
  assert.ok(!keys("Cut p95 from 900ms to 380ms").includes("380"), "unit already present is left alone");
  assert.ok(keys("Cut p95 from 900ms to 380ms").includes("380 ms"));
  // a unit word is never the describing word; years never start a count
  assert.deepEqual(keys("3 million rows a month"), ["3 m"]);
  assert.deepEqual(keys("a 6-million-shopper marketplace"), ["6 m"]);
  // the second number's own unit is kept intact
  assert.deepEqual(keys("on-time delivery went from 82% to 99.5%"), ["82%", "99.5%"]);
  assert.ok(keys("Trained 8 analysts on dbt.").includes("8 analyst"));
  assert.deepEqual(keys("Sep 2021 – Present\nShipped the card-fraud model"), []);
  // a bare number in the output matches the source's counted figure
  const cv = "• Refreshing 320 features hourly.";
  assert.deepEqual(checkClaims([{ where: "cv", text: "Built a pipeline refreshing 320 hourly." }], null, [cv]).numberViolations, []);
  assert.equal(checkClaims([{ where: "cv", text: "Built a pipeline refreshing 340 hourly." }], null, [cv]).numberViolations.length, 1);
  // a swapped count noun is the same figure; a swapped real unit is not
  const cv2 = "• Deployed 14 model versions with MLflow at 40ms p99.";
  assert.deepEqual(checkClaims([{ where: "cv", text: "Shipped 14 versions with MLflow." }], null, [cv2]).numberViolations, []);
  assert.equal(checkClaims([{ where: "cv", text: "Shipped 14 services." }], null, [cv2]).numberViolations.length, 0, "count-noun swap is tolerated by design");
  assert.equal(checkClaims([{ where: "cv", text: "Served at 40 requests p99." }], null, [cv2]).numberViolations.length, 1, "ms → requests is a different claim");
  // several describing words (a tool name, an adjective chain) before the
  // count noun still make it that count — the owner's real CV lines
  const cv3 = "• Covered by 90+ Jest and React Testing Library automated tests; evaluated 11 industry asset-management platforms.";
  assert.deepEqual(keys(cv3), ["90 test", "11 platform"]);
  assert.deepEqual(checkClaims([{ where: "cv", text: "Validated by 90+ tests across 11 platforms." }], null, [cv3]).numberViolations, []);
  assert.equal(checkClaims([{ where: "cv", text: "Validated by 95+ tests." }], null, [cv3]).numberViolations.length, 1);
});

test("checkClaims: a part's extra sources (the JD for the cover letter) register the posting's own facts", () => {
  const cv = "• Cut p95 API latency by 40%.";
  const jd = "Our storefront serves 4 million shoppers a month across 14 product teams.";
  const letter = "You serve 4 million shoppers across 14 product teams; I cut latency 40%.";
  const without = checkClaims([{ where: "coverLetter", text: letter }], null, [cv]);
  assert.deepEqual(without.numberViolations.filter((n) => n.kind === "absent").map((n) => n.figure), ["4 million", "14 product"]);
  const withJd = checkClaims([{ where: "coverLetter", text: letter, extraSources: [jd] }], null, [cv]);
  assert.deepEqual(withJd.numberViolations.filter((n) => n.kind === "absent"), []);
  // the CV part never gets the JD: the same figure inside the CV is still absent
  const inCv = checkClaims([{ where: "cv", text: "• Served 4 million shoppers." }, { where: "coverLetter", text: "", extraSources: [jd] }], null, [cv]);
  assert.equal(inCv.numberViolations.length, 1);
});

test("checkClaims: learning skills are caught through the matcher's variants; blocking follows mode and confirmation", () => {
  const cv = "Skills: Python, Django. Currently studying: Kubernetes, Kafka.";
  const unconfirmed: ClaimsRegistry = {
    version: 1,
    skills: [
      { name: "Python", level: "production", confirmed: false },
      { name: "Kubernetes", level: "learning", confirmed: false },
    ],
    confirmedAt: null,
    seededFrom: null,
  };
  const out = [{ where: "cv" as const, text: "Deployed services to K8s clusters with Python tooling." }];
  // Levels exist, so the check is blocking - confirmation is a review, not the switch.
  const enforce = checkClaims(out, unconfirmed, [cv]);
  assert.equal(enforce.mode, "enforce");
  assert.equal(enforce.skillViolations.length, 1);
  assert.equal(enforce.skillViolations[0].skill, "Kubernetes");
  assert.equal(enforce.skillViolations[0].level, "learning");
  assert.match(enforce.skillViolations[0].claim, /K8s clusters/);
  assert.equal(enforce.blocking, false, "a learning-skill placement rule does not block the download");

  const confirmed: ClaimsRegistry = { ...unconfirmed, confirmedAt: "2026-09-17T00:00:00Z", skills: unconfirmed.skills.map((s) => ({ ...s, confirmed: true })) };
  assert.equal(checkClaims(out, confirmed, [cv]).blocking, false);
  assert.equal(checkClaims([{ where: "cv", text: "Built Python tooling." }], confirmed, [cv]).blocking, false);
  // an absent figure blocks whenever levels exist; with no registry it only warns
  assert.equal(checkClaims([{ where: "cv", text: "Cut costs 35% with Python tooling" }], confirmed, [cv]).blocking, true);
  assert.equal(checkClaims([{ where: "cv", text: "Cut costs 35% with Python tooling" }], null, [cv]).blocking, false);
  // no registry: figures are still checked, skills are not, nothing blocks
  const none = checkClaims(out, null, [cv]);
  assert.equal(none.skillViolations.length, 0);
  assert.equal(none.mode, "warn");
  const empty: ClaimsRegistry = { version: 1, skills: [], confirmedAt: null, seededFrom: null };
  assert.equal(claimMode(empty), "warn");
});

test("checkClaims: a project-only skill claimed above its level blocks and names the claim", () => {
  const cv = `SKILLS
Core: Python, FastAPI
PROJECTS
RideX
React 19, Firebase
- Built a three-portal marketplace in React.`;
  const registry: ClaimsRegistry = {
    version: 1,
    skills: [
      { name: "Python", level: "production", confirmed: false },
      { name: "React", level: "project", confirmed: false },
    ],
    confirmedAt: null,
    seededFrom: null,
  };
  // Written into the work-experience section: a production claim.
  const asWork = checkClaims(
    [{ where: "cv", text: "Backend Engineer | Acme | 2022 – Present\n• Built React dashboards for 3 enterprise workflow areas.", experience: "Backend Engineer | Acme | 2022 – Present\n• Built React dashboards for 3 enterprise workflow areas." }],
    registry,
    [cv]
  );
  assert.equal(asWork.skillViolations.length, 1);
  assert.equal(asWork.skillViolations[0].level, "project");
  assert.match(asWork.skillViolations[0].claim, /^written as work experience: "Built React dashboards/);
  assert.equal(asWork.blocking, true, "the figure 3 is not on the CV, so the download still waits for that removal");
  // Proficiency wording anywhere: a competency claim.
  for (const line of ["Proficient in React and Python.", "Two years' industry experience building React frontends.", "Strong React skills."]) {
    const c = checkClaims([{ where: "coverLetter", text: line }], registry, [cv]);
    assert.equal(c.skillViolations.length, 1, line);
    assert.match(c.skillViolations[0].claim, /^described as a competency/);
  }
  // The honest framing passes: built <project> with X, or listed in skills.
  for (const line of ["Built RideX, a three-portal marketplace, in React.", "Skills: Python, FastAPI, React"]) {
    assert.equal(checkClaims([{ where: "cv", text: line, experience: "" }], registry, [cv]).skillViolations.length, 0, line);
  }
  // A production skill is never a violation.
  assert.equal(checkClaims([{ where: "cv", text: "Proficient in Python.", experience: "• Proficient in Python." }], registry, [cv]).skillViolations.length, 0);
});

test("levels are enforced per section even when the master CV's own bullet carries the phrase (RAG under Northgate Systems)", () => {
  // The production case: the master CV says "LLM/RAG knowledge solutions"
  // under a paid role, the registry says RAG is project-level, and 15 of 15
  // generated CVs on 23 Sep carried the phrase into Experience unflagged
  // because "RAG and knowledge retrieval" never matched "LLM/RAG".
  const master = `SKILLS\nAI & LLM: Anthropic Claude API · RAG and knowledge retrieval · LangChain\nEXPERIENCE\nFull Stack Engineer — Northgate Systems\n- Built AI-enabled services, contributing to facial-recognition workflows and later LLM/RAG knowledge solutions that automated business-document generation.\nPROJECTS\nJobhuntz\n- Built a RAG pipeline with LangChain.`;
  const registry: ClaimsRegistry = {
    version: 1,
    skills: [
      { name: "Python", level: "production", confirmed: true },
      { name: "RAG and knowledge retrieval", level: "project", confirmed: true },
      { name: "LangChain", level: "project", confirmed: true },
      { name: "LlamaIndex", level: "project", confirmed: true },
    ],
    confirmedAt: "2026-09-18T00:00:00Z",
    seededFrom: null,
  };
  assert.equal(skillMentioned("later LLM/RAG knowledge solutions", "RAG and knowledge retrieval"), true);
  assert.equal(skillMentioned("a langchain-based agent", "LangChain"), true);
  assert.equal(skillMentioned("knowledge of retrieval systems", "RAG and knowledge retrieval"), false, "generic words alone are not the skill");
  assert.deepEqual(distinctiveTokens("REST API design"), [], "generic acronyms and words carry no claim");
  assert.deepEqual(distinctiveTokens("RAG and knowledge retrieval"), ["RAG"]);
  const experience = "Full Stack Engineer | Northgate Systems | Jul 2023 – Sep 2024\n• Built AI-enabled services across 2+ solution areas, contributing to facial-recognition workflows and later LLM/RAG knowledge solutions.";
  const projects = { "0": ["Built a RAG pipeline with LangChain and LlamaIndex for Jobhuntz."] };
  const skills = "**Functional Competencies:** AI Integration | REST API Design\n**Technical Tools:** Python | FastAPI | LangChain | React | TypeScript | PostgreSQL | Docker | AWS | Redis | LlamaIndex";
  const text = [experience, projects["0"][0], skills].join("\n");
  const c = checkClaims([{ where: "cv", text, experience, skills }], registry, [master]);
  const byRule = Object.fromEntries(c.skillViolations.map((v) => [v.skill, v.rule]));
  assert.equal(byRule["RAG and knowledge retrieval"], "project_in_experience", JSON.stringify(c.skillViolations));
  assert.match(c.skillViolations.find((v) => v.skill === "RAG and knowledge retrieval")!.claim, /LLM\/RAG know/);
  assert.equal(byRule["LangChain"], "project_lead_tool", "third Technical Tool");
  assert.equal(byRule["LlamaIndex"], undefined, "tenth tool and under Projects is fine");
  assert.equal(c.blocking, false, "lead-tool and experience placement rules do not block the download");
  // Under Projects alone, the same skills pass.
  const ok = checkClaims([{ where: "cv", text: projects["0"][0], experience: "Full Stack Engineer | Northgate Systems | 2023\n• Shipped 20+ API modules.", skills: "**Technical Tools:** Python | FastAPI" }], registry, [master]);
  assert.deepEqual(ok.skillViolations, []);
  // The lead-tool rule is satisfied deterministically: the tool moves to the end of the line.
  const demoted = demoteProjectTools(skills, ["LangChain", "LlamaIndex", "RAG and knowledge retrieval"]);
  assert.deepEqual(demoted.demoted, ["LangChain"]);
  assert.deepEqual(technicalTools(demoted.skills), ["Python", "FastAPI", "React", "TypeScript", "PostgreSQL", "Docker", "AWS", "Redis", "LlamaIndex", "LangChain"]);
  assert.equal(demoteProjectTools("**Technical Tools:** Python | LangChain", ["LangChain"]).demoted.length, 0, "a short list has no lead slots to police");
});

test("figures: a count noun in an achievement sentence is not a skill claim, and a swapped noun is the same count", () => {
  // The owner's real false positive: "11 tools" flagged against this CV line.
  const cv = "• Analysed 11 industry asset-management platforms (Axonius, Qualys, Tenable, runZero) from verified user reviews and industry reports.";
  const c = checkClaims([{ where: "cv", text: "Evaluated 11 tools across the cyber asset-management market." }], null, [cv]);
  assert.deepEqual(c.numberViolations, []);
  // And the skills seed never reads that sentence: no skill named "platforms" or "tools".
  const seeded = seedClaimsFromCv(`SKILLS\nPython, FastAPI\nEXPERIENCE\nResearch Assistant | Hartwell | 2026 – Present\n${cv}`);
  assert.deepEqual(seeded.skills.map((s) => s.name), ["Python", "FastAPI"]);
});

test("seed: a group label is not a skill, its items are; slashes split; versions and duplicates fold", () => {
  const cv = "SKILLS\nSupabase (Postgres, Auth, RLS) · Auth · JWT / OAuth 2.0 / RBAC · Security · SQL (PostgreSQL, MySQL) · React 19\nEXPERIENCE\nEngineer | Acme | 2022 – 2024\n- Built things.";
  const names = seedClaimsFromCv(cv).skills.map((s) => s.name);
  for (const want of ["Supabase", "Postgres", "JWT", "OAuth", "RBAC", "SQL", "PostgreSQL", "MySQL", "React"]) assert.ok(names.includes(want), `${want} in ${names.join(", ")}`);
  for (const not of ["Auth", "RLS", "Security", "React 19", "JWT / OAuth 2.0 / RBAC"]) assert.ok(!names.includes(not), `${not} not in ${names.join(", ")}`);
  // The extraction model's guesses get the same cleaning.
  const guessed = normalizeSkillGuesses([{ name: "React 19", level: "production" }, { name: "JWT / OAuth 2.0 / RBAC", level: "project" }, { name: "Auth", level: "project" }, { name: "Next.js 16", level: "project" }]).map((g) => g.name);
  assert.deepEqual(guessed, ["React", "JWT", "OAuth", "RBAC", "Next.js"], "a version suffix folds, OAuth 2.0 included");
});

test("seedClaimsFromCv: every skill in the skills section and tech lines, levels from where the CV shows them used", () => {
  const cv = `ALEX MORGAN
Full-Stack Engineer

SKILLS
Core: Python · FastAPI · REST API design · React · TypeScript · SQL (PostgreSQL, MySQL) · Redis
AI & LLM: Anthropic Claude API · LangChain
Currently studying: Kubernetes

EXPERIENCE
Full Stack Engineer — Northgate Systems
Jul 2023 – Sep 2024 (full-time)
- Engineered backend services in Python, FastAPI, React and TypeScript, delivering 20+ production API modules.
- Optimised data access across PostgreSQL, MySQL and Redis using indexing and caching.

PROJECTS
Jobhuntz — Full-Stack AI Application · 2026
Next.js 16, TypeScript, Supabase (Postgres, Auth, RLS), Anthropic Claude API, Vercel
Live: https://www.jobhuntz.app/
- Architected an 8-step LLM pipeline with the Anthropic Claude API.
RideX — Ride-Hailing Platform · 2025
React 19, Firebase, Stripe
- Built a three-portal marketplace.

EDUCATION
MSc Computer Science — University of Hartwell`;
  const seed = seedClaimsFromCv(cv);
  const level = Object.fromEntries(seed.skills.map((s) => [s.name, s.level]));
  assert.equal(level["Python"], "production");
  assert.equal(level["FastAPI"], "production");
  assert.equal(level["TypeScript"], "production");
  assert.equal(level["PostgreSQL"], "production");
  assert.equal(level["Redis"], "production");
  assert.equal(level["SQL"], "production", "PostgreSQL and MySQL at work are SQL at work, as the evidence map reads them (2 Jan 2027)");
  assert.equal(level["REST API design"], "production", "API modules in FastAPI");
  assert.equal(level["Anthropic Claude API"], "project", "only under Projects");
  assert.equal(level["LangChain"], "project", "listed, never shown used");
  assert.equal(level["Next.js"], "project", "from a project's tech line");
  assert.equal(level["Supabase"], "project");
  assert.equal(level["Firebase"], "project");
  assert.equal(level["Kubernetes"], "learning", "the CV's own 'currently studying' line wins");
  assert.ok(!("Jobhuntz — Full-Stack AI Application" in level), "a project title line is not a tech line");
  assert.ok(!("2026" in level));
  assert.ok(seed.skills.every((s) => !s.confirmed));
  assert.equal(claimMode(seed), "enforce", "levels exist, so the check blocks");
  // The extraction model's extra guesses are held at what the CV evidences.
  const withModel = seedClaimsFromCv(cv, [
    { name: "Docker", level: "production" }, // never shown in experience -> project
    { name: "Python", level: "learning" }, // already seeded from the CV -> ignored
    { name: "Terraform", level: "learning" },
  ]);
  const lv = Object.fromEntries(withModel.skills.map((s) => [s.name, s.level]));
  assert.equal(lv["Docker"], "project");
  assert.equal(lv["Python"], "production");
  assert.equal(lv["Terraform"], "project", "a learning guess is not learning unless the CV says studying");
  assert.deepEqual(seedClaimsFromCv("").skills, []);
  // A CV with no headings: an inline "Skills:" line is the skills section and
  // the rest is its work history.
  const flat = "SMOKE TESTER\nBackend Engineer — London\n\nSkills: Python 3, Django, PostgreSQL, Docker, AWS\nCurrently studying: Kubernetes, Kafka\n\nBackend Engineer | Acme | 2022 – Present\n• Built RESTful APIs in Django with unit tests (92% coverage).";
  const fl = Object.fromEntries(seedClaimsFromCv(flat).skills.map((s) => [s.name, s.level]));
  assert.equal(fl["Django"], "production");
  assert.equal(fl["Python"], "project", "version suffix dropped; only listed");
  assert.equal(fl["Kubernetes"], "learning");
  assert.equal(fl["Kafka"], "learning");
  // "Machine Learning (NPTEL)" is a subject, not a learning line.
  const certs = "SKILLS\nAWS, Python\nCERTIFICATIONS\nAWS Certified AI Practitioner · Machine Learning (NPTEL) · Deep Learning (NPTEL)";
  assert.equal(learningText(certs), "");
  assert.equal(Object.fromEntries(seedClaimsFromCv(certs).skills.map((s) => [s.name, s.level]))["AWS"], "project");
});

test("seedClaims: the CV's own 'currently studying' framing overrides the model's guess; merge keeps confirmed levels", () => {
  const cv = `SKILLS
Core: Java, Spring Boot, PostgreSQL
Working knowledge: Python, Docker
Currently studying: Kubernetes, Kafka, RAG`;
  assert.ok(/Kubernetes, Kafka, RAG/.test(learningText(cv)));
  const seed = seedClaims(cv, [
    { name: "Java", level: "production" },
    { name: "Python", level: "project" },
    { name: "Kubernetes", level: "production" }, // wrong guess
    { name: "Kafka", level: "learning" },
    { name: "Java", level: "learning" }, // duplicate, dropped
  ]);
  assert.deepEqual(
    seed.skills.map((s) => [s.name, s.level, s.confirmed]),
    [["Java", "production", false], ["Python", "project", false], ["Kubernetes", "learning", false], ["Kafka", "learning", false]]
  );
  assert.equal(seed.seededFrom, cvFingerprint(cv));
  assert.equal(claimMode(seed), "enforce", "levels exist, so the check blocks");
  assert.equal(countUnconfirmed(seed), 4);

  const confirmed: ClaimsRegistry = {
    ...seed,
    confirmedAt: "2026-09-17T00:00:00Z",
    skills: seed.skills.map((s) => ({ ...s, confirmed: true, level: s.name === "Python" ? "production" : s.level })),
  };
  const reseed = seedClaims(cv + "\nAlso: Terraform", [
    { name: "Java", level: "project" }, // model changed its mind; confirmed level wins
    { name: "Python", level: "project" },
    { name: "Terraform", level: "project" }, // new, unconfirmed
    // Kubernetes/Kafka gone from the guesses -> dropped
  ]);
  const merged = mergeClaims(confirmed, reseed);
  assert.deepEqual(
    merged.skills.map((s) => [s.name, s.level, s.confirmed]),
    [["Java", "production", true], ["Python", "production", true], ["Terraform", "project", false]]
  );
  assert.equal(merged.confirmedAt, confirmed.confirmedAt);
  assert.equal(claimMode(merged), "enforce");
  assert.equal(countUnconfirmed(merged), 1);
  assert.equal(mergeClaims(null, seed), seed);
  // Our own guess gives way when a job on the CV names the skill. An answer the user gave never does.
  const work = { ...seed, skills: [{ name: "SQL", level: "production" as const, confirmed: false }] };
  const level = (skill: object) => mergeClaims({ ...seed, skills: [{ name: "SQL", level: "project", confirmed: false, ...skill }] }, work).skills[0].level;
  assert.deepEqual([level({}), level({ confirmed: true }), level({ confirmed: true, manual: true }), level({ level: "learning" })], ["production", "project", "project", "learning"]);
});

test("normalizeClaims and normalizeSkillGuesses bound and default safely", () => {
  assert.equal(normalizeClaims(null), null);
  assert.equal(normalizeClaims({ skills: "x" }), null);
  const r = normalizeClaims({
    skills: [
      { name: " Node.js ", level: "production", confirmed: true },
      { name: "NodeJS", level: "learning" }, // same skill, dropped
      { name: "Go", level: "wizard" },
      { name: "", level: "production" },
    ],
    confirmedAt: 42,
    seededFrom: "abc",
  });
  assert.deepEqual(r?.skills, [
    { name: "Node.js", level: "production", confirmed: true },
    { name: "Go", level: "project", confirmed: false },
  ]);
  assert.equal(r?.confirmedAt, null);
  assert.deepEqual(normalizeSkillGuesses([{ name: "Rust", level: "production" }, { name: "Rust" }, "junk"]), [{ name: "Rust", level: "production" }]);
});

test("looksLikeRefusal catches a refusing step and leaves real sections alone", () => {
  assert.equal(looksLikeRefusal("I cannot produce a tailored CV for this role."), true);
  assert.equal(looksLikeRefusal("  I'm unable to write this section honestly because..."), true);
  assert.equal(looksLikeRefusal("Sorry, the master CV does not support the required skills."), true);
  assert.equal(looksLikeRefusal("Backend Engineer | Acme | 2022 – Present\n• Cut latency 40%."), false);
  assert.equal(looksLikeRefusal("Languages: Java, SQL | Frameworks: Spring Boot"), false);
  assert.equal(looksLikeRefusal("Dear Hiring Manager,\n\nI am writing about the Platform Engineer role."), false);
  assert.equal(looksLikeRefusal(null), false);
  assert.ok(/NOT a reason to refuse/.test(renderClaimsBlock({ version: 1, confirmedAt: null, seededFrom: null, skills: [{ name: "Go", level: "learning", confirmed: true }] })));
  assert.ok(/NOT a reason to refuse/.test(DEFAULT_CLAIMS_BLOCK));
});

test("renderClaimsBlock lists the three levels and falls back to the generic rule", () => {
  assert.equal(renderClaimsBlock(null), DEFAULT_CLAIMS_BLOCK);
  const block = renderClaimsBlock({
    version: 1,
    confirmedAt: null,
    seededFrom: null,
    skills: [
      { name: "Java", level: "production", confirmed: true },
      { name: "Docker", level: "project", confirmed: true },
      { name: "Kafka", level: "learning", confirmed: true },
    ],
  });
  assert.ok(/PRODUCTION[^\n]*Java/.test(block));
  assert.ok(/PROJECT-ONLY[^\n]*Docker/.test(block));
  assert.ok(/LEARNING - FORBIDDEN[^\n]*Kafka/.test(block));
});

test("sentencesMentioning hands the rewrite the FULL sentence, not the 120-character display excerpt", () => {
  // The owner's blocked download (25 Sep): the RAG mention sat past the
  // excerpt's cut, so the rewrite was asked to remove a skill it never saw.
  const summary = [
    "AI Data Science Intern targeting roles in machine learning and LLM systems, with production Python and FastAPI experience building RAG pipelines and evaluation tooling.",
    "Shipped 20+ production API modules at Northgate Systems.",
  ].join("\n");
  const registry: ClaimsRegistry = {
    version: 1,
    skills: [{ name: "RAG and knowledge retrieval", level: "project", confirmed: true }],
    confirmedAt: "2026-09-18T00:00:00Z",
    seededFrom: null,
  };
  const check = checkClaims([{ where: "cv", text: summary }], registry, ["RAG pipeline in Jobhuntz."]);
  assert.equal(check.skillViolations[0]?.rule, "project_as_competency");
  assert.ok(!/RAG/.test(check.skillViolations[0].claim), "the display excerpt is cut before the mention — the bug");
  const full = sentencesMentioning(summary, "RAG and knowledge retrieval");
  assert.equal(full.length, 1);
  assert.match(full[0], /building RAG pipelines and evaluation tooling\.$/);
  assert.ok(full[0].length > 120);
  assert.deepEqual(sentencesMentioning("Full Stack Engineer | Northgate Systems | 2023 – 2024\nShipped APIs.", "Northgate"), [], "header lines are skipped");
  // Spelling the acronym out does not get past the check.
  assert.equal(skillMentioned("building retrieval-augmented generation pipelines", "RAG and knowledge retrieval"), true);
  assert.equal(skillMentioned("building Retrieval Augmented Generation pipelines", "RAG and knowledge retrieval"), true);
});

test("namesRequirement: whole terms, exact implications, and language names that are English words", () => {
  assert.equal(namesRequirement("Built services in Go and Python", "Go"), true);
  assert.equal(namesRequirement("Shipped the feature so we could go live in May", "Go"), false);
  assert.equal(namesRequirement("Go", "Go"), true, "a list item that is exactly the name");
  assert.equal(namesRequirement("Optimised PostgreSQL and MySQL queries", "SQL"), true);
  assert.equal(namesRequirement("Optimised PostgreSQL and MySQL queries", "Relational databases"), true);
  assert.equal(namesRequirement("BSc Computer Science, 2023", "Computer Science degree"), true);
  assert.equal(namesRequirement("AWS Certified Cloud Practitioner", "AWS Lambda"), false);
  assert.equal(namesRequirement("covered by 90 Jest tests", "Quality assurance"), true);
});

test("a posting term the master CV never shows is flagged in the CV, not in the letter", () => {
  const cv = "Backend Engineer | Northwind | 2023 – Present\n• Built services in Python";
  const out = {
    cv: "Technical Tools: Python | Go\nBackend Engineer | Northwind | 2023 – Present\n• Built services in Python and Go\n• Ready to go live quickly",
    letter: "While I haven't shipped Go in production, I learn languages quickly.",
  };
  const check = checkClaims(
    [
      { where: "cv", text: out.cv, experience: "Backend Engineer | Northwind | 2023 – Present\n• Built services in Python and Go", skills: "Technical Tools: Python | Go" },
      { where: "coverLetter", text: out.letter },
    ],
    null,
    [cv],
    [{ term: "Go", status: "gap" }]
  );
  const go = check.skillViolations.filter((v) => v.skill === "Go");
  assert.equal(go.length, 1);
  assert.equal(go[0].rule, "not_in_cv");
  assert.equal(go[0].level, "absent");
  assert.equal(go[0].where, "cv");
});

test("a project-only technology the registry doesn't know is still held out of Experience", () => {
  const check = checkClaims(
    [{ where: "cv", text: "• Provisioned the stack with Terraform", experience: "Engineer | Acme | 2023 – 2024\n• Provisioned the stack with Terraform" }],
    null,
    ["Engineer | Acme | 2023 – 2024\n• Built APIs\nPROJECTS\nLedgerly: Terraform"],
    [{ term: "Terraform", status: "project" }]
  );
  assert.equal(check.skillViolations[0]?.rule, "project_in_experience");
});

test("two figures joined into a range the master CV never states are flagged (rule 4)", () => {
  const cv = "• Cut response times by ~25%\n• Improved read times by 30%\n• Latency fell 10-15% after caching";
  const flagged = checkClaims([{ where: "cv", text: "Improved response times by 25–30% across services." }], null, [cv]);
  assert.equal(flagged.numberViolations.find((n) => n.kind === "combined")?.figure, "25–30%");
  // A range the CV itself states is fine; a date range is never a figure.
  const fine = checkClaims([{ where: "cv", text: "Latency fell 10–15% after caching. Northgate Systems, 2022 – 2024." }], null, [cv]);
  assert.equal(fine.numberViolations.filter((n) => n.kind === "combined").length, 0);
});

test("a production skill's token is not a mention of a narrower project skill; subjects are not proficiency", () => {
  const registry: ClaimsRegistry = {
    version: 1,
    confirmedAt: "2026-09-19T00:00:00Z",
    seededFrom: null,
    skills: [
      { name: "AWS", level: "production", confirmed: true },
      { name: "AWS Lambda", level: "project", confirmed: true },
    ],
  };
  const text = "AWS Certified AI Practitioner with certifications in Machine Learning and Deep Learning.";
  assert.equal(checkClaims([{ where: "cv", text }], registry, ["AWS Certified AI Practitioner"]).skillViolations.length, 0);
  // The narrower skill is still caught by its own name.
  const claimed = checkClaims([{ where: "cv", text: "Deep experience with AWS Lambda functions." }], registry, ["x"]);
  assert.equal(claimed.skillViolations[0]?.rule, "project_as_competency");
});

test("a figure the posting spells out supports the same figure in digits (Softwire, 26 Sep)", () => {
  assert.equal(numberWordsToDigits("a minimum of three days per week"), "a minimum of 3 days per week");
  const letter = "I am based in London and available for the minimum 3 days per week in office or on customer site.";
  const jd = "This is a non-remote role which requires you to be in the office or on customer site a minimum of three days per week.";
  const check = checkClaims([{ where: "coverLetter", text: letter, extraSources: [jd] }], null, ["Built FastAPI services"]);
  assert.deepEqual(check.numberViolations, []);
  // The output side is unchanged: a CV's own "two years" is not newly checked.
  assert.deepEqual(checkClaims([{ where: "cv", text: "Two years of production Python." }], null, ["Built FastAPI services"]).numberViolations, []);
});

// ── Seeding noise (30 Sep audit, Phase 3) ────────────────────────────────────

test("a project skill in a placement entry does not block", () => {
  const experience = "Software Engineering Placement | Northgate | Jun 2024 – Sep 2024\n• Built React dashboards for the team.";
  const registry: ClaimsRegistry = {
    version: 1,
    confirmedAt: "2026-12-16T00:00:00Z",
    seededFrom: null,
    skills: [{ name: "React", level: "project", confirmed: true }],
  };
  const c = checkClaims([{ where: "cv", text: experience, experience }], registry, ["PROJECTS\nRideX\nReact"]);
  assert.equal(c.skillViolations.some((v) => v.rule === "project_in_experience"), true, "a placement counts as work");
  assert.equal(c.blocking, false);
  const cv = `SKILLS
React, Python
INTERNSHIPS
Software Intern | Acme | Jun 2024 – Sep 2024
- Built dashboards in React.
PROJECTS
RideX
Python, Firebase`;
  const level = Object.fromEntries(seedClaimsFromCv(cv).skills.map((s) => [s.name, s.level]));
  assert.equal(level["React"], "production", "an internship entry is work");
  assert.notEqual(level["Python"], "learning");
});

test("re-read keeps a level the user set or confirmed", () => {
  const cv = `SKILLS
SQL, Data Modelling, Python
Currently studying: SQL, Data Modelling, Python, Kubernetes`;
  const existing: ClaimsRegistry = {
    version: 1,
    confirmedAt: null,
    seededFrom: null,
    skills: [
      { name: "SQL", level: "production", confirmed: true },
      { name: "Data Modelling", level: "production", confirmed: false },
      { name: "Python", level: "project", confirmed: false },
    ],
  };
  const seed = seedClaims(cv, [
    { name: "SQL", level: "learning" },
    { name: "Data Modelling", level: "learning" },
    { name: "Python", level: "learning" },
    { name: "Kubernetes", level: "project" },
  ]);
  assert.equal(seed.skills.find((s) => s.name === "Kubernetes")?.level, "learning");
  const merged = mergeClaims(existing, seed);
  assert.deepEqual(
    merged.skills.map((s) => [s.name, s.level, s.confirmed]),
    [
      ["SQL", "production", true],
      ["Data Modelling", "production", false],
      ["Python", "project", false],
      ["Kubernetes", "learning", false],
    ]
  );
});

test("basic and basics are not read as skills", () => {
  const cv = "SKILLS\nPython, basic, basics, SQL\nEXPERIENCE\nEngineer | Acme | 2022 – 2024\n- Used Python and SQL.";
  const names = seedClaimsFromCv(cv).skills.map((s) => s.name);
  assert.ok(names.includes("Python") && names.includes("SQL"), names.join(", "));
  assert.ok(!names.some((n) => /^basics?$/i.test(n)), names.join(", "));
});

test("own-CV skills never default to learning", () => {
  const cv = `SKILLS
CI/CD, Problem Solving, Technical Documentation, Feature Development, Production Support, System Design
Familiar with: Excel, Copilot
Currently studying: Kubernetes

EXPERIENCE
Engineer | Acme | 2023 – 2024
- Built the release pipeline with CI/CD and owned Problem Solving for live incidents.

PROJECTS
Widget
React, TypeScript, System Design`;
  const seed = seedClaimsFromCv(cv, [
    { name: "CI/CD", level: "learning" },
    { name: "Problem Solving", level: "learning" },
    { name: "Technical Documentation", level: "learning" },
    { name: "Terraform", level: "learning" },
  ]);
  const level = Object.fromEntries(seed.skills.map((s) => [s.name, s.level]));
  assert.equal(level["CI/CD"], "production", "a job entry shows it");
  assert.equal(level["Problem Solving"], "production");
  assert.equal(level["Technical Documentation"], "project");
  assert.equal(level["Feature Development"], "project");
  assert.equal(level["Production Support"], "project");
  assert.equal(level["System Design"], "project");
  assert.equal(level["Excel"], "familiar");
  assert.equal(level["Copilot"], "familiar");
  assert.equal(level["Kubernetes"], "learning", "currently studying still means learning");
  assert.equal(level["Terraform"], "project", "not printed as studying");
  for (const name of ["CI/CD", "Problem Solving", "Technical Documentation", "Excel", "Copilot", "System Design"]) {
    assert.notEqual(level[name], "learning", name);
  }
  const block = renderClaimsBlock(seed);
  assert.match(block, /FAMILIAR[^\n]*Excel/);
  assert.match(block, /LEARNING - FORBIDDEN[^\n]*Kubernetes/);
  assert.doesNotMatch(block, /FAMILIAR[^\n]*Kubernetes/);
});

test("seed: a link written as an item is not a skill; a plural glued to the next word is two; one skill per line seeds", () => {
  const cv = `SKILLS
Python
REST APIs
Docker

PROJECTS
Jobhuntz — Full-Stack AI Application · 2026
Next.js, TypeScript, Supabase | Live: jobhuntz.app | GitHub: github.com/x/jobhuntz
Tech Stack: FastAPI, Redis | Live: https://ridex.example
- Built REST APIsLlamaIndex pipelines.

EXPERIENCE
Engineer | Acme | 2022 – 2024
- Built things in Python.`;
  const names = seedClaimsFromCv(cv).skills.map((s) => s.name);
  for (const want of ["Python", "REST APIs", "Docker", "Next.js", "TypeScript", "Supabase", "FastAPI", "Redis"]) assert.ok(names.includes(want), `${want} in ${names.join(", ")}`);
  for (const not of ["Live: jobhuntz.app", "jobhuntz.app", "GitHub: github.com/x/jobhuntz", "Live: https://ridex.example", "https://ridex.example"]) assert.ok(!names.includes(not), `${not} not in ${names.join(", ")}`);
  const glued = seedClaimsFromCv("SKILLS\nREST APIsLlamaIndex, PostgreSQL\nEXPERIENCE\nEngineer | Acme | 2022 – 2024\n- Built things.").skills.map((s) => s.name);
  assert.deepEqual(glued, ["REST APIs", "LlamaIndex", "PostgreSQL"]);
  const guessed = normalizeSkillGuesses([{ name: "REST APIsLlamaIndex", level: "project" }, { name: "Live: jobhuntz.app", level: "project" }, { name: "github.com/x/y", level: "project" }]).map((g) => g.name);
  assert.deepEqual(guessed, ["REST APIs", "LlamaIndex"]);
});

test("Socket.io and Fly.io are skills, a repository address is a link (review, 1 Oct)", async () => {
  const { seedClaimsFromCv } = await import("../src/lib/claims.ts");
  const reg = seedClaimsFromCv("SKILLS\nNode.js, Socket.io, Fly.io, github.com/me/repo\n\nEXPERIENCE\nEngineer | Acme | 2022 – Present\n- Built realtime features with Socket.io");
  const names = reg.skills.map((s) => s.name);
  assert.ok(names.includes("Socket.io"), names.join(","));
  assert.ok(names.includes("Fly.io"), names.join(","));
  assert.ok(!names.some((n) => /github\.com/.test(n)), names.join(","));
});
