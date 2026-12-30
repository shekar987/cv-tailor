import { bestOfThree } from "./support/timing.ts";
// What we report as covered (lib/coverage), and proof that it never reaches what may be written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { matchCoverage, coveredByTool, shownEvidence } from "../src/lib/coverage.ts";
import { matchAtsKeywords, matchNamedKeywords } from "../src/lib/atsMatch.ts";
import { buildEvidenceMap, graftRules, renderEvidenceBlock } from "../src/lib/evidenceMap.ts";
import { checkClaims, namesRequirement } from "../src/lib/claims.ts";
import { jdCopyTerms, jdCopyHits } from "../src/lib/jdCopyGuard.ts";
import { checkSuggestions } from "../src/lib/suggestionCheck.ts";
import { classifyByRules } from "../src/lib/gapCheck.ts";
import { reconcileAtsScore, renderBandBlock } from "../src/lib/visibilityVerdict.ts";
import { supported } from "../src/lib/tailorSupport.ts";
import { computeCoverage, parseJdKeywords } from "../src/lib/smartMatch.ts";

const has = (cv: string, term: string) => matchCoverage(cv, [term]).matched === 1;
const CV = "Python, LLM, Git, Anthropic Claude API, Terraform, AWS Lambda, PostgreSQL. Diagnosed services failing health checks under load. Built REST APIs with FastAPI. pytest and Playwright tests.";

test("the terms seen as missing on real adverts are covered, and say by what", () => {
  const want: Record<string, string> = {
    "Large Language Models": "LLM", "SQL": "PostgreSQL", "Relational databases": "PostgreSQL", "Git-based source control": "Git",
    "Version control": "Git", "Infrastructure as code": "Terraform", "Cloud infrastructure": "AWS", "Code testing": "pytest", "Claude OpenAI Gemini": "Claude",
  };
  const r = matchCoverage(CV, Object.keys(want));
  assert.deepEqual(r.missedKeywords, []);
  assert.deepEqual(r.coveredBy, want);
});

test("a tool proves the general requirement, and the general word never proves the tool", () => {
  const pairs: [string, string[]][] = [
    ["SQL", ["PostgreSQL", "Postgres", "MySQL", "SQLite", "SQL Server", "MariaDB"]],
    ["Relational databases", ["PostgreSQL", "MySQL", "SQLite", "SQL Server", "MariaDB"]],
    ["NoSQL databases", ["MongoDB", "DynamoDB"]],
    ["Version control", ["Git", "GitHub", "GitLab"]],
    ["Source control systems", ["Git", "GitHub", "GitLab"]],
    ["Infrastructure as code", ["Terraform", "CloudFormation", "Pulumi"]],
    ["Cloud platforms", ["AWS", "Azure", "GCP", "Google Cloud"]],
    ["Cloud infrastructure", ["AWS", "Azure", "GCP"]],
    ["Automated testing", ["pytest", "Jest", "Playwright", "Cypress", "JUnit"]],
    ["Software testing", ["pytest", "Jest", "Playwright", "Cypress", "JUnit"]],
    ["Code testing", ["pytest", "Jest", "Playwright", "Cypress", "JUnit"]],
    ["Unit testing", ["pytest", "Jest", "JUnit"]],
    ["End-to-end testing", ["Playwright", "Cypress"]],
    ["a JavaScript framework", ["React", "Vue", "Angular", "Next.js"]],
    ["Containerisation", ["Docker", "Kubernetes"]],
    ["Container orchestration", ["Kubernetes"]],
    ["CI/CD pipelines", ["GitHub Actions", "CircleCI", "Jenkins pipelines"]],
    ["LLM APIs", ["Claude API", "OpenAI API"]],
  ];
  for (const [general, tools] of pairs) for (const tool of tools) {
    assert.ok(has(`Skills: ${tool}, Excel`, general), `${tool} proves ${general}`);
    assert.ok(!has(`Skills: ${general}, Excel`, tool), `${general} does not prove ${tool}`);
  }
  assert.ok(has("Built LLM agents", "Large Language Models"));
  assert.ok(has("Built agents on large language models", "LLMs"));
});

test("one tool never proves another, and a neighbour never proves the requirement", () => {
  for (const [cv, term] of [
    ["AWS Lambda", "Azure"], ["Azure", "AWS"], ["AWS", "Cloud platforms (Azure)"], ["AWS", "Azure cloud services"], ["MongoDB", "SQL"], ["MongoDB", "Relational databases"],
    ["PostgreSQL", "NoSQL databases"], ["PostgreSQL", "MySQL"], ["MySQL", "SQL (PostgreSQL)"], ["Java", "JavaScript"], ["Java", "a JavaScript framework"], ["JavaScript", "Java"],
    ["Docker", "Container orchestration"], ["Playwright", "Unit testing"], ["pytest", "End-to-end testing"], ["pytest", "Manual testing"], ["pytest", "Performance testing"],
    ["Terraform", "Cloud infrastructure"], ["AWS", "Infrastructure as code"], ["PostgreSQL", "Advanced SQL"], ["PostgreSQL", "Database design"],
    ["AWS", "Cloud security"], ["AWS", "Cloud architecture"], ["OpenAI API", "Machine learning"], ["SVN", "Git-based source control"], ["Git", "GitLab"], ["React Native", "Frontend frameworks"],
    ["Vue", "Vue and Angular frameworks"],
  ]) assert.ok(!has(`Used ${cv} daily`, term), `${cv} is not ${term}`);
  assert.ok(has("Used AWS daily", "AWS cloud infrastructure"));
  assert.ok(has("Used AWS daily", "Cloud platforms such as Azure"));
  assert.ok(has("Used GitHub daily for reviews", "Git-based source control"));
});

test("the same word for another thing, a wish, a denial or a link proves nothing", () => {
  for (const [cv, term] of [
    ["LLM, University of Leeds, 2021", "Large Language Models"], ["LLB and LLM\nSolicitor at a law firm", "Large Language Models"], ["LLM. University of Leeds", "Large Language Models"],
    ["Front of house at Vue Cinemas", "JavaScript framework"], ["React to incidents quickly", "JavaScript framework"], ["Quick to react under pressure", "JavaScript framework"],
    ["Sarah Jenkins\nLondon", "CI/CD"], ["12 Cypress Road, London", "Software testing"], ["Said in jest", "Software testing"], ["Claude Martin, OpenDay host", "Claude OpenAI Gemini"],
    ["Alex Smith | github.com/alex | GitHub", "Version control"], ["alex@mail.com | GitHub", "Version control"], ["Live | GitHub", "Version control"], ["Shop app — GitHub", "Version control"],
    ["Wrote emails with GitHub Copilot", "Version control"], ["Currently learning: Terraform, Kubernetes", "Infrastructure as code"], ["CURRENTLY LEARNING\nTerraform", "Infrastructure as code"],
    ["No experience with PostgreSQL", "SQL"], ["Interested in AWS", "Cloud platforms"], ["Not Terraform", "Infrastructure as code"], ["Have not used Azure", "Cloud platforms"],
    ["Scraped shops with Playwright", "Software testing"], ["Azure DevOps boards", "Cloud platforms"], ["Azure blue branding", "Cloud platforms"],
  ]) assert.ok(!has(cv, term), `${cv} / ${term}`);
  assert.ok(has("Machine learning services on AWS with PostgreSQL", "SQL"));
  assert.ok(has("Built an LLM agent for a law firm", "Large Language Models"));
});

test("a choice is met by one of its items, and its own words are not evidence", () => {
  for (const t of ["Python or Java", "Python and/or Java", "Either Python or Java", "React, Angular or Python", "One or more of the following: Java, Python", "one or more of the following languages: Java, Python and Go",
    "At least one of Java, Python and Go", "one of Java, Python", "Experience with any of Java, Go or Python", "Java or relational databases"]) assert.ok(has("Skills: Python, MySQL", t), t);
  for (const t of ["One or more of the following: Java, Kotlin", "one or more of Java and Kotlin", "Java or Kotlin", "React, Angular or Vue"]) assert.ok(!has("One of two people. More of the following. Python, similar work", t), t);
  assert.ok(!has("One similar job", "React or similar"));
  assert.ok(!has("Skills: Python", "Python and Java"));
  assert.ok(!has("Skills: PostgreSQL", "SQL and Terraform"));
  assert.ok(!has("Skills: AWS", "one or more cloud platforms (Azure, GCP)"));
  assert.equal(coveredByTool("PostgreSQL and Git", "SQL and version control"), "PostgreSQL and Git");

  const gaps = (jd: string) => computeCoverage("Skills: Python", parseJdKeywords(`Requirements\n${jd}`)).gaps;
  assert.deepEqual(gaps("- Python or Java"), []);
  assert.deepEqual(gaps("- One or more of the following: Python, Java"), []);
  assert.deepEqual(gaps("- Kotlin or Java"), ["Kotlin", "Java"]);
  assert.deepEqual(gaps("- Python and Java"), ["Java"]);
  assert.deepEqual(gaps("- Python or Java\n- Python"), []);
  assert.ok(gaps("- Python or Java\n- Java").includes("Java"));
});

test("A/B testing is one thing, and a test in another line of work is not it", () => {
  for (const t of ["A/B testing", "running A/B tests", "A / B tests", "A/B/n testing", "support A/B tests or other experiments"]) {
    assert.ok(!has("Took blood samples for testing. Wrote pytest suites", t), t);
    assert.ok(has("Running A/B tests and other experiments on email subject lines", t), t);
  }
});

test("a denial reaches the whole list, and a beginner's line proves nothing", () => {
  for (const line of ["No AWS or Azure experience", "Not AWS, Azure or GCP", "I do not use AWS", "I don’t use AWS", "Never worked with AWS", "Without AWS", "Python (no Docker, no AWS)",
    "Limited exposure to AWS", "Currently exploring AWS", "Self-teaching AWS", "Would like to use AWS", "Skills to develop: AWS", "Skills to develop\nAWS", "Learning goals\nAWS, Docker", "Learning Terraform. AWS next.", "Aspiring AWS engineer"])
    assert.ok(!has(line, "Cloud platforms"), line);
  assert.ok(!has("I don't know Terraform", "Infrastructure as code"));
  for (const line of ["Not only AWS but Azure", "No Docker, but AWS daily", "No downtime across AWS releases", "Clear notes for non-technical staff on AWS", "Python (no Docker) and AWS"]) assert.ok(has(line, "Cloud platforms"), line);
});

test("names from other lines of work prove nothing", () => {
  for (const [cv, t] of [["Vue, Leeds\nCinema team member", "JavaScript frameworks"], ["Hotel Azure, Nice", "Cloud platforms"], ["Angular cheilitis care", "JavaScript frameworks"], ["Studied Selenium levels in soil", "Software testing"],
    ["Playwright and theatre director", "End-to-end testing"], ["Referees: Smith, Jenkins, Patel", "CI/CD"], ["Docker at Tilbury port", "Containers"], ["LLM International Business, 2020", "Large language models"]]) assert.ok(!has(cv, t), `${cv} / ${t}`);
  assert.ok(!has("Skills: AWS", "Salesforce Service and Experience Cloud"));
  assert.ok(has("Skills: AWS", "Experience of cloud platforms"));
});

test("the advert's own tool, its second requirement and what a list is about are all read", () => {
  for (const [cv, t] of [["PostgreSQL", "SQL (Oracle)"], ["GitHub Actions", "CI/CD (Bamboo)"], ["AWS", "Cloud platforms (OCI)"], ["AWS", "Cloud infrastructure (Terraform)"], ["AWS", "AWS and Azure cloud platforms"],
    ["Python", "one or more scripting languages (Python, Bash, etc.) and with Linux-based operating systems"], ["Python", "at least one of Java or Python, and Kubernetes"], ["Python", "one of Python or Java with Kafka"],
    ["AWS", "Cloud or infrastructure security"], ["AWS", "Cloud/network security"], ["AWS", "cloud, data, professional services or other major categories"], ["AWS", "selling developer tools, AI platforms, cloud infrastructure or similar products"],
    ["pytest", "specifying, testing, or managing secure Over-The-Air (OTA) firmware update mechanisms on connected devices"]]) assert.ok(!has(`Skills: ${cv}`, t), `${cv} / ${t}`);
  for (const [cv, t] of [["PostgreSQL", "relational databases (SQL)"], ["GitHub Actions", "continuous integration (CI)"], ["AWS", "cloud platforms (e.g., Azure, GCP)"], ["Python, Linux", "one or more scripting languages (Python, Bash) and Linux"],
    ["Python", "one or more of C++, Python or similar languages, ideally with open source work"], ["PostgreSQL", "SQL or other data querying tools"]]) assert.ok(has(`Skills: ${cv}`, t), `${cv} / ${t}`);
  // A tool still being learnt does not complete a pair.
  assert.ok(!has("Skills: Docker\nCurrently learning: Kubernetes", "containers and Kubernetes"));
});

test("a line under a learning heading is never shown as evidence", () => {
  const cv = MASTER.replace("React with Git", "Python").replace("Python, React, Git", "Python") + "\nCURRENTLY LEARNING\nReact, Terraform";
  const map = buildEvidenceMap({ required_skills: ["JavaScript frameworks"] }, cv, null, null);
  assert.equal(shownEvidence(map, cv, null, null).items[0].status, "gap");
  // Bold marks and spacing do not hide a line that does say it.
  const bold = MASTER.replace("in React with Git", "in **React**  with Git");
  assert.equal(shownEvidence(buildEvidenceMap({ required_skills: ["JavaScript frameworks"] }, bold, null, null), bold, null, null).items[0].status, "experience");
});

test("nothing named before is lost, and the lists keep their shape", () => {
  const terms = ["Python", "Docker", "REST APIs", "Kubernetes", "", 7, "constructor", "__proto__", "Python"];
  const r = matchCoverage(CV, terms);
  assert.deepEqual(r.matchedKeywords, matchAtsKeywords(CV, terms).matchedKeywords);
  assert.deepEqual(r.missedKeywords, matchAtsKeywords(CV, terms).missedKeywords);
  assert.equal(r.total, 7);
  assert.equal(coveredByTool(CV, "constructor"), null);
  assert.equal(coveredByTool(CV, "Python"), null);
  assert.equal(matchCoverage("", "x").total, 0);
});

test("the score line names the tool", () => {
  const cov = matchCoverage("PostgreSQL, Python", ["SQL", "Python", "Go"]);
  const s = reconcileAtsScore({ hits: ["SQL — named in the skills line"], misses: [], edits: [] }, cov, null);
  assert.deepEqual(s.hits, ["SQL: PostgreSQL on your CV", "Python"]);
  assert.equal(s.keyword_coverage, "2/3");
  // The model that suggests edits is told which words are not in the text.
  assert.match(renderBandBlock(cov, null), /Present: SQL \(not named; shown by PostgreSQL\), Python\n/);
});

const MASTER = "Alex Doe\nEXPERIENCE\nDeveloper | Oak Ltd\nJan 2023 - May 2024\n- Built the booking service in React with Git\nSKILLS\nPython, React, Git";
test("the guards are unchanged: a covered requirement may still not be written", () => {
  const asked = ["JavaScript frameworks", "Source control systems", "Git-based source control"];
  const analysis = { required_skills: asked };
  assert.deepEqual(matchCoverage(MASTER, asked).missedKeywords, []);
  const map = buildEvidenceMap(analysis, MASTER, null, null);
  assert.ok(map.items.length >= 2 && map.items.every((i) => i.status === "gap"), JSON.stringify(map.items));
  const before = JSON.stringify(map);

  // The screen's copy: shown with the line, and the map the guards read is not touched.
  const shown = shownEvidence(map, MASTER, null, null);
  assert.ok(shown.items.every((i) => i.status === "experience" && /React with Git/.test(i.evidence ?? "")));
  assert.deepEqual(classifyByRules(shown, MASTER).items, []);
  assert.equal(JSON.stringify(map), before);
  assert.match(renderEvidenceBlock(map), /NO EVIDENCE IN THE MASTER CV.*JavaScript frameworks/);

  // A drafted line that writes the term is caught as before.
  assert.deepEqual(supported(MASTER, null, asked), []);
  const copy = jdCopyTerms(analysis, map, [MASTER]);
  assert.ok(jdCopyHits("Engineer skilled in JavaScript frameworks.", "summary", copy).includes("JavaScript frameworks"));
  const s = checkSuggestions(["Add JavaScript frameworks to your skills line."], { sources: [MASTER], absentTerms: matchAtsKeywords(MASTER, asked).missedKeywords });
  assert.deepEqual(s.kept, []);
  assert.equal(s.needsEvidence.length, 1);
});

test("the guards are unchanged: a named skill the CV lacks is still refused", () => {
  const cv = MASTER.replace("React with Git", "PostgreSQL on AWS");
  const analysis = { required_skills: ["Azure", "MySQL"] };
  const map = buildEvidenceMap(analysis, cv, null, null);
  const check = checkClaims([{ where: "cv", text: "Built Azure services on MySQL" }], null, [cv], graftRules(map));
  assert.deepEqual(check.skillViolations.map((v) => v.skill).sort(), ["Azure", "MySQL"]);
  assert.deepEqual(shownEvidence(map, cv, null, null), map);
  assert.ok(!namesRequirement(cv, "JavaScript frameworks"));
  for (const t of ["Large Language Models", "SQL", "Infrastructure as code", "Version control"]) assert.equal(matchNamedKeywords(CV, [t]).matched, 0, t);
});

test("a tool the user is still learning covers nothing on the evidence list", () => {
  const map = buildEvidenceMap({ required_skills: ["JavaScript frameworks"] }, MASTER, null, null);
  const reg = (level: "learning" | "project") => ({ version: 1 as const, skills: [{ name: "React", level, confirmed: true }], confirmedAt: null, seededFrom: null });
  assert.equal(shownEvidence(map, MASTER, null, reg("learning")).items[0].status, "gap");
  assert.equal(shownEvidence(map, MASTER, null, reg("project")).items[0].status, "project");
});

test("only what reports may import coverage: no guard, no writer", () => {
  const allowed = new Set(["src/lib/smartMatch.ts", "src/lib/fitScore.ts", "src/lib/scoreChange.ts", "src/app/api/analyze/route.ts", "src/app/api/applications/route.ts",
    "src/app/api/tailor/route.ts", "src/app/api/tailor/smart/route.ts", "src/app/app/useTailor.tsx", "src/app/app/JobChecks.tsx"]);
  const files = (readdirSync("src", { recursive: true }) as string[]).map((f) => `src/${f}`).filter((f) => /\.tsx?$/.test(f));
  const users = files.filter((f) => /from "[^"]*\/coverage(?:\.ts)?"/.test(readFileSync(f, "utf8")));
  assert.deepEqual(users.sort(), [...allowed].sort());
  // In the tailor route the suggestions guard keeps the matcher that reads names only.
  assert.match(readFileSync("src/app/api/tailor/route.ts", "utf8"), /absentTerms: .*matchAtsKeywords\(finalText, t\)/);
});

test("long and hostile text is read quickly", () => {
  const n = 19_000;
  for (const bad of [" ".repeat(n), "-".repeat(n), "(".repeat(n), "[".repeat(n), "large ".repeat(n / 6), "one or ".repeat(n / 7), "LLM ".repeat(n / 4), "GitHub ".repeat(n / 7), "not ".repeat(n / 4), "a.".repeat(n / 2), "www.".repeat(n / 4), "x".repeat(n), "(,".repeat(n / 2), "no " + "a".repeat(n), "no a ".repeat(n / 5), "one of a or b, and ".repeat(n / 19), ") and ".repeat(n / 6), "n't ".repeat(n / 4)]) {
    for (const [cv, term] of [[`${bad}Git`, "Large language models and SQL"], [CV, `SQL ${bad}`], [CV, `${bad} or similar`], [CV, `one or more of ${bad}`]]) {
      const ms = bestOfThree(() => {
        matchCoverage(cv, [term, "Version control", "Cloud platforms"]);
      });
      assert.ok(ms < 100, `${ms.toFixed(0)} ms on ${JSON.stringify(bad.slice(0, 8))} / ${term.slice(0, 20)}`);
    }
  }
});
