// JH-138: what an advert says about sponsoring a visa (lib/knockouts). One rule for a user's own checks and for the
// public list. The sentences are made up after real adverts, without any employer's name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareGates, detectGates, mergeModelGates, normalizeEligibility, sponsorshipIn } from "../src/lib/knockouts.ts";
import { whatItSays } from "../src/lib/publicJobRules.ts";

const advert = (...lines: string[]) => `Graduate Engineer\nOakline, London\n\nYou will build things.\n${lines.map((line) => "- " + line).join("\n")}\nWe have a pension.`;
const answers = (text: string) => detectGates(text).flatMap(({ value }) => (value.kind === "sponsorship" ? [value.sponsorship + (value.citizenship ? ", permanent" : "") + (value.future ? ", never" : "")] : []));
const bare = (line: string) => line.replace(/\.$/, "");

const NO = [
  "We are unable to offer visa sponsorship for this role.", "Please note we cannot sponsor visas for this role.", "Sponsorship is not available for this role.",
  "Visa sponsorship is not currently available.", "Sponsorship is not available for this role, but we support the Graduate Route.",
  "Unfortunately we are unable to offer sponsorship at this time.", "Unfortunately, sponsorship cannot be provided for this post.", "Visa sponsorship isn't something we can offer right now.",
  "Visa sponsorship: no", "Visa sponsorship: not provided", "Visa sponsorship: N/A", "Visa sponsorship available: No", "Visa sponsorship \u2013 not available", "**Visa sponsorship:** No",
  "No visa sponsorship available.", "No sponsorship or relocation.", "We don't sponsor.", "We sponsor no visas.", "This is not a role that we can sponsor.",
  "This vacancy is not eligible for sponsorship under the Skilled Worker route.", "This post does not meet the criteria for a Certificate of Sponsorship.",
  "We are not a licensed sponsor.", "We do not hold a sponsor licence.", "Candidates who need sponsorship will not be considered.", "Applicants requiring visa sponsorship need not apply.",
  "We cannot progress applications from people who require sponsorship to work in the UK.", "If you need sponsorship, we will not be able to take your application forward.",
  "Please do not apply if you require visa sponsorship.", "We can only accept candidates who do not need sponsorship.", "You must have the right to work in the UK without sponsorship.",
  "Applicants must be able to work in the UK without the need for visa sponsorship.", "Must be authorized to work in the U.S. without current or future sponsorship.",
  "We can sponsor visas, but not for this role.", "We cannot sponsor visas for this role, but other roles may be eligible.", "We are a growing team in Europe and we do not sponsor visas.",
  "You will have a mentor and a project sponsor, but we cannot sponsor visas.", "We are unable to sponsor security clearance or work visas.",
  "Regardless of your experience, we cannot sponsor visas for this role.", "We cannot offer sponsorship for our graduate training programme.",
  "UK work authorisation required, we are unable to sponsor applicants for work visas.", "We cannot sponsor visas, however other roles may be open to you.",
  "This is not a role that we can sponsor and we cannot help with relocation.", "Relocation support is available but visa sponsorship is not.",
  "Neither relocation nor visa sponsorship is available.", "If you require sponsorship, this role isn't right for you.",
  "My client cannot sponsor, so you will need full right to work in the UK.", "The business cannot sponsor visas.", "The firm is not able to sponsor training contracts for overseas candidates.",
];
const NEVER = [
  "We will not sponsor visas now or in the future.", "Applicants must not need sponsorship now or in the future.", "You must be able to work in the UK without sponsorship now and in the future.",
  "We cannot offer sponsorship at any time.",
];
const PERMANENT = [
  "You hold a permanent right to work in the UK.", "Candidates need unrestricted right to work in the UK.", "You must be a British citizen.", "This role is open to UK citizens only.",
  "Sole British national.", "You must have indefinite leave to remain or settled status.", "You must have permanent right to work in the UK and not need sponsorship.",
  "This role uses technology under US export rules, so you must be a US citizen or permanent resident.",
  "You must be a British citizen and your salary depends on your experience.", "You must be a British citizen and not hold a passport of another country.",
  "If you are not a UK citizen, you must have indefinite leave to remain.",
];
// Asks for the right to work and says nothing about a visa. A user's checks treat it as a no, the public list as silent.
const RIGHT_TO_WORK = [
  "You must have the right to work in the UK.", "Applicants must already have the right to work in the UK.", "Right to work in the UK is required.",
  "You must hold British citizenship, settled status or a valid work visa.", "You must have the right to work in the UK, such as settled status or a Graduate visa.",
];
const YES = [
  "Visa sponsorship is available for this role.", "We can sponsor visas.", "We are able to sponsor visas for the right person.", "We do sponsor visas!",
  "We're proud to support visa sponsorship for candidates who need it.", "Visa sponsorship: yes", "Visa sponsorship & relocation available",
  "Relocation support and visa sponsorship where applicable.", "We are happy to offer sponsorship for strong candidates.", "This role is eligible for Skilled Worker sponsorship.",
  "This post meets the criteria for sponsorship under the Skilled Worker route.", "This role can be sponsored.", "We offer: a pension, visa sponsorship and 28 days of holiday.",
  "If you do not have the right to work in the UK, we can sponsor your visa.", "You do not need to live in the UK yet, as we provide visa sponsorship.",
  "No matter where you are from, we sponsor visas.", "We can sponsor visas for the UK (not Spain).", "We do not do remote work, but we sponsor visas.",
  "You will have a project sponsor, and we can sponsor your visa.", "We offer Skilled Worker sponsorship for this training contract.",
  "This post meets the requirements for sponsorship and is not fixed term.", "Our client can offer visa sponsorship for the right person.",
  "The University will sponsor a Skilled Worker visa for the successful candidate.", "You will get 28 days of holiday, a pension and visa sponsorship.",
];
const NO_ANSWER = [
  "Do you now or in the future need sponsorship?", "Will you require sponsorship to work in the UK?", "If you require visa sponsorship, please tell us.",
  "Please state whether or not you need visa sponsorship.", "Visa sponsorship may be available for exceptional candidates.", "We might be able to offer sponsorship, depending on the role.",
  "Visa sponsorship is considered case by case.", "We can sponsor visas for some roles.", "Visa sponsorship is available for certain senior roles.",
  "We are not able to sponsor visas for every role.", "Not all of our roles are eligible for visa sponsorship.", "We cannot guarantee visa sponsorship.", "We cannot always sponsor visas.",
  "We hold a sponsor licence.", "More information about visa sponsorship is available on our website.", "If you need sponsorship, this will not affect your application.",
  // The employer has to be the one who offers.
  "Training on visa sponsorship will be provided.", "Please check the government website to see if you would be eligible for sponsorship.",
  "We are unable to obtain visa sponsorship for candidates with citizenship from certain countries.",
  // Another office's rule is not this job's rule.
  "For our US office we do not offer visa sponsorship.", "Our Dublin office cannot offer visa sponsorship.", "We can sponsor visas in Germany.", "US candidates must not require sponsorship.",
  "If you live outside the EU and have work authorisation in the Netherlands or can work without sponsorship, please tell us.",
];
const NOTHING = [
  "You will sponsor or lead programmes that inspire the team.", "You will be the executive sponsor for our largest accounts.",
  "The finance lead doesn't trust the new process, and the exec sponsor has gone quiet.", "You will not always agree with sponsors or clients.", "Work with borrowers, sponsors and lenders.",
  "Build executive sponsorship with new customers.", "You do not need experience of sponsorship deals.", "We are not a sponsor-backed business.", "We sponsor a charity of your choice.",
  "We sponsor bright women through their degrees.", "We do not sponsor or endorse any products.", "We offer sponsored health insurance.", "Company-sponsored pension from day one.",
  "We offer full sponsorship for your professional exams.", "We will sponsor you through your ACA qualification.", "Sponsorship for further study is available after one year.",
  "We do not offer exam sponsorship.", "We can't do this without strong sponsorship from the business.", "We cannot sponsor SC clearance for this role.",
  "We consider everyone regardless of race, age, citizenship or need for sponsorship.", "We do not discriminate on the basis of nationality or visa sponsorship needs.",
  "Tomorrow's services need to protect British citizens.", "British citizenship is not required for this role.", "Not a UK citizen?", "EU citizens are welcome to apply.",
  "We welcome applications from non-UK citizens.", "If you are not a UK citizen, we will check your documents.",
  "We will sponsor your membership of a professional body.", "We support Visa and Mastercard payments.",
  // The work of an HR team or a law firm.
  "Experience of sponsor licence compliance and right to work checks.", "Manage right to work documents and visa sponsorship for our staff.", "You will look after sponsor licence reporting for our staff.",
  "In this role you will support our employees with visa sponsorship.", "We advise employers on immigration and Skilled Worker sponsorship.",
];

test("each sentence gets the answer a person would give, in a user's checks and on the public list", () => {
  for (const [sentences, gate, says] of [
    [NO, ["unavailable"], "no"], [NEVER, ["unavailable, never"], "no"], [PERMANENT, ["unavailable, permanent"], "no"], [RIGHT_TO_WORK, ["unavailable"], "silent"],
    [YES, ["available"], "yes"], [NO_ANSWER, ["unstated"], "silent"], [NOTHING, [], "silent"],
  ] as const) for (const line of sentences) {
    assert.deepEqual(answers(advert(line)), gate, line);
    assert.equal(sponsorshipIn(advert(line)), says, line);
    assert.equal(whatItSays, sponsorshipIn, "the public list has no rule of its own");
  }
});

test("a line without a full stop says the same, and a heading alone says nothing", () => {
  for (const line of NO) assert.deepEqual(answers(advert(bare(line))), ["unavailable"], bare(line));
  for (const line of YES) assert.deepEqual(answers(advert(bare(line))), ["available"], bare(line));
  for (const line of PERMANENT) assert.deepEqual(answers(advert(bare(line))), ["unavailable, permanent"], bare(line));
  for (const line of NOTHING) assert.deepEqual(answers(advert(bare(line))), [], bare(line));
  // A bare "Right to work in the UK" on its own line may be the title of a paragraph. As an item in a list it is a condition.
  const titled = (line: string) => advert("Python").replace("- Python", line + "\n- Python");
  for (const line of ["Sponsorship", "Visa sponsorship", "Visa sponsorship:", "Right to work in the UK"]) assert.deepEqual(answers(titled(line)), [], line);
  for (const line of ["Sponsorship", "Visa sponsorship", "Visa sponsorship:"]) assert.deepEqual(answers(advert(line)), [], line);
  assert.deepEqual(answers(advert("Must have the right to work in the UK")), ["unavailable"]);
});

test("a refusal is never read as an offer, however it is put, and an offer never as a refusal", () => {
  const all = (...parts: string[][]) => parts.reduce((lines, part) => lines.flatMap((line) => part.map((words) => line + words)), [""]);
  const role = ["", " for this role", " at this time", " for our graduate scheme"];
  const what = ["visa sponsorship", "sponsorship", "any work visa sponsorship", "relocation or visa sponsorship"];
  const refusals = [
    ...all(["We ", "Unfortunately, the company "], ["cannot", "can't", "are unable to", "do not", "won't", "are not in a position to"], [" offer ", " provide ", " support "], what, role),
    ...all(["Visa sponsorship", "Sponsorship", "Skilled Worker sponsorship"], [" is not", " isn't", " cannot be", " will not be", " is unfortunately not"], [" available", " offered", " provided", " possible"], role),
    ...all(["Candidates", "Applications from people"], [" who need ", " who require "], what, [" will not be considered", " cannot be considered", " will be rejected"]),
  ];
  const offers = [
    ...all(["We "], ["can", "will", "are able to", "are happy to", "do"], [" offer ", " provide "], ["visa sponsorship", "sponsorship", "relocation and visa sponsorship"], ["", " for this role", " for the right candidate"]),
    ...all(["We "], ["can", "will", "are able to", "do", "are willing to"], [" sponsor "], ["visas", "your visa", "Skilled Worker visas"], ["", " for this role"]),
    ...all(["Visa sponsorship", "Sponsorship"], [" is", " can be", " will be"], [" available", " offered", " provided"], ["", " for this role", " for successful candidates"]),
  ];
  assert.ok(refusals.length > 800 && offers.length > 150);
  assert.deepEqual(refusals.filter((line) => answers(line + ".")[0] !== "unavailable"), []);
  assert.deepEqual(offers.filter((line) => answers(line + ".")[0] !== "available"), []);
  // What follows does not turn it round.
  const plain = (lines: string[]) => lines.map(bare).filter((line) => !/[:!)&]/.test(line));
  const noMore = all(plain(NO), [" and you must have the right to work in the UK", ", but we offer sponsored health insurance", ", although we have a pension", ", however other roles may be open to you", " as we are a small team"]);
  const yesMore = all(plain(YES), [" and relocation support", ", but we cannot help with housing", " and no experience is needed", " and we do not mind where you live now"]);
  assert.deepEqual(noMore.filter((line) => answers(line + ".")[0] !== "unavailable"), []);
  assert.deepEqual(yesMore.filter((line) => answers(line + ".")[0] !== "available"), []);
  // Nor does what comes first: a "not" about something else, or good news.
  const joined = [" and ", ", and ", ", but ", " but ", "; ", ", "];
  const notFirst = all(["This is not a contract role", "You don't need to speak French", "This role is not remote", "You do not need to be in the UK yet"], joined, ["visa sponsorship is available", "we can sponsor your visa", "the company offers visa sponsorship", "sponsorship can be provided"]);
  const goodFirst = all(["We offer a pension", "We are happy to help you move", "Remote work is available", "We provide a laptop"], joined, ["visa sponsorship is not available", "we cannot sponsor your visa", "the company does not offer visa sponsorship", "sponsorship cannot be provided"]);
  assert.deepEqual(notFirst.filter((line) => answers(line + ".")[0] !== "available"), []);
  assert.deepEqual(goodFirst.filter((line) => answers(line + ".")[0] !== "unavailable"), []);
});

test("one advert, several statements: an offer answers the question, a refusal wins, other sponsors hide nothing", () => {
  const asksFirst = advert("You must have the right to work in the UK.", "Visa sponsorship: We do sponsor visas! However, we aren't able to sponsor visas for every role.");
  assert.deepEqual(answers(asksFirst), ["available"]);
  assert.equal(sponsorshipIn(asksFirst), "yes");
  const both = advert("We can sponsor visas for engineers.", "We are unable to sponsor a visa for this role.");
  assert.deepEqual(answers(both), ["available", "unavailable"]);
  assert.equal(sponsorshipIn(both), "no");
  // What another country asks for stays on the list: it is not answered by an offer.
  assert.deepEqual(answers(advert("We can sponsor visas.", "You must be authorised to work in Poland.")), ["available", "unstated"]);
  // An advert keeps four lines of each kind. Six business sponsors used to fill them before the last line was read.
  const crowded = advert(...["borrowers", "lenders", "auditors", "lawyers", "advisers", "investors"].map((who) => `Work with sponsors and ${who}.`), "We cannot offer visa sponsorship.");
  assert.deepEqual(answers(crowded), ["unavailable"]);
});

test("what it means for a job: Skip, Long shot or nothing against it", () => {
  const needs = { rightToWork: { status: "needs_sponsorship" } }, until = { rightToWork: { status: "time_limited", countries: ["UK"], permissionEnds: "2028-01" } }, full = { rightToWork: { status: "full", countries: ["UK"] } };
  const verdicts = (line: string) => [needs, until, full].map((who) => compareGates(detectGates(advert(line)).filter(({ category }) => category === "sponsorship"), normalizeEligibility(who)).map(({ verdict }) => verdict).join() || "-");
  assert.deepEqual(verdicts("Sponsorship is not available for this role."), ["hard", "soft", "pass"], "was: sponsorship is offered for this role");
  assert.deepEqual(verdicts("Please note we cannot sponsor visas for this role"), ["hard", "soft", "pass"], "was: not read at all");
  assert.deepEqual(verdicts("We will not sponsor visas now or in the future."), ["hard", "hard", "pass"]);
  assert.deepEqual(verdicts("You will be the executive sponsor for our largest accounts."), ["-", "-", "-"], "was: asks about your right to work");
  assert.deepEqual(verdicts("Tomorrow's services need to protect British citizens."), ["-", "-", "-"], "was: asks for citizenship");
  assert.deepEqual(verdicts("We offer visa sponsorship."), ["pass", "pass", "pass"]);
  // Export rules stop some passports only. We do not know which one a user has, so they check it: no Skip for everybody.
  for (const line of ["Due to export rules, your eligibility depends on your most recent citizenship or permanent residency.", "We cannot consider people whose citizenship is in certain restricted countries (including Iran)."]) {
    assert.deepEqual(verdicts(line), ["unknown", "unknown", "pass"], line);
    assert.equal(sponsorshipIn(advert(line)), "silent");
  }
  assert.deepEqual(verdicts("We can sponsor visas for some roles."), ["soft", "pass", "pass"], "worth a question to the employer");
  assert.deepEqual(verdicts("You must have the right to work in the UK."), ["hard", "soft", "pass"], "as before");
  assert.deepEqual(verdicts("You must hold British citizenship, settled status or a valid work visa."), ["hard", "soft", "pass"], "a visa is enough");
  // Below a "Nice to have" list a refusal is still a refusal, and a wish is still a wish.
  const nice = (line: string) => detectGates(`Nice to have\n- Go or Rust\n- ${line}`).map(({ strictness }) => strictness);
  assert.deepEqual(nice("We are unable to offer visa sponsorship for this position."), ["must"]);
  assert.deepEqual(nice("Right to work in the UK without sponsorship."), ["preferred"]);
  assert.deepEqual(nice("British citizenship."), ["preferred"]);
});

test("no advert can keep the server busy", () => {
  const long = (text: string) => text.repeat(Math.ceil(200_000 / text.length)).slice(0, 200_000);
  for (const text of [
    long("You will build services with sponsors and a friendly team. Visa sponsorship is not available. You must have the right to work in the UK.\n"),
    long("right to work "), long("you will work with sponsors and we do not have visas or the right to work now and "), long("if you need sponsorship, "), long("cannot offer, need visa sponsorship if "),
    long("sponsorship,"), long("British citizen or "), "visa sponsorship" + " ".repeat(200_000) + "x",
  ]) {
    let best = Infinity;
    for (let i = 0; i < 3; i++) { const at = performance.now(); detectGates(text); best = Math.min(best, performance.now() - at); }
    // About 30 ms on a laptop. The old rule needed 1,500 for the second text.
    assert.ok(best < 300, `${Math.round(best)} ms: ${text.slice(0, 30)}`);
  }
});

test("an offer that is taken back, or a label answered with no, is never an offer", () => {
  const says = (line: string) => [answers(advert(line)).join() || "-", sponsorshipIn(advert(line))];
  for (const line of ["We can sponsor visas, but this role is not eligible.", "We sponsor visas, but not for graduates.", "Visa sponsorship is available for permanent roles, not internships.",
    "We'd love to be able to sponsor visas, but we can't yet.", "Although we can sponsor visas, this post does not qualify."])
    assert.ok(!says(line).includes("available") && !says(line).includes("yes"), `${line} ${says(line)}`);
  for (const line of ["Visa sponsorship available: \u274c", "Visa sponsorship is available: No", "Sponsorship available: no", "No Tier 2 sponsorship.", "The Council is unable to act as a sponsor for visas.",
    "This role is not sponsored.", "Sponsorship does not apply to this role."])
    assert.deepEqual(says(line), ["unavailable", "no"], line);
  // The answer stands on the next line.
  assert.ok(!answers("Graduate Engineer\nVisa sponsorship available:\nNo\nWe have a pension.").includes("available"));
  // What is said after an offer about something else takes nothing back.
  for (const line of ["We can sponsor visas, but we cannot help with housing.", "Visa sponsorship is available, but the role is not remote."]) assert.deepEqual(says(line), ["available", "yes"], line);
});

test("what the advert offers is not brought back as a stop by the model's own list", () => {
  const text = advert("You must have the right to work in the UK.", "Visa sponsorship is available for this role.");
  const merged = mergeModelGates(detectGates(text), [{ category: "sponsorship", requirement: "You must have the right to work in the UK.", strictness: "must" }], text);
  assert.deepEqual(merged.flatMap(({ value }) => (value.kind === "sponsorship" ? [value.sponsorship] : [])), ["available"]);
});

test("a language under its own heading is asked for, also when the same word stood in another list", () => {
  const text = "Markets you will cover:\n- Portuguese\n- Spanish\nLanguages:\n- English\n- Portuguese";
  assert.ok(detectGates(text).some(({ category }) => category === "language"), "Portuguese");
});
