// 2 Jan 2027, from the review of 20 days of use. Each test is a fault that was seen on a real advert, message or row.
// The names here are made up.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { toBritish } from "../src/lib/britishSpelling.ts";
import { checkOutreach } from "../src/lib/outreachCheck.ts";
import { checkCvAbTag } from "../src/lib/applicationLog.ts";
import { compareGates, detectGates, EMPTY_ELIGIBILITY, type Eligibility } from "../src/lib/knockouts.ts";
import { runRules } from "../src/lib/jd/rules.ts";
import { triageJd, buildTriageProfile } from "../src/lib/triage/jdTriage.ts";
import { theirYears } from "../src/lib/yearsLimit.ts";
import { mergeClaims, normalizeClaims, raiseGuesses, seedClaimsFromCv } from "../src/lib/claims.ts";
import { buildEvidenceMap } from "../src/lib/evidenceMap.ts";

const MASTER = `Software Engineer | Acme Systems | Jul 2022 – Oct 2024
• Built 20 API modules with Python and FastAPI
Projects
PayTrack (personal portfolio project)
• Covered by 192 tests
Education
MSc Computer Science, University of Example Jan 2025 – Jan 2027`;
const check = (text: string, extra = {}) => checkOutreach({ text, kind: "dm", masterText: MASTER, ...extra });

describe("a scheme keeps its name", () => {
  it("leaves a word that is already British alone", () => {
    for (const text of ["I am applying for the Graduate Programme 2027.", "GRADUATE PROGRAMME", "training programmes", "the graduate programme, the training programme and the programme manager"]) {
      const result = toBritish(text);
      assert.equal(result.text, text);
      assert.deepEqual(result.changes, []);
    }
  });
  it("still respells the American form once", () => {
    assert.equal(toBritish("the Graduate Program and two training programs").text, "the Graduate Programme and two training programmes");
    assert.equal(toBritish(toBritish("a graduate program").text).text, "a graduate programme");
  });
});

describe("a message with a date in it", () => {
  const codes = (text: string, extra = {}) => { const r = check(text, extra); return [...r.blocks, ...r.warns].map((f) => f.code); };
  it("reads a day of the month and a job reference as neither a claim nor a number of engineers", () => {
    assert.deepEqual(codes("I sent my CV on 27 November for the AI Engineer role in London. Is the role still open?"), []);
    assert.deepEqual(codes("Thank you for the call on 21 December about the AI Engineer role (25940). Is there any news?"), []);
    assert.deepEqual(codes("My note of 3rd March about the Python engineer role may have been lost."), []);
  });
  it("still asks about a number that is a claim", () => {
    assert.ok(codes("I led 27 engineers on the platform.").includes("unsupported_number"));
    assert.ok(codes("I wrote 250 automated tests in May for the team.").includes("unsupported_number"));
  });
  it("knows the numbers in the projects, not only in the main text", () => {
    assert.ok(codes("PayTrack has 1,296 tests passing.").includes("unsupported_number"));
    assert.ok(!codes("PayTrack has 1,296 tests passing.", { projectsText: "PayTrack\n• 1,296 automated tests" }).includes("unsupported_number"));
  });
  it("lets the writer name another month near the degree, and the month on the CV", () => {
    assert.deepEqual(codes("In October you said I could get in touch once my MSc was finished."), []);
    assert.deepEqual(codes("I finished my MSc Computer Science on 22 January."), []);
    assert.deepEqual(codes("My MSc finishes in January 2027."), []);
  });
  it("still stops a month that is not on the CV, and a wrong year", () => {
    assert.ok(codes("I finish my MSc in June.").includes("degree_month"));
    assert.ok(codes("MSc, January 2028.").includes("degree_month"));
    assert.ok(codes("I am graduating in September.").includes("degree_month"));
    assert.ok(codes("I finish my MSc in January of 2028.").includes("degree_month"));
    assert.ok(codes("In June we finish the MSc.").includes("degree_month"));
  });
  it("takes only the month the degree ends, from its own line, and reads every month in the message", () => {
    const cv = MASTER.replace("Jan 2025 – Jan 2027", "Sep 2024 – Jan 2026") + "\nTeam Lead, PaperTrail (MSc Industrial Placement) Jun 2025 – Present";
    const says = (text: string) => checkOutreach({ text, kind: "dm", masterText: cv }).blocks.some((f) => f.code === "degree_month");
    assert.ok(!says("I finish my MSc in January 2026."));
    assert.ok(checkOutreach({ text: "I finish my MSc in June.", kind: "dm", masterText: MASTER + "\nBTech, graduated June 2022" }).blocks.some((f) => f.code === "degree_month"));
    for (const text of ["I finish my MSc in September.", "I finish my MSc in June.", "In January I hand in my MSc, which ends in June.", "In October you told me to write once my MSc ends in June."]) assert.ok(says(text), text);
  });
  it("does not let a claim hide behind a date or a reference", () => {
    for (const text of ["In my last job 50000 users relied on my API.", "In that role 12000 customers used my code.", "In May 30 clients moved to the API I built.", "In my last job 10000 visitors a day used the site.", "I grew the product to (50000) users.", "My API serves many users (120000) each day."]) {
      assert.ok(codes(text).includes("unsupported_number"), text);
    }
  });
  it("answers at once on a long run of spaces", () => {
    const start = Date.now();
    check("job" + " ".repeat(20_000) + "role" + " ".repeat(20_000));
    assert.ok(Date.now() - start < 1000);
  });
});

describe("the CV reference of a test with a name", () => {
  it("takes a letter or a name after AB:", () => {
    for (const ref of ["cv.pdf | AB:A", "cv.pdf | AB:EXP-TOP", "cv.pdf | AB:CV-CON, CH:workday"]) {
      assert.deepEqual(checkCvAbTag({ source: "manual", role: "Engineer", cvReference: ref }), { ok: true, cvReference: ref });
    }
  });
  it("still needs one", () => {
    for (const ref of ["cv.pdf", "cv.pdf | AB:", "cv.pdf | AB:exp", "cv.pdf | AB:-", ""]) {
      assert.equal(checkCvAbTag({ source: "manual", role: "Engineer", cvReference: ref }).ok, false, ref);
    }
  });
});

describe("years that are not asked of anyone", () => {
  const ME: Eligibility = { ...EMPTY_ELIGIBILITY, yearsExperience: 2 };
  const ADVERT = `Software Engineering Graduate 2027
Programme Overview Start Date: Early September 2027 Duration: 2 years (Fixed-term, full-time) Location: Hatfield
About us
With over 20 years of experience in the online grocery industry and a portfolio of patented technologies, we strive to transform the service standards of grocery ecommerce.
About you
Be a logical thinker with a passion for quality coding.`;
  it("does not turn the employer's own history into a knockout", () => {
    assert.ok(!compareGates(detectGates(ADVERT), ME).some((v) => v.gate.category === "years"));
    assert.ok(!runRules(ADVERT).red_flags.some((f) => f.code === "YEARS_3_PLUS"));
    assert.ok(!triageJd(ADVERT, buildTriageProfile(ME, MASTER)).hits.some((h) => h.rule === "years" || h.rule === "years_review"));
  });
  it("knows whose years they are", () => {
    for (const text of ["With over 20 years of experience in retail, we build tills.", "With 70,000 partners and 25+ years of experience, Oakline is the market leader.", "With 25+ years of experience and 300 engineers, Oakline is the market leader."]) assert.equal(theirYears(text), true, text);
    for (const text of ["With over 5 years of experience in retail, you will lead the team.", "With 3 years of experience, candidates can apply.", "5 years of experience in retail", "With at least 4 years of experience you join us."]) assert.equal(theirYears(text), false, text);
  });
  it("keeps a rule that only opens like an employer's history", () => {
    for (const text of ["Over 5 years of experience with Java, Kotlin is a plus", "With 5+ years of experience in React, TypeScript is a bonus", "With over 5 years of backend experience, we see this as a senior role", "With 12 years of experience in Java, Kotlin is a plus", "With 10+ years of experience, Senior Engineers are trusted to own whole services", "Experience duration: 5 years"]) {
      assert.equal(theirYears(text), false, text);
      assert.ok(triageJd(`Requirements:\n- ${text}`, buildTriageProfile(ME, MASTER)).hits.some((h) => h.rule === "years"), text);
    }
  });
  it("still reads what it asks for", () => {
    const asks = ADVERT.replace("Be a logical thinker", "You have 5 years of experience with Java. Be a logical thinker");
    assert.ok(compareGates(detectGates(asks), ME).some((v) => v.gate.category === "years" && v.verdict === "hard"));
    assert.ok(runRules(asks).red_flags.some((f) => f.code === "YEARS_3_PLUS"));
    assert.ok(triageJd(asks, buildTriageProfile(ME, MASTER)).hits.some((h) => h.rule === "years"));
    assert.ok(triageJd("Requirements:\n- 2 years of experience with Python", buildTriageProfile(ME, MASTER)).hits.some((h) => h.rule === "years_review"));
  });
});

describe("the Experience section of a CV", () => {
  const SKILLS = "SKILLS\nPython, React, Figma\n";
  const WORK = "• Built services in Python and React";
  const levels = (cv: string) => seedClaimsFromCv(cv).skills.map((s) => `${s.name} ${s.level}`).join(", ");
  const USED_AT_WORK = "Python production, React production, Figma project";
  it("goes on past an employer, a job title or a date on a line of its own", () => {
    for (const job of [
      "Team Lead, PaperTrail (MSc Industrial Placement) Jun 2026 – Present\nUniversity of Example",
      "Software Engineer\nAcme Systems\nJan 2022 – Present",
      "Acme Systems\nSoftware Engineer\nJan 2022 – Present",
      "HSBC\nSoftware Engineer, Jan 2022 – Present",
      "ACME GROUP\nSoftware Engineer\nJan 2022 – Present",
    ]) {
      assert.equal(levels(`${SKILLS}EXPERIENCE\n${job}\n${WORK}\nPROJECTS\nPayTrack\n- Figma`), USED_AT_WORK, job);
      assert.equal(levels(`Skills\nPython, React, Figma\nExperience\n${job}\n${WORK}\nEducation\nBSc, University of Example`), USED_AT_WORK, job);
    }
  });
  it("ends where another part of the CV starts", () => {
    for (const part of ["PROJECTS", "HACKATHONS", "Community work", "Hobbies", "Education", "VOLUNTEERING", "Final Year Project", "Open Source", "Dissertation", "Academic History",
      "Professional Development", "Extra-curricular Activities", "Online Courses", "Community", "Currently Learning", "Personal Work", "Apps", "STUDENT SOCIETIES", "GAME JAMS", "Anything Else"]) {
      const capitals = part === part.toUpperCase();
      const cv = `${capitals ? "SKILLS" : "Skills"}\nPython, React, Figma\n${capitals ? "EXPERIENCE" : "Experience"}\nEngineer | Acme | 2022 – 2024\n• Ran a shop\n${part}\n${WORK}`;
      assert.ok(!/Python production|React production/.test(levels(cv)), part);
      // A dated role under it is no job either: "STUDENT SOCIETIES / President, Coding Society, 2021 – 2022".
      if (part !== "Anything Else") assert.ok(!/Python production|React production/.test(levels(cv.replace(`\n${part}\n`, `\n${part}\nTeam Lead, Coding Society, 2021 – 2022\n`))), part + ", dated");
    }
  });
  it("needs the skill's own name, or work that can be nothing else", () => {
    const level = (skill: string, line: string) => seedClaimsFromCv(`SKILLS\n${skill}, Figma\nEXPERIENCE\nAnalyst | Acme | 2022 – 2024\n• ${line}`).skills[0]?.level;
    assert.equal(level("SQL", "Tuned PostgreSQL queries"), "production");
    assert.equal(level("REST API design", "Delivered 20 API modules in FastAPI"), "production");
    for (const [skill, line] of [["SQL", "Raised purchase orders in Oracle"], ["Test automation", "Ran manual testing of each release"], ["Unit testing", "Tested fire alarms each week"], ["API design", "Stayed with the rest of the team"]]) {
      assert.equal(level(skill, line), "project", `${skill}: ${line}`);
    }
  });
  it("counts a name that is also an everyday word only where it is written as a name", () => {
    const level = (skill: string, line: string) => seedClaimsFromCv(`SKILLS\n${skill}, Typing\nEXPERIENCE\nAssistant | Acme | 2022 – 2024\n• ${line}`).skills[0]?.level;
    const everyday: Record<string, string[]> = {
      REST: ["Worked with the rest of the team to plan releases"],
      Go: ["Helped the service go live in two weeks", "Go live support for forty shops", "Go and see customers each week"],
      Make: ["Took care to make each release safe", "Make and receive calls each day"],
      Spring: ["Joined the group in Spring 2024 and led the move", "Spring intake: planned the timetable"],
      Swift: ["Gave swift answers to customers"], Rust: ["Removed rust from the machines"], Jest: ["Said it in jest at the start"],
      Express: ["Wrote the express delivery guide", "Looked after American Express accounts"],
      React: ["Trained staff to react to incidents", "React to incidents within the hour"], "React.js": ["Trained staff to react to incidents"],
      Node: ["Added a node to the cluster"], "Node.js": ["Added a node to the cluster"], Notion: ["Challenged the notion that it was slow"],
      Excel: ["Coached new starters to excel in their roles"], Word: ["Grew sales by word of mouth"], Outlook: ["Reviewed the outlook for the next quarter"],
      Access: ["Managed access to the building", "Led Identity and Access Management for two sites", "Access and inclusion officer for the site"],
      Teams: ["Worked with teams across two sites", "Led the Sales Teams", "Trained Sales, Support and Marketing Teams, then the board"],
      Pages: ["Wrote Landing Pages"], Monday: ["Opened the shop on Monday, Friday and Sunday"], Next: ["Sold clothes at Next in Leeds"],
    };
    const named: Record<string, string[]> = {
      REST: ["Built REST services for bookings", "Built restful APIs in Python"],
      Go: ["Wrote Go services for payments", "Wrote payment services in golang", "Go, PostgreSQL, Docker", "Services in Go."],
      Spring: ["Built booking services with Spring and Kafka", "Built services in spring boot"], Swift: ["iOS app (Swift)"], Jest: ["Covered it with Jest tests"],
      Express: ["Built the API with Node and Express"], "Express.js": ["Built the API with express.js"], Spark: ["Ran daily jobs on Apache spark"],
      React: ["Built the booking page in React", "React, TypeScript, Node.js", "Tech: React, TypeScript", "Built react components for the site", "React and Node for the booking site"],
      "React.js": ["Built the booking page in React"], "Node.js": ["Built services in node.js", "Built services in Node"], "Next.js": ["Built the site in Next.js"],
      Excel: ["Built reports in Excel each week", "Kept excel spreadsheets of stock", "Excel and PowerPoint reports for the board"], "Microsoft Excel": ["Built reports in Excel each week"],
      Word: ["Wrote letters in Microsoft Word", "Used Word and Excel each day"], Access: ["Used Excel, Access and Word each day", "Databases (Access, MySQL)"],
      Teams: ["Ran calls on Microsoft Teams", "Used Excel, Teams and Word", "Tools: Teams, Excel"], Monday: ["Ran the board on monday.com"],
      Python: ["Wrote python scripts for the reports"], SQL: ["Wrote sql reports"],
    };
    for (const [skill, lines] of Object.entries(everyday)) for (const line of lines) assert.equal(level(skill, line), "project", `${skill}: ${line}`);
    for (const [skill, lines] of Object.entries(named)) for (const line of lines) assert.equal(level(skill, line), "production", `${skill}: ${line}`);
  });
  it("does not take a skill from an employer, a job title or another thing of the same name", () => {
    const level = (skill: string, job: string) => seedClaimsFromCv(`SKILLS\n${skill}, Typing\nEXPERIENCE\n${job}`).skills[0]?.level;
    const atAcme = (line: string) => `Assistant | Acme | 2022 – 2024\n• ${line}`;
    for (const [skill, job] of [
      ["Next.js", "Sales Assistant | Next | Jun 2021 – Sep 2022\n• Served customers"], ["Next.js", "Sales Assistant, Next, Leeds\nJun 2021 – Sep 2022\n• Served customers"],
      ["Express.js", "Shift Manager | Tesco Express | 2020 – 2022\n• Led a team"], ["Express.js", atAcme("Ran the Tesco Express in Leeds")],
      ["Postman", "Postman | Royal Mail | 2019 – 2021\n• Delivered letters"], ["Go", "Assistant | GO Outdoors | 2019 – 2021\n• Sold tents"],
      ["Go", atAcme("Led Go Live for 40 shops")], ["Go", "Assistant | Acme | 2022 – 2024\n● Go live support for 40 shops"], ["Go", atAcme("LED GO LIVE FOR 40 SHOPS")], ["Go programming", atAcme("Helped it go live")],
      ["Node.js", atAcme("Watched the servers with Grafana and Node Exporter")], ["Node.js", atAcme("Added a Kubernetes Node each month")],
      ["REST APIs", atAcme("Worked with the rest of the team")], ["REST", atAcme("TRAINED THE REST OF THE TEAM")], ["React JS", atAcme("Trained staff to react to incidents")],
      ["Next.js", "Sales Assistant | Next | Summer 2021\n• Served customers"], ["Next.js", "Sales Assistant, Next, Leeds\n• Served customers"], ["Next.js", atAcme("Sold to Zara, Next and River Island")],
      ["REST API integration", atAcme("Worked with the rest of the team")], ["REST/GraphQL", atAcme("Worked with the rest of the team")], ["REST Assured", atAcme("Built REST APIs in Python")],
      ["Spring", atAcme("Completed a Spring Week at a bank")], ["Swift", atAcme("Processed SWIFT and CHAPS payments")],
    ]) assert.equal(level(skill, job), "project", `${skill}: ${job}`);
    for (const [skill, job] of [
      ["Postman", atAcme("Tested APIs with Postman")], ["REST", atAcme("Built RESTful services")], ["REST APIs", atAcme("Built REST APIs in Python")], ["REST API design", atAcme("Delivered 20 API modules in FastAPI")],
      ["Go", atAcme("Built Go-based services")], ["Go (Golang)", atAcme("Wrote services in Go")], ["React", atAcme("Tech: React 18, TypeScript")], ["Next.js", atAcme("Built the site in Next JS")],
      ["Go", atAcme("Go microservices for payments")], ["React", atAcme("React front end for bookings")], ["Node.js", atAcme("Node backend for the app")],
      ["React", atAcme("Used React to build dashboards")], ["Go", atAcme("Wrote scripts in Go to automate releases")], ["Spring", atAcme("Moved the service to Spring 5")], ["REST/GraphQL", atAcme("Built GraphQL APIs")], ["RESTful web services", atAcme("Built RESTful services")],
      ["React", "Software Engineer | Acme | 2022 – 2024\nBuilt React and Node services for payments."], ["Node.js", "Software Engineer\nAcme\n2022 – 2024\nBuilt React and Node services for payments."],
      ["React", "Software Engineer | Acme | 2022 – 2024\nTech: React, Node, PostgreSQL\n• Built services"], ["React", "Software Engineer | Acme | 2022 – 2024\nReact, Node.js, PostgreSQL\n• Built services"],
    ]) assert.equal(level(skill, job), "production", `${skill}: ${job}`);
  });
  it("puts a job's own work down as work in the evidence, not as a project", () => {
    const cv = `${SKILLS}EXPERIENCE\nSoftware Engineer\nAcme Systems\nJan 2022 – Present\n${WORK}`;
    const items = buildEvidenceMap({ required_skills: ["Python"] }, cv, null, seedClaimsFromCv(cv)).items;
    assert.deepEqual(items.map((i) => [i.term, i.status]), [["Python", "experience"]]);
  });
  it("corrects a stored level that was our own guess, and never one the user set", () => {
    const cv = `${SKILLS}EXPERIENCE\nSoftware Engineer\nAcme Systems\nJan 2022 – Present\n${WORK}`;
    const stored = normalizeClaims({ skills: [
      { name: "Python", level: "project", confirmed: false }, { name: "React", level: "project", confirmed: true },
      { name: "Figma", level: "project", confirmed: false }, { name: "Rust", level: "learning", confirmed: false },
    ], confirmedAt: null, seededFrom: "x" })!;
    const raised = raiseGuesses(stored, cv);
    assert.deepEqual(raised.skills.map((s) => [s.name, s.level]), [["Python", "production"], ["React", "project"], ["Figma", "project"], ["Rust", "learning"]]);
    assert.equal(raised.seededFrom, "x");
    assert.equal(raiseGuesses(raised, cv), raised);
    assert.equal(raiseGuesses(stored, ""), stored);
    assert.equal(raiseGuesses(null, cv), null);
  });
  it("takes back a work level whose only evidence was an everyday word", () => {
    const cv = "SKILLS\nGo, Rust, Python\nEXPERIENCE\nAssistant | Acme | 2022 – 2024\n• Helped the service go live and kept rust off the machines";
    const stored = normalizeClaims({ skills: [
      { name: "Go", level: "production", confirmed: false }, { name: "Rust", level: "production", confirmed: true }, { name: "Python", level: "production", confirmed: false },
    ], confirmedAt: null, seededFrom: "x" })!;
    const expected = [["Go", "project"], ["Rust", "production"], ["Python", "production"]];
    assert.deepEqual(raiseGuesses(stored, cv).skills.map((s) => [s.name, s.level]), expected);
    assert.deepEqual(mergeClaims(stored, seedClaimsFromCv(cv)).skills.map((s) => [s.name, s.level]), expected);
    assert.equal(raiseGuesses(stored, ""), stored);
  });
});
