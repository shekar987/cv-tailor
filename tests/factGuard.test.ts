import test from "node:test";
import assert from "node:assert/strict";
import {
  fixDegreeLabels, dropUnbackedTools, liftedSummaryPhrases, guardFacts, masterUndergrad,
  factGuardNotices, factGuardItemKey, normalizeFactGuard, FACT_GUARD_LABELS,
  keepOutOfLead, listNames, LEAD_SLOTS,
} from "../src/lib/factGuard.ts";
import { SKILLS_SHAPE } from "../src/lib/formatStyles/ids.ts";

const master = `ALEX MORGAN
EDUCATION
MSc Computer Science (with Industrial Placement) — University of Hartwell Jan 2025 – Jan 2027
BTech Computer Science — Riverside Institute of Technology Jul 2019 – Jul 2023
SKILLS
AI & LLM: Anthropic Claude API, LangChain, LlamaIndex, RAG
Cloud & DevOps: AWS (Lambda, SQS), Terraform, Docker
EXPERIENCE
Full Stack Engineer | Northgate Systems | Jul 2022 – Oct 2024
• Delivered 20+ production API modules using Python, FastAPI, React and TypeScript`;

// 29 Oct 2026: the extracted profile and a CareerSet summary said "BSc".
test("fixDegreeLabels: a degree label the master never uses goes back to the master's own", () => {
  assert.equal(masterUndergrad(master), "BTech");
  const r = fixDegreeLabels("BSc Computer Science", master);
  assert.equal(r.text, "BTech Computer Science");
  assert.deepEqual(r.fixed, ["BSc → BTech"]);
  assert.equal(fixDegreeLabels("MSc Computer Science", master).text, "MSc Computer Science");
  assert.equal(fixDegreeLabels("BTech Computer Science", master).fixed.length, 0);
  assert.equal(fixDegreeLabels("BSc Physics", "no degree here").text, "BSc Physics", "no master label: untouched");
});

test("dropUnbackedTools: an over-claimed tool the master never names leaves the skills; named ones stay", () => {
  const skills = "AI & LLM: Anthropic Claude API, OpenAI API, LangChain, RAG\nCloud & DevOps: AWS, Kubernetes, Terraform";
  const r = dropUnbackedTools(skills, master);
  assert.doesNotMatch(r.text, /OpenAI API/);
  assert.doesNotMatch(r.text, /Kubernetes/);
  assert.match(r.text, /Anthropic Claude API, LangChain, RAG/);
  assert.match(r.text, /AWS, Terraform/);
  assert.deepEqual(r.dropped.sort(), ["Kubernetes", "OpenAI API"]);
  const kept = dropUnbackedTools("Tools: OpenAI API, Docker", master + "\nOpenAI API");
  assert.match(kept.text, /OpenAI API/);
  assert.equal(dropUnbackedTools("OpenAI API, Docker", master).text, "Docker");
});

test("liftedSummaryPhrases: a JD phrase in the summary that the master never states is reported", () => {
  const jd = "Hike is representing a client building live translation technology. You'll do live translation AI development across the stack.";
  const summary = "Full Stack Engineer with live translation AI development and full-stack production experience at Northgate Systems.";
  const hits = liftedSummaryPhrases(summary, master, jd);
  assert.ok(hits.some((h) => h.includes("live translation")), JSON.stringify(hits));
  assert.deepEqual(liftedSummaryPhrases("Full Stack Engineer at Northgate Systems building Python services.", master, jd), []);
});

test("guardFacts: runs all three on the finished sections", () => {
  const g = guardFacts({ summary: "Engineer with a BSc and production FastAPI.", skills: "Python, OpenAI API, FastAPI" }, master, "FastAPI role");
  assert.equal(g.summary, "Engineer with a BTech and production FastAPI.");
  assert.equal(g.skills, "Python, FastAPI");
  assert.deepEqual(g.report.droppedTools, ["OpenAI API"]);
});

// ── The notice on /app (30 Oct) ────────────────────────────────────────────

test("factGuardNotices: one line per non-empty list, lifted phrases first; a clean run shows nothing", () => {
  const report = { degrees: ["BSc → BTech"], droppedTools: ["Kafka", "Azure"], roleStatus: [], roleStatusCheck: [], liftedPhrases: ["live translation ai"] };
  const notices = factGuardNotices(report);
  assert.deepEqual(notices.map((n) => n.kind), ["liftedPhrases", "droppedTools", "degrees"]);
  assert.equal(notices[0].label, "Wording taken from the job advert. Is it true for you?");
  assert.equal(notices[1].label, FACT_GUARD_LABELS.droppedTools);
  assert.deepEqual(notices[1].items, ["Kafka", "Azure"]);
  assert.deepEqual(factGuardNotices({ degrees: [], droppedTools: [], liftedPhrases: [], roleStatus: [], roleStatusCheck: [] }), [], "a clean tailor: no notice");
  assert.deepEqual(factGuardNotices(null), [], "an older result with no report");
});

test("factGuardNotices: an OK'd item leaves; a list with every item OK'd leaves", () => {
  const report = { degrees: ["BSc → BTech"], droppedTools: ["Kafka", "Azure"], liftedPhrases: [], roleStatus: [], roleStatusCheck: [] };
  const ok = new Set([factGuardItemKey("droppedTools", "Kafka")]);
  assert.deepEqual(factGuardNotices(report, ok).find((n) => n.kind === "droppedTools")?.items, ["Azure"]);
  ok.add(factGuardItemKey("droppedTools", "Azure"));
  ok.add(factGuardItemKey("degrees", "BSc → BTech"));
  assert.deepEqual(factGuardNotices(report, ok), []);
});

test("normalizeFactGuard re-bounds what the response or a stored workspace holds", () => {
  assert.equal(normalizeFactGuard(null), null);
  assert.equal(normalizeFactGuard("nope"), null);
  assert.deepEqual(normalizeFactGuard({ degrees: ["BSc → BTech", 3, " "], droppedTools: "Kafka", liftedPhrases: ["x".repeat(400)] }), {
    degrees: ["BSc → BTech"],
    droppedTools: [],
    liftedPhrases: ["x".repeat(160)],
    roleStatus: [],
    roleStatusCheck: [],
  });
});

// ── Tool guards (31 Oct, Chunk 6) ─────────────────────────────────────────

test("OpenAI API stays only when the user's skills list names it, not the master's prose", () => {
  const prose = master + "\n• Called the OpenAI API to summarise support tickets";
  const skills = "Technical Tools: Python | OpenAI API | FastAPI";
  // Prose alone: without a skills list the old rule keeps it; with the list it goes.
  assert.match(dropUnbackedTools(skills, prose).text, /OpenAI API/);
  const listed = dropUnbackedTools(skills, prose, ["Python", "FastAPI", "LangChain"]);
  assert.equal(listed.text, "Technical Tools: Python | FastAPI");
  assert.deepEqual(listed.dropped, ["OpenAI API"]);
  // Named in the list, as the item or as the vendor: kept.
  assert.match(dropUnbackedTools(skills, master, ["Python", "OpenAI API"]).text, /OpenAI API/);
  assert.match(dropUnbackedTools(skills, master, ["OpenAI"]).text, /OpenAI API/);
  assert.equal(listNames(["OpenAI GPT-4o"], "OpenAI API"), false, "another OpenAI product is not the API");
});

test("the list rule touches only OpenAI API; other tools still go by the master CV", () => {
  const r = dropUnbackedTools("Technical Tools: Kubernetes | Terraform | OpenAI API", master, ["Terraform", "Kubernetes"]);
  assert.deepEqual(r.dropped.sort(), ["Kubernetes", "OpenAI API"]);
  assert.equal(r.text, "Technical Tools: Terraform");
});

const TEN = ["Python", "TypeScript", "FastAPI", "React", "PostgreSQL", "AWS", "Docker", "Terraform", "Jest", "Redis"];

test("GitHub Actions never holds one of the first 8 Technical Tools: it moves to the end", () => {
  const flat = `Functional Competencies: API Design | Testing\nTechnical Tools: Python | GitHub Actions | ${TEN.slice(1).join(" | ")}`;
  const r = keepOutOfLead(flat);
  assert.deepEqual(r.fix, { moved: ["GitHub Actions"], dropped: [] });
  const tools = r.text.split("\n")[1].replace("Technical Tools: ", "").split(" | ");
  assert.equal(tools.indexOf("GitHub Actions"), tools.length - 1);
  assert.ok(tools.indexOf("GitHub Actions") >= LEAD_SLOTS);
  assert.equal(r.text.split("\n")[0], "Functional Competencies: API Design | Testing", "the competencies line untouched");
  // Already behind the lead slots: nothing moves.
  const late = `Technical Tools: ${TEN.join(" | ")} | GitHub Actions`;
  assert.equal(keepOutOfLead(late).text, late);
});

test("GitHub Actions in a list of 8 or fewer has no place behind the lead: it leaves", () => {
  const r = keepOutOfLead("Technical Tools: Python | GitHub Actions | FastAPI");
  assert.equal(r.text, "Technical Tools: Python | FastAPI");
  assert.deepEqual(r.fix.dropped, ["GitHub Actions"]);
});

test("the grouped CareerSet block: GitHub Actions moves to the end of Cloud & DevOps, out of the lead", () => {
  const grouped = [
    "Functional Competencies: API Design | Testing",
    "Technical Tools:",
    "Languages & Frameworks: Python, TypeScript, FastAPI, React",
    "Databases: PostgreSQL, Redis",
    "Cloud & DevOps: GitHub Actions, AWS, Docker, Terraform",
    "Testing: Jest, Pytest",
  ].join("\n");
  const r = keepOutOfLead(grouped, SKILLS_SHAPE.careerset);
  assert.deepEqual(r.fix, { moved: ["GitHub Actions"], dropped: [] });
  assert.match(r.text, /^Cloud & DevOps: AWS, Docker, Terraform, GitHub Actions$/m);
  assert.doesNotMatch(r.text, /^Other:/m, "no Other line needed");
});

test("GitHub Actions put first in the lead (another group) also lands in Cloud & DevOps", () => {
  const grouped = [
    "Technical Tools:",
    "Languages & Frameworks: GitHub Actions, Python, TypeScript, FastAPI, React",
    "Databases: PostgreSQL, Redis",
    "Cloud & DevOps: AWS, Docker",
    "Testing: Jest",
  ].join("\n");
  const r = keepOutOfLead(grouped, SKILLS_SHAPE.careerset);
  assert.match(r.text, /^Languages & Frameworks: Python, TypeScript, FastAPI, React$/m);
  assert.match(r.text, /^Cloud & DevOps: AWS, Docker, GitHub Actions$/m);
});

test("when the end of Cloud & DevOps is still a lead slot, the Other line takes it", () => {
  const grouped = ["Technical Tools:", "Languages & Frameworks: Python, TypeScript", "Cloud & DevOps: GitHub Actions, AWS", "Testing: Jest, Pytest, Playwright, Cypress, Vitest"].join("\n");
  const r = keepOutOfLead(grouped, SKILLS_SHAPE.careerset);
  assert.match(r.text, /^Cloud & DevOps: AWS$/m);
  assert.match(r.text, /^Other: GitHub Actions$/m);
});

test("Java leaves the skills unless the master CV names it; JavaScript is never mistaken for it", () => {
  const r = dropUnbackedTools("Technical Tools: Java | JavaScript | Python", master);
  assert.equal(r.text, "Technical Tools: JavaScript | Python");
  assert.deepEqual(r.dropped, ["Java"]);
  assert.match(dropUnbackedTools("Technical Tools: Java | Python", master + "\nJava").text, /Java \|/);
});

test("guardFacts runs the tool guards with the skills list and shape it is given", () => {
  const g = guardFacts(
    { summary: "Engineer.", skills: `Technical Tools: OpenAI API | GitHub Actions | ${TEN.join(" | ")}` },
    master + "\nUsed the OpenAI API once.",
    "",
    { skillNames: TEN }
  );
  assert.doesNotMatch(String(g.skills), /OpenAI API/);
  assert.deepEqual(g.report.droppedTools, ["OpenAI API"]);
  assert.deepEqual(g.leadTools.moved, ["GitHub Actions"]);
  assert.match(String(g.skills), /Redis \| GitHub Actions$/);
});

test("an unbacked tool that is a line's only item takes the line with it, and is reported", () => {
  const r = dropUnbackedTools("Technical Tools: JavaScript, Java, Python\nLanguages: Java\nTesting: Jest", "Python JavaScript Jest");
  assert.equal(r.text, "Technical Tools: JavaScript, Python\nTesting: Jest");
  assert.deepEqual(r.dropped, ["Java"]);
});

test("Remove targets one live summary sentence, preserving nearby edits and repeated wording", async () => {
  const { summarySentenceRange } = await import("../src/lib/factGuard.ts");
  const text = "Edited at North Ltd. since 2022. Built Live, Translation AI tools! Kept live translation AI.";
  const span = summarySentenceRange(text, "live translation ai");
  assert.ok(span);
  assert.equal(text.slice(0, span.start) + text.slice(span.end), "Edited at North Ltd. since 2022. Kept live translation AI.");
  const lower = "my edit. Live translation AI. another edit.";
  const middle = summarySentenceRange(lower, "live translation ai");
  assert.ok(middle);
  assert.equal(lower.slice(0, middle.start) + lower.slice(middle.end), "my edit. another edit.");
  assert.equal(summarySentenceRange("Already edited out.", "live translation ai"), null);
  assert.equal(summarySentenceRange("Built fast systems.", "fast system"), null);
  assert.deepEqual(summarySentenceRange("My live translation AI.", "live translation ai"), { start: 0, end: 23 });
});

import { compareDocumentFacts, type FinishedFacts } from "../src/lib/documentFacts.ts";
const history = `EXPERIENCE
Software Engineer | Oak (formerly Pine) | Jul 2022 – Present
- Built booking tools.
Software Engineer | Birch | Apr 2020 – Jun 2022
- Tested releases.
EDUCATION
BSc Computer Science | UEL | First Class Honours
CERTIFICATIONS
AWS Academy Cloud Foundations`;
const degree = {degree:"BSc Computer Science",institution:"UEL",note:"First Class",dates:""};
const saved = {education:[degree],certifications:["AWS Academy Cloud Foundations"]};
const checkFacts = (doc: FinishedFacts, hand:string[]=[], ok:string[]=[]) => compareDocumentFacts(history,saved,doc,hand,ok);

test("one employer, title and ordered pair of dates must match the same job", () => {
  for (const experience of ["Software Engineer | Oak | 07/2022 to Present","@@JOB@@Software Engineer | Pine@@July 2022 – Current","Software Engineer | Birch | 04/2020 - 06/2022"]) {
    assert.deepEqual(checkFacts({experience}).issues,[],experience);
  }
  for (const experience of ["Senior Software Engineer | Oak | Jul 2022 – Present","Software Engineer | Elm | Jul 2022 – Present","Software Engineer | Birch | Jul 2022 – Present","Software Engineer | Oak | Jul 2022 – Dec 2024"]) {
    const report = checkFacts({experience});
    assert.equal(report.held,true,experience);
    assert.equal(report.issues[0].line,experience);
    assert.match(report.issues[0].source,/Software Engineer/);
  }
});

test("the degree, institution and class stay together, without guessing acronyms", () => {
  const education = (change: Partial<typeof degree>) => checkFacts({education:[{...degree,...change}]});
  assert.equal(education({degree:"Bachelor of Science in Computer Science",note:"1st-class honours"}).held,false);
  for (const change of [{note:"Distinction"},{degree:"MSc Computer Science"},{degree:"BSc History"},{institution:"University of East London"}]) {
    assert.equal(education(change).held,true);
    assert.match(education(change).issues[0].source,/First Class/);
  }
  assert.equal(checkFacts({summary:"Graduated with Distinction."}).held,true);
});

test("certificates are checked even when extraction put the wrong name in the profile", () => {
  const name = "AWS Certified Cloud Practitioner";
  const report = compareDocumentFacts(history,{...saved,certifications:[name]},{certifications:[name]});
  assert.equal(report.held,true);
  assert.equal(report.issues[0].line,name);
  assert.equal(report.issues[0].source,"AWS Academy Cloud Foundations");
  assert.equal(checkFacts({certifications:saved.certifications}).held,false);
});

test("a hand edit warns and its confirmation only covers that exact fact on this run", () => {
  const doc = {certifications:["New badge"]};
  const key = checkFacts(doc).issues[0].key;
  assert.equal(checkFacts(doc,[key]).held,false);
  assert.equal(checkFacts(doc,[key]).issues[0].manual,true);
  assert.deepEqual(checkFacts(doc,[key],[key]).issues,[]);
  assert.equal(checkFacts(doc,[],[key]).held,true);
  assert.equal(checkFacts({...doc,coverLetter:"I worked at Elm."},[key],[key]).held,true);
});

test("letter employment and certificates are checked without mistaking the target for a past job", () => {
  for (const coverLetter of ["I worked as a Senior Software Engineer at Oak.","I worked at Elm.","At Oak, I built booking tools from May 2020 to Present.","I hold the AWS Certified Cloud Practitioner certification.","I joined Oak in July 2021."]) {
    const report = checkFacts({coverLetter});
    assert.equal(report.held,true,coverLetter);
    assert.equal(report.issues[0].line,coverLetter);
  }
  assert.equal(checkFacts({coverLetter:"I am applying for the Developer role at Elm.\nI worked as a Software Engineer at Oak from July 2022 to Present."}).held,false);
});

test("a scan without usable facts warns without blocking", () => {
  const report = compareDocumentFacts("???",saved,{experience:"Analyst | X | 2020 – 2025",certifications:["New badge"]});
  assert.equal(report.held,false);
  assert.equal(report.notice,"We could not check dates and titles");
});

test("degree dates use the same month rules and the class belongs to that degree", () => {
  const main = history.replace("BSc Computer Science | UEL | First Class Honours",
    "UEL\nBSc Computer Science (Hons) | Sep 2018 – Jun 2021\nFirst Class Honours\nMSc Data | Elm | Distinction");
  const verify = (note:string) => compareDocumentFacts(main,saved,{education:[{...degree,dates:"09/2018 to 06/2021",note}]});
  assert.equal(verify("First-class honours").held,false);
  assert.equal(verify("Distinction").held,true);
});

test("two-line job headings, reversed dates and an unsupported employer alias", () => {
  for (const experience of ["Lead Engineer | Oak\nJul 2022 – Present","Software Engineer | Birch | Jun 2022 – Apr 2020","Software Engineer | Birch (Elm) | Apr 2020 – Jun 2022"]) {
    assert.equal(checkFacts({experience}).held,true,experience);
  }
});

test("check past jobs in letters in either order, without treating availability as employment", () => {
  for (const coverLetter of ["I worked at Oak as a Senior Engineer.","I was promoted to Lead Engineer at Oak.","I worked as a Software Engineer at Oak from February 2021 to Present.","I hold a BSc in History.","I earned the Google Data Analytics Certificate."]) {
    assert.equal(checkFacts({coverLetter}).held,true,coverLetter);
  }
  for (const coverLetter of ["I am available for work from September 2027.","At Oak, I built booking tools.","I hold a BSc in Computer Science.","I worked at Oak as a Software Engineer."]) {
    assert.equal(checkFacts({coverLetter}).held,false,coverLetter);
  }
});

test("personal job and date claims are distinct from the target role, greeting and availability", () => {
  for (const coverLetter of ["I was a Senior Software Engineer.","From June 2018 to July 2019 I worked in support.","My role at Elm involved testing.","I was a developer at Elm.","I am a Certified Kubernetes Administrator."]) {
    assert.equal(checkFacts({coverLetter}).held,true,coverLetter);
  }
  for (const coverLetter of ["At present, I build applications.","I was responsible for maintaining the dashboard.","27 December 2026","I am applying for a Senior Engineer position at Elm.","I am available immediately for full-time employment."]) {
    assert.equal(checkFacts({coverLetter}).held,false,coverLetter);
  }
});
test("in a CV with two roles, a role with removed dates is flagged", () => {
  assert.equal(checkFacts({experience:"Software Engineer | Oak |"}).held,true);
  assert.equal(checkFacts({experience:"Software Engineer | Oak"}).held,true);
});

test("letter: a current employer and a degree class need evidence even alongside the vacancy", () => {
  for (const coverLetter of ["I currently work at Elm.","I worked at Elm and am applying for this position.","I have been working at Elm since July 2022.","I graduated with an upper second."]) {
    assert.equal(checkFacts({coverLetter}).held,true,coverLetter);
  }
  assert.equal(checkFacts({coverLetter:"I currently work at Oak."}).held,false);
  assert.equal(checkFacts({coverLetter:"I am applying for the Software Engineer position at Elm."}).held,false);
});

// Ordinary sentences a letter is full of. Holding one of these locks a true document.
test("a letter about the applicant, the employer and the advert is not held", () => {
  for (const coverLetter of [
    "At Elm, engineers own their services end to end, and that is how I like to work.",
    "At your company I would start with the API layer.",
    "At scale, small changes in a query matter.",
    "As a software engineer at Oak, I improved response times.",
    "I worked as a software engineer at Birch between 2020 and 2022.",
    "I am a software engineer with two years of production Python.",
    "I am a full-stack and AI engineer with Python experience.",
    "I'm a full-stack engineer who likes small teams, and I’m a quick learner.",
    "I was the lead on a project that cut load time.",
    "I served as the on-call engineer for the API service.",
    "I worked as part of an Agile team at Birch.",
    "I worked for a year with a banking client.",
    "I would like to work as a Software Engineer at Elm.",
    "As a Software Engineer at Elm, I would own the booking API.",
    "Working at Elm would let me do this every day.",
    "I left India in 2025 to study in London.",
    "I am keen to earn the AWS Certified Developer certification.",
    "I achieved a merit-based scholarship.",
    "Your team includes engineers with a PhD.",
    "I joined Birch in 2020 and left in June 2022.",
  ]) assert.deepEqual(checkFacts({coverLetter}).issues,[],coverLetter);
});

test("a sentence that may be right can be confirmed, an unknown certificate or class cannot", () => {
  const letter = {coverLetter:"I worked at Oak as a Backend Engineer."};
  const [issue] = checkFacts(letter).issues;
  assert.equal(issue.confirm,true);
  assert.equal(checkFacts(letter).held,true);
  assert.deepEqual(checkFacts(letter,[],[issue.key]).issues,[]);
  for (const doc of [{certifications:["AWS Certified Cloud Practitioner"]},{education:[{...degree,note:"Distinction"}]},{coverLetter:"I hold the AWS Certified Cloud Practitioner certification."}]) {
    const [hard] = checkFacts(doc).issues;
    assert.equal(hard.confirm,false);
    assert.equal(checkFacts(doc,[],[hard.key]).held,true);
  }
});

test("a line that is word for word in the main CV is never questioned", () => {
  const main = history.replace("EDUCATION","Freelance Developer | 2018 – 2019\n- Built shops.\nEDUCATION");
  assert.equal(compareDocumentFacts(main,saved,{experience:"Freelance Developer | 2018 – 2019\n- Built shops."}).held,false);
});

test("the same certificate or job in another layout is not a mistake; every changed one is still held", () => {
  const main = "EXPERIENCE\nFull Stack Engineer | Acme Labs, Leeds Jul 2022 – Oct 2024\n- Built 3 booking tools for shops.\nCERTIFICATIONS\nAWS Certified AI Practitioner | NPTEL: Machine Learning | NPTEL: Deep Learning\nJava for C Developers - Oakline Academy";
  const held = (doc: FinishedFacts) => compareDocumentFacts(main, null, doc).held;
  for (const name of ["Deep Learning (NPTEL)", "Deep Learning – NPTEL", "Deep Learning - NPTEL", "Deep Learning -NPTEL", "NPTEL: Deep Learning", "NPTEL — Machine Learning", "Java for C Developers (Oakline Academy)"])
    assert.equal(held({ certifications: [name] }), false, name);
  for (const name of ["Advanced Deep Learning (NPTEL)", "Deep Learning (Coursera)", "Deep Learning (NPTEL, Elite)", "Reinforcement Learning – NPTEL", "AWS Certified Cloud Practitioner", "C for Java Developers (Oakline Academy)", "Machine Learning, Deep Learning"])
    assert.equal(held({ certifications: [name] }), true, name);
  for (const head of ["Full Stack Engineer — Acme Labs | Jul 2022 – Oct 2024", "Full Stack Engineer | Acme Labs | 07/2022 to 10/2024", "Full Stack Engineer — Acme Labs  Jul 2022 – Oct 2024", "Full Stack Engineer | Acme Labs, Leeds | Jul 2022 – Oct 2024"])
    assert.equal(held({ experience: head }), false, head);
  for (const head of ["Full Stack Engineer — Acme Labs | Jul 2022 – Sep 2024", "Lead Full Stack Engineer — Acme Labs | Jul 2022 – Oct 2024", "Full Stack Engineer — Elm Labs | Jul 2022 – Oct 2024", "Full Stack Engineer (Full-Time, 2 years) — Acme Labs | Jul 2022 – Oct 2024"])
    assert.equal(held({ experience: head }), true, head);
});
