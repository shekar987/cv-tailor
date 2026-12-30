import { bestOfThree } from "./support/timing.ts";
// JH-133: a maximum number of years is never a minimum, and a language the job needs is never missed.
// Every advert sentence here is made up. "language" is what the advert needs besides English, "years"
// is what detectGates reads ("3" at least three, "<2" no more than two), "rules" what extractYears reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareGates, detectGates, EMPTY_ELIGIBILITY, gateLine, normalizeEligibility, openLanguage, readVerdict, summarizeGates } from "../src/lib/knockouts.ts";
import { extractSeniority, extractYears } from "../src/lib/jd/rules.ts";
import { requiredLanguages, spokenLanguages } from "../src/lib/spokenLanguage.ts";
import { yearsLimit } from "../src/lib/yearsLimit.ts";
import { classifySeniority } from "../src/lib/seniority.ts";
import { triageJd } from "../src/lib/triage/jdTriage.ts";

type Row = [text: string, want?: { language?: string; years?: string; rules?: string }];

export const NEEDS: Row[] = [
  ["Fluent German is required for this role.", { language: "German" }],
  ["You must be fluent in German.", { language: "German" }],
  ["We are looking for a native Dutch speaker to join the team.", { language: "Dutch" }],
  ["Languages: English (C1), German (C1)", { language: "German" }],
  ["- German (C1)", { language: "German" }],
  ["You must speak Mandarin.", { language: "Mandarin" }],
  ["- Business-level French", { language: "French" }],
  ["Bilingual English/Spanish customer support agent", { language: "Spanish" }],
  ["Fluent in both written and spoken Italian and English.", { language: "Italian" }],
  ["Fluency in German or French is essential.", { language: "German/French" }],
  ["Our client needs someone with excellent Polish language skills.", { language: "Polish" }],
  ["German Speaking Sales Executive", { language: "German" }],
  ["Account Manager (Swedish speaker)", { language: "Swedish" }],
  ["Candidates without fluent Japanese will not be considered.", { language: "Japanese" }],
  ["You will support our customers in fluent Portuguese, so you need to speak Portuguese every day.", { language: "Portuguese" }],
  ["Fluent German required, French is a plus.", { language: "German" }],
  ["Professional working proficiency in Arabic and English.", { language: "Arabic" }],
  ["English and Dutch are both required.", { language: "Dutch" }],
  ["Your German is at least C1 and your English is good.", { language: "German" }],
  ["This position requires fluency in Czech.", { language: "Czech" }],
  ["Job requires: Japanese N2 or above.", { language: "Japanese" }],
  ["Vietnamese-speaking Community Officer", { language: "Vietnamese" }],
  ["Must be able to hold a conversation in Spanish.", { language: "Spanish" }],
  ["Proficient in spoken and written Mandarin Chinese.", { language: "Mandarin" }],
  ["Strong communication skills in English and French.", { language: "French" }],
  ["Fluent in English and at least one other European language (German, French or Italian).", { language: "German/French/Italian" }],
  ["Graduate Analyst with Mandarin", { language: "Mandarin" }],
  ["You have no more than 2 years of experience.", { years: "<2", rules: "<2" }],
  ["Up to 2 years postgraduate experience maximum.", { years: "<2", rules: "<2" }],
  ["You have a maximum of 3 years of experience in software.", { years: "<3", rules: "<3" }],
  ["Candidates should have less than 2 years of experience.", { years: "<2", rules: "<2" }],
  ["You have 0-2 years of experience.", { years: "<2", rules: "<2" }],
  ["You must have at most 3 years of professional experience.", { years: "<3", rules: "<3" }],
  ["You will have not more than 4 years of commercial experience.", { years: "<4", rules: "<4" }],
  ["Applicants need fewer than 5 years of relevant experience.", { years: "<5", rules: "<5" }],
  ["You have at least 3 years of experience with Python.", { years: "3", rules: "3" }],
  ["You have 3+ years of experience in data.", { years: "3", rules: "3" }],
  ["You need a minimum of 3 years of experience.", { years: "3", rules: "3" }],
  ["You have 2 to 4 years of experience.", { years: "2", rules: "2" }],
  ["You need no less than 3 years of experience.", { years: "3", rules: "3" }],
  ["Applicants with fewer than 3 years of experience will not be considered.", { years: "3", rules: "3" }],
  ["Front office, quant or risk experience: 3+ years required.", { years: "3", rules: "3" }],
];

export const NEEDS_NOTHING: Row[] = [
  ["German is a plus."],
  ["French or Spanish would be nice to have."],
  ["Fluent Dutch is desirable but not required."],
  ["Ideally you speak German or French."],
  ["You must have fluent English, written and spoken."],
  ["Fluent in English or German."],
  ["We pay for lessons if you want to learn a second language."],
  ["Free German lessons for everyone who joins."],
  ["German market experience is essential."],
  ["You will travel to our Berlin office twice a year."],
  ["You must have worked at a French bank."],
  ["Polish your CV before you apply."],
  ["You will polish and refine our design system."],
  ["Strong knowledge of Dutch auction pricing is required."],
  ["You must be fluent in Swift and Kotlin."],
  ["You must be proficient in languages such as Python."],
  ["Experience with Welsh Government contracts is required."],
  ["You will work with Spanish customers."],
  ["You need a good knowledge of German tax law."],
  ["Our founders are fluent in German and Italian."],
  ["You will join a team of native Spanish speakers."],
  ["You do not need to speak German."],
  ["Offices in Paris, Madrid and Warsaw, with German, French and Polish teams."],
  ["You must be able to support our German-speaking customers through our translation partner."],
  ["Strong French and Swiss banking knowledge is required."],
  ["Our product is available in German, French and Japanese."],
  ["We have built payments software for up to 10 years."],
  ["You must be 18 years old."],
  ["We have grown for over 5 years in a row."],
  ["Good understanding of Japanese business culture is required."],
  ["Previous work on Chinese language models is required."],
  ["You must know Dutch pension rules."],
  ["Speaking Spanish is not a requirement."],
  ["We provide a German language course so you can become fluent in German."],
  ["Knowledge of French or English law is required."],
  ["You will localise content into French and German."],
  ["Must have German citizenship or the right to work."],
  ["Our team speaks 14 languages, including Polish and Urdu."],
  ["Work with French and Italian teams."],
  ["Fluent English is required; German is an asset."],
  ["Must work in Spanish time zones."],
  ["We offer up to 2 years of paid training."],
  ["The programme gives you up to 3 years of experience in three teams."],
];

const show = (gates: ReturnType<typeof detectGates>) => ({
  language: gates.flatMap((g) => (g.value.kind === "language" ? g.value.needs.map((n) => n.join("/")) : [])).join("+"),
  years: gates.flatMap((g) => (g.value.kind === "years" ? [g.value.max ? `<${g.value.max}` : String(g.value.years)] : [])).join("+"),
});
const rules = (text: string) => {
  const y = extractYears(text);
  return !y ? "" : y.min !== null ? String(y.min) : `<${y.max}`;
};
export const read = (text: string) => ({ ...show(detectGates(text)), rules: rules(text) });

for (const [name, rows] of [["asks for something", NEEDS], ["asks for nothing", NEEDS_NOTHING]] as const)
  test(`advert wording that ${name}`, () => {
    for (const [text, want] of rows) assert.deepEqual(read(text), { language: "", years: "", rules: "", ...want }, text);
  });

const languageVerdict = (text: string, cv = "") =>
  compareGates(detectGates(text), EMPTY_ELIGIBILITY, undefined, cv).filter((v) => v.gate.category === "language")[0];

test("a required language is a question, never a stop and never silence", () => {
  const asked = languageVerdict("Fluent German is required for this role.");
  assert.deepEqual([asked.verdict, asked.reason], ["unknown", "The advert asks for German. Do you speak it?"]);
  assert.equal(languageVerdict("Fluency in German or French is essential.").reason, "The advert asks for German or French. Do you speak one of them?");
  assert.equal(languageVerdict("Fluent in German and French.").reason, "The advert asks for German and French. Do you speak them?");
  assert.equal(languageVerdict("Fluent German is required.", "Languages: English, German (C1)").verdict, "pass");
  assert.equal(languageVerdict("Fluency in German or French is essential.", "Languages: French (fluent)").verdict, "pass");
  for (const cv of ["Languages: English, German (basic)", "Languages: German A2", "Taught native German speakers", "Worked in Berlin for a German bank"])
    assert.equal(languageVerdict("Fluent German is required.", cv).verdict, "unknown", cv);
});

test("under a Languages heading a bare name counts; under a nice-to-have heading nothing does", () => {
  assert.equal(read("Requirements:\n- Python\nLanguages:\n- English\n- German").language, "German");
  assert.equal(read("Nice to have:\n- Fluent German\n- Kafka").language, "");
  assert.equal(read("Requirements:\n- Fluent in German\n- Python").language, "German");
});

test("the CV's own languages are read, not its clients or its grades", () => {
  assert.deepEqual(spokenLanguages("LANGUAGES\nEnglish (fluent)\nGerman (C1)\nFrench - A2\n\nEDUCATION\nBSc German"), ["English", "German"]);
  assert.deepEqual(spokenLanguages("Basic: German, French"), []);
});

test("the read, the tracker line and the summary never call an open language clear", () => {
  const verdicts = compareGates(detectGates("Fluent German is required for this role."), EMPTY_ELIGIBILITY);
  assert.equal(openLanguage(verdicts), "The advert asks for German. Do you speak it?");
  const full = { matched: 10, total: 10 };
  const advice = readVerdict(verdicts, full, full);
  assert.equal(advice.read, "long_shot");
  assert.match(advice.reason, /Do you speak it\?/);
  const line = gateLine(summarizeGates(verdicts, advice.read));
  assert.equal(line.label, "Not checked");
  assert.match(line.detail, /Fluent German/);
});

test("more years than a stated maximum is a note, not a stop", () => {
  const verdict = (yearsExperience: number | null) =>
    compareGates(detectGates("You have no more than 2 years of experience."), normalizeEligibility({ yearsExperience }))[0];
  assert.equal(verdict(1).verdict, "pass");
  assert.equal(verdict(2).verdict, "pass");
  assert.deepEqual([verdict(5).verdict, /no more than 2 years; you have 5/.test(verdict(5).reason)], ["unknown", true]);
  assert.equal(verdict(null).verdict, "unknown");
});

test("a maximum does not make a job mid-level, or a Skip", () => {
  const text = "Graduate Analyst\nRequirements:\n- You must have no more than 3 years of experience.";
  assert.equal(triageJd(text).verdict, "apply");
  assert.equal(classifySeniority("You have up to 4 years of experience.").level, "unknown");
  assert.equal(classifySeniority("You have at least 4 years of experience.").level, "mid");
  assert.equal(extractSeniority("You have no more than 3 years of experience.", null), "unknown");
  assert.equal(extractSeniority("You have 3+ years of experience.", 3), "mid");
});

test("a pasted link and the Jobs list ask before anything is made or sent", async () => {
  const { postingVerdict, waitsForUser } = await import("../src/lib/agent/postingVerdict.ts");
  const { feedVerdict } = await import("../src/lib/agent/feedMatch.ts");
  const question = "The advert asks for German. Do you speak it?";
  const cv = "EXPERIENCE\nSoftware Engineer, Oakline\n- Built APIs in Python, SQL and React on AWS with Docker\nSKILLS\nPython, SQL, React, AWS, Docker";
  const body = "Build APIs in Python, SQL, React, AWS and Docker in our London team. Permanent, full time.";
  const say = (text: string, masterCv = cv) =>
    postingVerdict({ title: "Software Engineer", text, ats: "greenhouse", existingApps: [], eligibility: {}, masterCv });
  assert.equal(say(body).verdict, "strong");
  const held = say(`${body}\nFluent German is required for this role.`);
  assert.deepEqual([held.verdict, held.reasons[0], held.ask], ["stretch", question, "language"]);
  assert.equal(say(`${body}\nFluent German is required for this role.`, `${cv}\nLanguages: English, German`).verdict, "strong");
  // A tick on the Jobs page accepts a stretch, but it does not answer this question.
  assert.equal(waitsForUser(held, false), true);
  assert.equal(waitsForUser(held, "ticked"), true);
  assert.equal(waitsForUser(held, true), false);
  assert.equal(waitsForUser({ verdict: "stretch" }, "ticked"), false);

  const job = { board: "greenhouse", slug: "oak", external_id: "1", title: "Software Engineer", company: "Oak", url: "https://jobs.example/1", location: "London", posted_at: new Date().toISOString() };
  const rate = (description: string, text = cv) => feedVerdict(text, [], {}, [], Date.now())({ ...job, description } as never);
  assert.equal(rate(body).verdict, "Apply");
  const stamp = rate(`${body}\nFluent German is required for this role.`);
  assert.deepEqual([stamp.verdict, stamp.reason], ["Skip", question]);
  assert.equal(rate(`${body}\nFluent German is required for this role.`, `${cv}\nLanguages: English, German`).verdict, "Apply");
  assert.equal(rate(`${body}\nGerman is a plus.`).verdict, "Apply");
});

test("Tailor waits for an answer about the language", async () => {
  const { autoContinue, jobVerdict } = await import("../src/app/app/Checking.tsx");
  const jobDescription = "Python role. Fluent German is required.";
  const view = { jobDescription, gateRead: "long_shot", gateVerdicts: compareGates(detectGates(jobDescription), EMPTY_ELIGIBILITY),
    gateExtras: { companyHits: { jd: jobDescription, hits: [] } } } as never;
  const receipt = jobVerdict(view);
  assert.deepEqual([receipt?.stamp, receipt?.reason], ["Stretch", "The advert asks for German. Do you speak it?"]);
  assert.equal(autoContinue(receipt), false);
});

test("long runs of one character stay quick", () => {
  for (const fill of [" ", "-", "(", "German, ", "fluent in ", "no more than ", "experience: "])
    for (const start of ["fluent German", "up to 2 years", "experience: 3"]) {
      const text = start + fill.repeat(Math.ceil(19_000 / fill.length)) + " German 2 years of experience";
      for (const [name, run] of [["language", () => requiredLanguages({ text })], ["cv", () => spokenLanguages(text)], ["years", () => extractYears(text)], ["limit", () => yearsLimit(text, text)]] as const) {
        const ms = bestOfThree(() => {
          run();
        });
        assert.ok(ms < 100, `${name}: ${start} + ${fill}`);
      }
    }
});

// The lines below are copied from public adverts, bullets as written.
const NEEDED_BULLETS: [string, string][] = [
  ["Fluency in German or French", "German/French"],
  ["Native French language skills", "French"],
  ["Fluent German language skills", "German"],
  ["Business-fluent German, for working with our DACH customers", "German"],
  ["You speak Spanish", "Spanish"],
  ["Fluency in English and German or French", "German/French"],
  ["Fluency in English plus one additional language (Spanish, Italian, or French)", "Spanish/Italian/French"],
  ["Language Skills: Professional working proficiency or fluency in German", "German"],
  ["Professional fluency in German, French, Spanish, or Italian", "German/French/Spanish/Italian"],
  ["Fluent in 2nd language: Spanish, French, Italian, or German", "Spanish/French/Italian/German"],
  ["Fluency in German, Italian, French", "German/Italian/French"],
  ["Fluency in one or multiple European languages (Spanish, German, Italian, French)", "Spanish/German/Italian/French"],
  ["Fluency in another EU5 language (French, Spanish, German, or Italian)", "French/Spanish/German/Italian"],
  ["Professional working proficiency in German, French, Spanish or Italian", "German/French/Spanish/Italian"],
  ["French and / or German Speaker", "French/German"],
  ["Additional European language (French, German...)", "French/German"],
  ["French language skills", "French"],
  ["Fluent in English and French or German, written and verbal", "French/German"],
  ["Fluent in both English and Spanish 🇪🇸 (C1 or C2 level)", "Spanish"],
  ["German, French or another European language", "German/French"],
  ["Excellent English & French, additional language welcome (e.g. German, Spanish, etc.)", "French"],
  ["Native or fluent in both Dutch/Flemish and English (written and spoken)", "Dutch/Flemish"],
  ["Fluency in French and German (ideally native or C2-level)", "French+German"],
];
const HOPED_BULLETS = [
  "Fluency in a second language (German preferred)",
  "Helpful, not required: team relations experience, or proficiency in German, Dutch, or French",
  "Fluency in European languages in addition to English (for example German, Dutch, French, or Italian) is a plus",
  "Additional language skills are highly valued, particularly proficiency in Arabic, Spanish or Urdu",
  "Fluency in a second European language, such as French, Italian or Spanish, is helpful but not essential",
  "Fluent English. A second European language (German, French, Spanish, Italian) is useful",
  "Professional-level French language proficiency highly desirable",
  "An additional language such as Spanish or German is a strong advantage",
  "Additional fluency in either German, French or Dutch is highly beneficial",
  "Proficiency in English (secondary languages such as German, Spanish, Japanese, etc., desired)",
  "Learning budget, German language learning budget and a gym",
  "Drive expansion with clients in the French territory",
  "Lead the sales cycle for French-speaking prospects and customers",
  "Selling SaaS into French-speaking Enterprise accounts",
  "Good working knowledge of Italian and/or French payroll legislation",
  "German is useful and several of our customers are German-speaking, but it is not required",
];

test("a bullet with no full stop is a requirement, not a heading", () => {
  for (const [line, want] of NEEDED_BULLETS) {
    assert.equal(read(`Requirements\n- Python\n- ${line}\n- SQL`).language, want, line);
    for (const heading of ["Nice to have", "Bonus points if:", "Preferred & Nice-to-Haves:", "Even better...", "While it’s not required, it’s an added plus if you also have:"])
      assert.equal(read(`Requirements\n- Python\n${heading}\n- Kafka\n- ${line}`).language, "", `${heading}: ${line}`);
  }
  for (const line of HOPED_BULLETS) assert.equal(read(`Requirements\n- ${line}`).language, "", line);
});

test("the same bullets no longer hide years, a degree or the right to work", () => {
  const found = (text: string) => detectGates(text).map((g) => `${g.category} ${g.strictness}`);
  assert.deepEqual(found("Requirements\n- Minimum 4 years' experience in a similar role"), ["years must"]);
  assert.deepEqual(found("Requirements\n- Bachelor's degree in a STEM subject"), ["degree must"]);
  assert.deepEqual(found("Requirements\n- Existing right to work in the UK"), ["sponsorship must"]);
  assert.deepEqual(found("Requirements\n- Active SC clearance"), ["clearance must"]);
  // A line that only looks like a requirement heading does not turn the next one into a requirement.
  assert.deepEqual(found("About us\n- Experience with many clients\n- A degree of freedom"), []);
});

test("real headings still switch the section, and are never requirements themselves", () => {
  const strict = (text: string) => detectGates(text).filter((g) => g.category === "degree").map((g) => g.strictness);
  assert.equal(read("Customer Education Specialist (German/English)\nPython and SQL.").language, "German");
  assert.deepEqual(strict("Requirements\n- SQL\nNice to have\n- Master's degree"), ["preferred"]);
  assert.deepEqual(strict("Nice to have\n- Kafka\nRequirements\n- Master's degree"), ["must"]);
  assert.deepEqual(detectGates("Degree Requirements\nYears Of Experience\nSecurity Clearance SC\n- Python"), []);
  // The list of hopes ends with its bullets: the visa line under it keeps its full weight.
  const visa = detectGates("Nice to have\n- Kafka\nWe are unable to offer visa sponsorship for this position.");
  assert.deepEqual(visa.map((g) => [g.category, g.strictness]), [["sponsorship", "must"]]);
});

test("what sounds like a condition and is not", () => {
  const found = (text: string) => detectGates(text).map((g) => g.category);
  for (const text of ["Benefits\n- Lunch and snacks in the office", "Benefits\n- You get a meal voucher or a paid lunch when working from the office", "Requirements\n- On Site Gym", "Benefits\n- Subject to having the right to work in the country of choice",
    "Requirements\n- Strong discovery, qualification and selling skills", "You are welcome to apply even if you do not meet every single qualification."]) assert.deepEqual(found(text), [], text);
  const level = (text: string) => detectGates(text).flatMap((g) => (g.value.kind === "degree" ? [g.value.level] : []));
  assert.deepEqual(level("Requirements\n- MS or PhD in a quantitative discipline"), ["masters"]);
  assert.deepEqual(level("Requirements\n- BS, MS or PhD in Computer Science"), ["bachelors"]);
  assert.deepEqual(level("Requirements\n- Degree and MS Office skills"), ["bachelors"]);
  const status = normalizeEligibility({ rightToWork: { status: "time_limited", countries: ["UK"] } });
  const exportRule = compareGates(detectGates("Due to export rules, eligibility to work here depends on your most recent citizenship or permanent residency status."), status).filter((x) => x.gate.category === "sponsorship");
  assert.deepEqual(exportRule.map((x) => x.verdict), ["unknown"]);
});

test("detectGates stays quick on a long run of brackets", () => {
  for (const start of ["You have 2 years ", "Fluent German ", "Experience: 3 "]) {
    const ms = bestOfThree(() => {
      detectGates(start + "(".repeat(19_000) + " degree");
    });
    assert.ok(ms < 100, start);
  }
});

const visaRead = (text: string) => detectGates(text).flatMap((g) => (g.value.kind === "sponsorship" ? [g.value.check ? `asks ${g.value.check}` : g.value.sponsorship] : []));

test("sponsorship is never called offered when the advert takes it back", () => {
  for (const text of ["Sponsorship available: No", "Visa sponsorship: No", "Sponsorship: not provided", "Although sponsorship was offered in previous years, it is no longer available.", "We regret that sponsorship can no longer be offered.",
    "Applications from candidates requiring sponsorship cannot be progressed.", "If you require sponsorship, please do not apply.", "No visa support is offered for this role.", "We are unable to support visa applications."])
    assert.deepEqual(visaRead(text), ["unavailable"], text);
  // With a condition we do not know, it is not a yes and not a no.
  for (const text of ["Sponsorship is only available to current employees of the Trust.", "Sponsorship is rarely offered.", "Sponsorship may be considered for exceptional candidates only.", "Sponsorship is unlikely to be available for this role.",
    "Sponsorship is available in our Dublin office.", "Sponsorship available for internal candidates.", "Sponsorship available?",
    "However, we aren't able to successfully sponsor visas for every role and every candidate."])
    assert.deepEqual(visaRead(text), ["unstated"], text);
  // Money for exams and events is not a visa.
  for (const text of ["Sponsorship available for professional qualifications.", "Study support and sponsorship offered for your AAT exams.", "Lead on event sponsorship, including packages offered to partners.",
    "- Company-sponsored lunches, dinners and social gatherings", "- Experience managing right-to-work processes and, ideally, visa sponsorship administration"]) assert.deepEqual(visaRead(text), [], text);
});

test("a no without a full stop, or under a list of hopes, still counts in full", () => {
  const user = normalizeEligibility({ rightToWork: { status: "needs_sponsorship", countries: [] } });
  for (const text of ["Requirements\n- SQL\nWe cannot sponsor visas", "Requirements\n- SQL\nVisa Sponsorship Not Available", "Sponsorship is not available for this post", "Nice to have\n- Kafka\n- We cannot sponsor visas"])
    assert.deepEqual(compareGates(detectGates(text), user).filter((x) => x.gate.category === "sponsorship").map((x) => x.verdict), ["hard"], text);
  assert.deepEqual(detectGates("Visa sponsorship\nRight to work\n- Python"), []);
});

test("a plain yes is read, also beside a not that is about the applicant", () => {
  for (const text of ["If you do not have the right to work in the UK, we can sponsor your visa.", "You don't need to be in London as we can sponsor visas for remote staff.", "We offer visa sponsorship and relocation support.", "Visa sponsorship: Yes",
    "We are a licensed sponsor and can offer Skilled Worker sponsorship.", "No agencies, visa sponsorship available"]) assert.deepEqual(visaRead(text), ["available"], text);
  assert.deepEqual(visaRead("If you don't have the right to work here, unfortunately we cannot sponsor you."), ["unavailable"]);
  assert.deepEqual(visaRead("Although we can sponsor some roles, we cannot sponsor this one."), ["unavailable"]);
  for (const text of ["You do not need sponsorship to apply for this role.", "Whether or not you need sponsorship, we want to hear from you."])
    assert.deepEqual(visaRead(text), ["unstated"], text);
  assert.deepEqual(visaRead("We do not discriminate against people who need sponsorship."), [], "equal opportunity text says nothing about a visa");
});

test("a visa the employer does not take, and export rules, are asked before anything is made", async () => {
  const { postingVerdict } = await import("../src/lib/agent/postingVerdict.ts");
  const student = "Unfortunately, we are unable to consider candidates on a student visa.";
  assert.deepEqual(visaRead(student), ["asks Student"]);
  assert.deepEqual(visaRead("We can't take candidates on a Student or Graduate visa for this role."), ["asks Student or Graduate"]);
  assert.deepEqual(visaRead("We welcome applications from people on a Graduate visa."), []);
  const rules = "Due to export rules, eligibility to work here depends on your most recent citizenship or permanent residency status.";
  const say = (text: string, status: string) => postingVerdict({ title: "Engineer", text, ats: "ashby", existingApps: [], eligibility: { rightToWork: { status, countries: ["UK"] } }, masterCv: "Sam" });
  for (const text of [student, rules]) {
    const held = say(text, "time_limited");
    assert.deepEqual([held.verdict, held.ask], ["stretch", "visa"], text);
    assert.equal(say(text, "full").verdict, "strong", text);
  }
  assert.match(say(student, "time_limited").reasons[0], /does not take people on a Student visa/);
});

test("a tap answers the question only when the question was shown", async () => {
  const { tapAnswers, waitsForUser } = await import("../src/lib/agent/postingVerdict.ts");
  const held = { verdict: "stretch" as const, ask: "language" as const };
  assert.equal(waitsForUser(held, tapAnswers([])), true, "never checked");
  assert.equal(waitsForUser(held, tapAnswers([{ step: "fit_gate", data: { verdict: "strong" } }])), true, "checked before we asked");
  assert.equal(waitsForUser(held, tapAnswers([{ step: "cv_wait", data: {} }, { step: "fit_gate", data: { verdict: "stretch", ask: "language" } }])), false, "asked once, then yes");
  assert.equal(waitsForUser({ verdict: "stretch" }, tapAnswers([])), false, "any other stretch goes on");
});

test("years that belong to somebody else, years in words, and a degree of accuracy", () => {
  const years = (text: string) => detectGates(text).flatMap((g) => (g.value.kind === "years" ? [g.value.years] : []));
  for (const text of ["Our team has over 40 years of experience in care.", "We bring more than 25 years of experience in charity fundraising.", "Requirements\n- Work alongside a manager with 10 years of experience"]) assert.deepEqual(years(text), [], text);
  for (const [text, n] of [["Requirements\n- You bring 3 years of experience in payroll", 3], ["We have a role for someone with 4+ years of experience.", 4], ["Essential\n* Two years of experience in HR", 2],
    ["Requirements\n- Report to the Head of Tax, with 6 years of experience in VAT", 6]] as const) assert.deepEqual(years(text), [n], text);
  const degree = (text: string) => detectGates("Requirements\n- " + text).filter((g) => g.category === "degree").length;
  for (const text of ["A high degree of accuracy", "You must show a degree of flexibility with shifts", "360 degree feedback skills"]) assert.equal(degree(text), 0, text);
  for (const text of ["A degree of 2:2 or higher in any subject", "Degree in nursing", "Bachelor of Science degree"]) assert.equal(degree(text), 1, text);
});

test("the sponsorship words stay quick on long input", () => {
  for (const part of [" ", "(", "-", "no ", "if you ", "we can ", "sponsorship ", "need sponsorship ", "on a student, ", "our team has ", "high degree of a ", "in our "]) for (const start of ["", "Sponsorship ", "We cannot "]) {
    const ms = bestOfThree(() => {
      detectGates(start + part.repeat(Math.ceil(19_000 / part.length)));
    });
    assert.ok(ms < 100, start + part);
  }
});
