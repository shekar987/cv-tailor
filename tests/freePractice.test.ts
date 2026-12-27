import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  answerNotes,
  buildFreeQuestions,
  checkStar,
  extractRequirements,
  parseBulletsFromText,
  extractProjectNames,
  practiceSummary,
  WORDS_ONLY_LINE,
  type FreeBullet,
} from "../src/lib/freePractice.ts";

// ── Fictional test data ───────────────────────────────────────────────────────

const FICTIONAL_JD = `
Software Engineer — TechCorp (London)

We are looking for a Software Engineer to join our platform team.

Requirements:
- Experience with React and TypeScript for building user interfaces
- Knowledge of Node.js and RESTful API design
- Familiarity with AWS (EC2, S3, Lambda)
- Background in writing automated tests (Jest, Playwright)
- Experience building CI/CD pipelines (GitHub Actions, Jenkins)

Nice to have:
- Docker and Kubernetes knowledge
- GraphQL experience

What we offer:
- Competitive salary
- Remote-first culture
`.trim();

const FICTIONAL_EXPERIENCE_TEXT = `
Software Engineer | Acme Digital | Jan 2024 – Present
• Built a React dashboard for real-time analytics, reducing page load time by 35%
• Designed and implemented RESTful APIs in Node.js serving 50 k requests per day
• Set up CI/CD pipelines using GitHub Actions, cutting release time from 4 h to 20 min

Junior Developer | StartupXYZ | Jul 2022 – Dec 2023
• Developed automated test suites with Jest, achieving 90% code coverage
• Migrated legacy services to AWS Lambda, saving £8 k per month in compute costs
• Collaborated with the design team to implement accessible React components
`.trim();

const FICTIONAL_PROJECTS_TEXT = `
Ridex App (React, Node.js, 2023)
• Full-stack ridesharing prototype with real-time location tracking
• Integrated Google Maps API and Socket.io for live driver updates

DataViz (D3.js, Python, 2022)
• Interactive data visualisation tool for UK election results
• Processed 500 MB of CSV data with a custom ETL pipeline
`.trim();

const FICTIONAL_BULLETS: FreeBullet[] = parseBulletsFromText(FICTIONAL_EXPERIENCE_TEXT);
const FICTIONAL_PROJECT_NAMES: string[] = extractProjectNames(FICTIONAL_PROJECTS_TEXT);
const FICTIONAL_REQUIREMENTS: string[] = extractRequirements(FICTIONAL_JD);

// ── Helper ────────────────────────────────────────────────────────────────────

function buildQuestions() {
  return buildFreeQuestions({
    requirements: FICTIONAL_REQUIREMENTS,
    bullets: FICTIONAL_BULLETS,
    projectNames: FICTIONAL_PROJECT_NAMES,
    company: "TechCorp",
  });
}

// ── Source check: no AI import ────────────────────────────────────────────────

describe("freePractice.ts source", () => {
  it("does not import callClaude or lib/claude", () => {
    const src = readFileSync(
      fileURLToPath(new URL("../src/lib/freePractice.ts", import.meta.url)),
      "utf-8"
    );
    // Check that no line actually imports from claude (allow comments)
    const importLines = src.split("\n").filter((l) => /^\s*import\b/.test(l));
    for (const line of importLines) {
      assert.ok(!/claude/i.test(line), `freePractice.ts has an AI import: ${line.trim()}`);
      assert.ok(!/@anthropic-ai/.test(line), `freePractice.ts imports Anthropic SDK: ${line.trim()}`);
    }
    // No callClaude anywhere in code (even non-import usage)
    const codeLines = src.split("\n").filter((l) => !/^\s*\/\//.test(l));
    assert.ok(!codeLines.join("\n").includes("callClaude"), "freePractice.ts must not call callClaude");
  });
});

// ── extractRequirements ───────────────────────────────────────────────────────

describe("extractRequirements", () => {
  it("returns at least 3 requirements from the fictional JD", () => {
    assert.ok(FICTIONAL_REQUIREMENTS.length >= 3, `expected ≥ 3, got ${FICTIONAL_REQUIREMENTS.length}`);
  });

  it("includes React or TypeScript in the extracted requirements", () => {
    const hasReact = FICTIONAL_REQUIREMENTS.some((r) =>
      /react|typescript/i.test(r)
    );
    assert.ok(hasReact, `requirements do not mention React/TypeScript: ${JSON.stringify(FICTIONAL_REQUIREMENTS)}`);
  });

  it("returns at most 10 requirements", () => {
    assert.ok(FICTIONAL_REQUIREMENTS.length <= 10);
  });

  it("returns an empty array for a JD with no bullets", () => {
    assert.deepEqual(extractRequirements("No bullets here, just prose."), []);
  });
});

// ── parseBulletsFromText ──────────────────────────────────────────────────────

describe("parseBulletsFromText", () => {
  it("parses 6 bullets from the fictional experience text", () => {
    assert.strictEqual(FICTIONAL_BULLETS.length, 6, `expected 6 bullets, got ${FICTIONAL_BULLETS.length}`);
  });

  it("assigns IDs in R<role>.<bullet> format", () => {
    for (const b of FICTIONAL_BULLETS) {
      assert.match(b.id, /^R\d+\.\d+$/, `invalid id: ${b.id}`);
    }
  });

  it("all bullet IDs are unique", () => {
    const ids = FICTIONAL_BULLETS.map((b) => b.id);
    assert.strictEqual(new Set(ids).size, ids.length, "duplicate bullet IDs found");
  });
});

// ── extractProjectNames ───────────────────────────────────────────────────────

describe("extractProjectNames", () => {
  it("extracts at least 2 project names from the fictional projects text", () => {
    assert.ok(FICTIONAL_PROJECT_NAMES.length >= 2);
  });

  it("includes 'Ridex App' and 'DataViz'", () => {
    assert.ok(FICTIONAL_PROJECT_NAMES.some((n) => /ridex/i.test(n)));
    assert.ok(FICTIONAL_PROJECT_NAMES.some((n) => /dataviz/i.test(n)));
  });

  it("returns empty array for empty input", () => {
    assert.deepEqual(extractProjectNames(""), []);
  });
});

// ── buildFreeQuestions ────────────────────────────────────────────────────────

describe("buildFreeQuestions", () => {
  it("returns exactly 5 questions", () => {
    const qs = buildQuestions();
    assert.strictEqual(qs.length, 5, `expected 5, got ${qs.length}`);
  });

  it("produces the same questions given the same input (determinism)", () => {
    const a = buildQuestions();
    const b = buildQuestions();
    for (let i = 0; i < a.length; i++) {
      assert.strictEqual(a[i].text, b[i].text, `question ${i + 1} differs between runs`);
      assert.strictEqual(a[i].suggestedStoryId, b[i].suggestedStoryId);
    }
  });

  it("every suggestedStoryId points to a real bullet in the input (no invented IDs)", () => {
    const validIds = new Set(FICTIONAL_BULLETS.map((b) => b.id));
    const qs = buildQuestions();
    for (const q of qs) {
      if (q.suggestedStoryId !== null) {
        assert.ok(
          validIds.has(q.suggestedStoryId),
          `invented story ID "${q.suggestedStoryId}" not in input bullets`
        );
      }
    }
  });

  it("every suggestedStory matches the bullet text for its ID", () => {
    const bulletMap = new Map(FICTIONAL_BULLETS.map((b) => [b.id, b.text]));
    const qs = buildQuestions();
    for (const q of qs) {
      if (q.suggestedStoryId !== null && q.suggestedStory !== null) {
        assert.strictEqual(
          q.suggestedStory,
          bulletMap.get(q.suggestedStoryId),
          `suggestedStory does not match bullet ${q.suggestedStoryId}`
        );
      }
    }
  });

  it("includes exactly one motivation / 'Why' question", () => {
    const qs = buildQuestions();
    const whyQs = qs.filter((q) => /why are you interested/i.test(q.text));
    assert.strictEqual(whyQs.length, 1, `expected 1 'Why' question, got ${whyQs.length}`);
  });

  it("includes exactly one project question mentioning a project name", () => {
    const qs = buildQuestions();
    const projQs = qs.filter((q) =>
      FICTIONAL_PROJECT_NAMES.some((name) => q.text.toLowerCase().includes(name.toLowerCase()))
    );
    assert.strictEqual(projQs.length, 1, `expected 1 project question, got ${projQs.length}`);
  });

  it("includes the company name in the motivation question", () => {
    const qs = buildQuestions();
    const whyQ = qs.find((q) => /why are you interested/i.test(q.text));
    assert.ok(whyQ, "no motivation question found");
    assert.ok(whyQ!.text.includes("TechCorp"), `motivation question missing company: ${whyQ!.text}`);
  });

  it("all question IDs are unique", () => {
    const qs = buildQuestions();
    const ids = qs.map((q) => q.id);
    assert.strictEqual(new Set(ids).size, ids.length, "duplicate question IDs");
  });

  it("no two question texts are identical", () => {
    const qs = buildQuestions();
    const texts = qs.map((q) => q.text);
    assert.strictEqual(new Set(texts).size, texts.length, "duplicate question texts");
  });

  it("works with no bullets (all suggestedStoryId are null)", () => {
    const qs = buildFreeQuestions({
      requirements: FICTIONAL_REQUIREMENTS,
      bullets: [],
      projectNames: FICTIONAL_PROJECT_NAMES,
      company: "TechCorp",
    });
    assert.strictEqual(qs.length, 5);
    for (const q of qs) {
      if (!FICTIONAL_PROJECT_NAMES.some((n) => q.text.includes(n)) && !/why are you/i.test(q.text)) {
        assert.strictEqual(q.suggestedStoryId, null);
      }
    }
  });

  it("works with no requirements (uses generic questions)", () => {
    const qs = buildFreeQuestions({
      requirements: [],
      bullets: FICTIONAL_BULLETS,
      projectNames: FICTIONAL_PROJECT_NAMES,
      company: "TechCorp",
    });
    assert.strictEqual(qs.length, 5);
  });
});

// ── checkStar ─────────────────────────────────────────────────────────────────

describe("checkStar", () => {
  it("empty string → all parts missing, parts = 0", () => {
    const s = checkStar("");
    assert.strictEqual(s.parts, 0);
    assert.strictEqual(s.check.situation, false);
    assert.strictEqual(s.check.task, false);
    assert.strictEqual(s.check.action, false);
    assert.strictEqual(s.check.result, false);
    assert.strictEqual(s.check.resultHasNumber, false);
    assert.strictEqual(s.missing.length, 4);
  });

  it("vague answer → no STAR parts detected", () => {
    const s = checkStar("I did something important and it went pretty well.");
    assert.strictEqual(s.parts, 0, `unexpectedly detected parts: ${JSON.stringify(s.check)}`);
  });

  it("full STAR answer → all 4 parts present", () => {
    const answer =
      "I was working at Acme as a backend engineer on their payments API. " +
      "My goal was to reduce transaction failures caused by timeout errors. " +
      "I implemented a retry mechanism with exponential backoff using Node.js. " +
      "As a result, we reduced transaction failures by 40% within two weeks.";
    const s = checkStar(answer);
    assert.strictEqual(s.check.situation, true, "Situation not detected");
    assert.strictEqual(s.check.task, true, "Task not detected");
    assert.strictEqual(s.check.action, true, "Action not detected");
    assert.strictEqual(s.check.result, true, "Result not detected");
    assert.strictEqual(s.parts, 4);
  });

  it("flags a number in the result when present", () => {
    const answer =
      "I was working at a startup. The challenge was to speed up deployments. " +
      "I built a CI/CD pipeline. As a result, releases went from 4 hours to 20 minutes.";
    const s = checkStar(answer);
    assert.strictEqual(s.check.result, true, "Result not detected");
    assert.strictEqual(s.check.resultHasNumber, true, "Number in result not flagged");
  });

  it("does not flag a number when result is missing", () => {
    const answer = "I was working at Acme. I had to fix a bug. I implemented a patch.";
    const s = checkStar(answer);
    assert.strictEqual(s.check.result, false, "Result should not be detected");
    assert.strictEqual(s.check.resultHasNumber, false, "resultHasNumber must be false without result");
  });

  it("result present but no number → resultHasNumber false", () => {
    const answer =
      "I was working on a backend service. The goal was to reduce load. " +
      "I redesigned the caching layer. In the end, the system performed much better.";
    const s = checkStar(answer);
    assert.strictEqual(s.check.result, true, "Result not detected");
    assert.strictEqual(s.check.resultHasNumber, false, "No number, but resultHasNumber is true");
  });

  it("label is always 'structure only, not content'", () => {
    assert.strictEqual(checkStar("").label, "structure only, not content");
    assert.strictEqual(checkStar("I built a thing.").label, "structure only, not content");
    assert.strictEqual(checkStar("I was working at Acme. I had to fix a bug. I implemented a patch. As a result we saved 50%.").label, "structure only, not content");
  });

  it("missing[] lists the absent parts by name", () => {
    const answer =
      "I was working at Acme. " +
      "I implemented a new service.";
    const s = checkStar(answer);
    assert.ok(s.missing.includes("Task") || s.missing.includes("Result"),
      `expected Task or Result missing, got: ${JSON.stringify(s.missing)}`);
  });

  it("parts count matches number of true values in check (excluding resultHasNumber)", () => {
    const answer =
      "I was working at a large company. I needed to redesign the auth layer. " +
      "I implemented OAuth 2.0. As a result, login time dropped by 60%.";
    const s = checkStar(answer);
    const manual = [s.check.situation, s.check.task, s.check.action, s.check.result].filter(Boolean).length;
    assert.strictEqual(s.parts, manual, "parts count does not match check fields");
  });
});

// ── answerNotes: the words only ───────────────────────────────────────────────

const NOTES_CV = `
Technical Skills
Tools: React, Node.js, Excel

Experience
Developer | Acme Digital | Jan 2024 - Present
- Cut release time from 4 h to 20 min with GitHub Actions
- Served 50 k requests per day
- Trained three new starters
`.trim();
const EXPERIENCE_Q = "Tell me about a time you made something faster.";
const WHY_Q = "Why are you interested in this role at Northgate?";
const notesFor = (answer: string, question = EXPERIENCE_Q, cvText: string | null = NOTES_CV) => answerNotes({ answer, question, cvText });
const kinds = (answer: string, question?: string, cvText?: string | null) => notesFor(answer, question, cvText).notes.map((n) => n.kind);
const words = (n: number, w = "word") => Array(n).fill(w).join(" ");

const STRONG =
  "I cut our release time from 4 hours to 20 minutes. Before that, every release at Acme was done by hand on a Friday. " +
  "I wrote a pipeline in GitHub Actions, moved the tests into it and asked two colleagues to try it first. " +
  "One of them found that it skipped the database step, so I fixed that before we switched over. " +
  "Now anyone in the team can release, and we do it most days.";
const RESULT_LATE =
  "At Acme the releases were slow and everybody was worried about Fridays. There were a lot of steps on a long list. " +
  "People often forgot one of them. I wrote a pipeline in GitHub Actions and moved the tests into it. " +
  "As a result, a release went from 4 hours to 20 minutes, and nobody had to stay late on a Friday again.";

describe("answerNotes", () => {
  it("a good answer gets one line that says what worked, on its own sentence", () => {
    const { notes } = notesFor(STRONG);
    assert.deepEqual(notes.map((n) => n.kind), ["good"]);
    assert.equal(notes[0].sentence, "I cut our release time from 4 hours to 20 minutes.");
  });

  it("what worked is only said when it is so", () => {
    const slowStart = "At Acme there was an old tool for the support team in Leeds. There were many people in that team in 2019. I wrote a new search page. The team chose it over the old one and their manager told two other teams about it at the next meeting, which was good to hear. Nobody has asked for the old one.";
    const { notes } = notesFor(slowStart);
    assert.deepEqual(notes.map((n) => [n.kind, n.text, n.sentence]), [["good", "What worked: you said what you did yourself.", "I wrote a new search page."]]);
    assert.doesNotMatch(notesFor("In 2019 releases were no longer slow. " + words(60)).notes[0].text, /with a number/);
  });

  it("a late result is named by its exact sentence", () => {
    const { notes } = notesFor(RESULT_LATE);
    assert.equal(notes[0].kind, "result");
    assert.match(notes[0].sentence, /^As a result, a release went from 4 hours/);
  });

  it("a goal is not read as a result", () => {
    const { notes } = notesFor(
      "I was working at Acme on their payments page. My goal was to reduce the failures that customers saw. " +
      "I wrote a retry step in Node.js and tested it with the support team for a week before we switched it on for everybody. " +
      "As a result, failures fell by half and the support team had time for other work.");
    assert.equal(notes[0].kind, "result");
    assert.match(notes[0].sentence, /^As a result/);
  });

  it("no result anywhere is said once, as something we could not find", () => {
    const { notes } = notesFor(
      "I have used React at my last job on a few pages. I built the form for new customers and I built the menu. " +
      "I used hooks and I used a library for the dates. I also wrote some tests in Jest and I did the styles. " +
      "I was in a team of four people and we had a meeting each morning where everybody said what they were doing on that day.");
    assert.deepEqual(notes.map((n) => n.kind), ["result"]);
    assert.match(notes[0].text, /could not find/i);
  });

  it("an ending in words we do not know is never called missing", () => {
    for (const answer of [
      "One of my residents would not eat at lunch. I sat with her for a few days and saw that the dining room was too loud. I moved her lunch to the small room by the garden and asked the kitchen to send softer food. Within two weeks she had put on weight and her daughter called to thank us. I wrote it in her care plan for the night staff.",
      "Two managers wanted different things from the same report. I met each of them alone and asked what they would do with it on a Monday morning. It turned out they needed the same three figures. I drew one page with only those and showed it to both of them. They signed it off that afternoon, and it has gone out every Monday since.",
    ]) assert.deepEqual(kinds(answer), ["good"], answer);
  });

  it("a problem before the work is not quoted as the result", () => {
    const { notes } = notesFor(
      "At Acme there was a tool for the support team that was very old. The team was not happy with it and calls were increasing. " +
      "It had been like that for a long time. I rewrote the search page and asked two of them to try it for a week. " +
      "As a result, calls went down by 20 a day and the team stopped keeping their own list on paper.");
    assert.match(notes[0].sentence, /^As a result/);
  });

  it("a why question wants the reason first, not a result", () => {
    assert.ok(!kinds("I want this role because I built two booking tools and yours is the one I use at home. " + words(60), WHY_Q).includes("result"));
    assert.ok(!kinds("Two of them. My mum is a dental nurse, so I hear about missed bookings at dinner. I built the calendar in a booking app. " + words(50), WHY_Q).includes("result"));
    assert.equal(kinds("Northgate was founded in Leeds. It has many offices. It sells booking tools to clinics and dentists all over the north of the country. I want to work on them. " + words(60), WHY_Q)[0], "result");
  });

  it("many we and no I is said, and one line on your own part clears it", () => {
    const we = "We cut release time to 20 min. We wrote a pipeline and we moved the tests. We tried it with two teams. " + words(50);
    const { notes } = notesFor(we);
    assert.deepEqual(notes.map((n) => n.kind), ["detail"]);
    assert.match(notes[0].text, /"we" 4 times/);
    assert.deepEqual(kinds(we + " I wrote the test step."), ["good"]);
  });

  it("no number, tool or action gets the detail note; any one of them clears it", () => {
    const vague = "In the end it was faster for everybody. There were many problems and it was hard work for a long time. " + words(50);
    assert.deepEqual(kinds(vague), ["detail"]);
    for (const extra of ["It took 40 emails.", "It was done with react.", "I rewrote the form."]) assert.ok(!kinds(`${vague} ${extra}`).includes("detail"), extra);
  });

  it("length: under 60 words is short, over 250 is long, and words and a rough time are always given", () => {
    const opener = "I cut release time to 20 min. ";
    assert.ok(kinds(opener + words(52)).includes("short"));
    assert.ok(!kinds(opener + words(53)).includes("short"));
    assert.ok(!kinds(opener + words(243)).includes("long"));
    assert.ok(kinds(opener + words(244)).includes("long"));
    const r = notesFor(opener + words(125));
    assert.equal(r.words, 132);
    assert.equal(r.seconds, 60);
  });

  it("filler is mentioned only from three", () => {
    const body = "I cut release time to 20 min. " + words(50) + ".";
    assert.ok(!kinds(`${body} So basically it was slow. Um, yeah it was.`).includes("filler"));
    assert.ok(kinds(`${body} So basically it was slow. Um, yeah it was. We changed it and stuff.`).includes("filler"));
    assert.ok(!kinds(`${body} Do you know Acme? As you know it is big. I let you know now.`).includes("filler"));
  });

  it("speech with no punctuation still has an opening, and a short quote", () => {
    const spoken = (s: string) => s.replace(/[.,]/g, "").toLowerCase();
    assert.deepEqual(kinds(spoken(STRONG)), ["good"]);
    const preamble = "This was in my second year there and the team was quite small, with people in Leeds and in London. ";
    const { notes } = notesFor(spoken(preamble + RESULT_LATE));
    assert.equal(notes[0].kind, "result");
    assert.match(notes[0].sentence, /20 minutes/);
    assert.ok(notes[0].sentence.split(" ").length <= 30, notes[0].sentence);
  });

  it("every quote is the user's own words, and there are never more than three notes", () => {
    const long = `So basically we had a system. ${words(30, "um")} 77% of it was slow. ${words(260)}`;
    for (const answer of [STRONG, RESULT_LATE, long, "It was fine."]) {
      const { notes } = notesFor(answer);
      assert.ok(notes.length >= 1 && notes.length <= 3, `${notes.length} notes`);
      for (const n of notes) assert.ok(n.sentence && answer.includes(n.sentence), n.sentence);
    }
    assert.ok(kinds(long).includes("number"), "the reminder keeps its place among the three");
  });
});

describe("answerNotes: a number that is not in the CV", () => {
  const NOT_IN_CV = "I cut release time by 45% in the first month. I wrote a pipeline and moved the tests into it. " + words(50);

  it("is one calm reminder beside what worked, not a fault", () => {
    const { notes } = notesFor(NOT_IN_CV);
    assert.deepEqual(notes.map((n) => n.kind), ["good", "number"]);
    assert.equal(notes[1].text, "This number is not in your CV: 45%. Be ready to explain it.");
    assert.match(notes[1].sentence, /45%/);
  });

  it("the same number written another way is in the CV", () => {
    for (const same of ["4 hours to 20 minutes", "50,000 requests", "50k requests", "3 new starters", "twenty minutes"])
      assert.ok(!kinds(`I cut it for ${same}. ${words(60)}`).includes("number"), same);
    assert.ok(kinds(`I cut it by forty five per cent. ${words(60)}`).includes("number"));
  });

  it("years, small words and years of experience are left alone", () => {
    assert.ok(!kinds(`In 2019 I fixed it with two colleagues after 2 years. ${words(60)}`).includes("number"));
  });

  it("nothing is said when the CV could not be read, or the number is in the story we suggested", () => {
    assert.ok(!kinds(NOT_IN_CV, EXPERIENCE_Q, null).includes("number"));
    assert.ok(!answerNotes({ answer: NOT_IN_CV, question: EXPERIENCE_Q, cvText: NOTES_CV, story: "Cut release time by 45%" }).notes.some((n) => n.kind === "number"));
  });
});

describe("answerNotes: never the language, never a mark", () => {
  it("grammar slips change nothing", () => {
    const right = "I fixed the stock report, and now the shop manager gets it on time every morning. Before, it was made by hand in Excel and it was often late. I wrote a small script which reads the till file and builds the table. I showed it to the manager and she asked for one more column, so I added it the same day.";
    const slips = "I fix the stock report, and now the shop manager get it on time every morning. Before, it was make by hand in Excel and it was often late. I write a small script which read the till file and build the table. I show it to manager and she ask for one more column, so I add it same day.";
    assert.deepEqual(kinds(right), ["good"]);
    assert.deepEqual(kinds(slips), kinds(right));
  });

  it("no note text judges the speaker or gives a mark", () => {
    const seen = [STRONG, RESULT_LATE, "It was fine.", words(300), `We did it. ${words(5, "we")} so yeah so yeah so yeah`].flatMap((a) => [...notesFor(a).notes, ...notesFor(a, WHY_Q).notes].map((n) => n.text));
    const all = [...seen, ...["result", "detail", "short", "long", "filler", null].map((k) => JSON.stringify(practiceSummary(k ? [k as "result"] : [])))].join(" ");
    assert.doesNotMatch(all, /accent|grammar|english|tone|confiden|nervous|face|score|mark|%|\d\s*(?:\/|out of)\s*\d/i);
  });
});

describe("practiceSummary", () => {
  it("gives the one note that came up most and one thing to try", () => {
    const s = practiceSummary(["detail", "result", "detail", "good", "number", "number", "number"]);
    assert.equal(s.count, 2);
    assert.match(s.note, /your own part/i);
    assert.ok(s.next);
  });
  it("breaks a tie by the more useful note, and has a line when nothing came up", () => {
    assert.match(practiceSummary(["long", "result"]).note, /result/i);
    assert.equal(practiceSummary(["good", "number"]).count, 0);
    assert.ok(practiceSummary([]).next);
  });
});

describe("the practice screens", () => {
  const screen = (f: string) => readFileSync(fileURLToPath(new URL(`../src/app/applications/[id]/interview/${f}`, import.meta.url)), "utf-8");
  it("say that only the words are read, and the four-box grid is gone", () => {
    assert.equal(WORDS_ONLY_LINE, "We read your words only. Not your face, voice or accent.");
    for (const f of ["FreePractice.tsx", "PracticeStart.tsx"]) {
      assert.match(screen(f), /\{WORDS_ONLY_LINE\}/, f);
      assert.doesNotMatch(screen(f), /STAR|Structure check|parts present/, f);
    }
  });
  it("a spoken answer adds only what is new, so words are not counted twice", () => {
    assert.match(screen("FreePractice.tsx"), /slice\(e\.resultIndex\)/);
  });
});
