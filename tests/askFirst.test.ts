// JH-109: what an employer's form will ask is put to the user before Apply. The questions
// below are the required ones on real London engineering adverts, read on 27 December 2026.
import test from "node:test";
import assert from "node:assert/strict";

const one = (label: string, ...options: string[]) => ({ label, required: true, fields: [{ type: "multi_value_single_select", values: options.map(label => ({ label })) }] });
const text = (label: string, type = "input_text", required = true) => ({ label, required, fields: [{ type, values: [] }] });
const capco = [
  text("First Name"), text("Last Name"), text("Email"), text("Phone"),
  { label: "Resume/CV", required: true, fields: [{ type: "input_file", values: [] }, { type: "textarea", values: [] }] },
  one("Are you authorized to work in the country in which you’re applying?", "Yes", "No"),
  one("Do you require Right to Work sponsorship now, or at any point in the future?", "Yes", "No"),
  text("Do you know anyone or are you related to anyone who works at Capco?"),
  one("How did you hear about this role?", "Conference", "Glassdoor", "LinkedIn", "Other"),
  one("Capco Job Candidate Privacy Notice Acknowledgement", "Acknowledge"),
  text("Portfolio", "input_text", false),
];
const facts = { rightToWork: { status: "time_limited", sponsorshipToStart: false, sponsorshipFuture: true, countries: ["United Kingdom"], permissionEnds: null },
  availability: { status: "from_date", from: "2027-02-01" }, canWorkFullTime: "yes", salaryExpectation: "£35,000" } as never;
const me = { profile: { firstName: "Alex", lastName: "Green", email: "alex@example.test", phone: "07000 000000", location: "London" }, answers: {}, decisions: [], facts, uk: true };

test("a real form is cut down to what only the user can say", async () => {
  const { formQuestions } = await import("../src/lib/formCheck.ts");
  const { formAsks, unanswered } = await import("../src/lib/agent/askFirst.ts");
  const asks = formAsks(formQuestions(capco));
  assert.ok(!asks.some(ask => /Resume|Privacy|Portfolio/.test(ask.label)), "files, notices and optional questions stay with the form");
  const left = unanswered(asks, me).map(ask => ask.label);
  assert.ok(left.includes("How did you hear about this role?") && left.includes("Do you know anyone or are you related to anyone who works at Capco?"));
  assert.ok(!left.some(label => /^(First Name|Last Name|Email|Phone)$/.test(label)), "details we have are never asked again");
  const saved = unanswered(asks, { ...me, answers: { "@heard": "LinkedIn" } }).map(ask => ask.label);
  assert.ok(!saved.includes("How did you hear about this role?"), "an answer from an earlier job counts");
  assert.ok(unanswered(asks, { ...me, answers: { "@heard": "A friend" } }).some(ask => /hear/.test(ask.label)), "unless this form does not offer it");
  const given = unanswered(asks, { ...me, decisions: [{ question: "Do you know anyone or are you related to anyone who works at Capco?", value: "No" }] });
  assert.ok(!given.some(ask => /related/.test(ask.label)), "an answer for this job is not asked twice");
});

test("a question we could not read whole is left to the open form", async () => {
  const { formQuestions } = await import("../src/lib/formCheck.ts");
  const { formAsks, savedAsks } = await import("../src/lib/agent/askFirst.ts");
  const schools = one("Current School Name", ...Array.from({ length: 2514 }, (_, i) => `School ${i}`));
  const long = text("Please note that ".repeat(60));
  assert.deepEqual(formAsks(formQuestions([schools, long, one("Pick one", "Same", "Same")])), []);
  assert.deepEqual(formAsks(undefined), []);
  const big = Array.from({ length: 20 }, (_, i) => one(`Question ${i}`, ...Array.from({ length: 250 }, (_, n) => `A long enough option ${n}`)));
  const kept = formAsks(formQuestions([text("Notice period?"), ...big]));
  assert.ok(JSON.stringify(kept).length <= 40_000 && kept.some(ask => ask.label === "Notice period?"));
  assert.deepEqual(formAsks(formQuestions([text("Why do you want to join us?", "textarea")])), [{ label: "Why do you want to join us?", long: true }]);
  assert.deepEqual(savedAsks([{ label: "Fine" }, { label: 4 }, null, { label: "Bad", options: [1] }]), [{ label: "Fine" }]);
  assert.deepEqual(savedAsks("no"), []);
});

test("only jobs with something to ask are held, and written answers are counted apart", async () => {
  const { askBeforeApply, savedAnswers } = await import("../src/lib/agent/askFirst.ts");
  const jobs = [{ id: "a", job_url: "https://x.test/a" }, { id: "b", job_url: "https://x.test/b" }, { id: "c", job_url: "https://x.test/c" }];
  const office = { label: "Can you attend our Cannon Street office 3x a week?", options: ["Yes", "No"] };
  const rows = [{ job_id: "a", data: { asks: [office, { label: "Why us?", long: true }] } }, { job_id: "a", data: { asks: [{ label: "An older reading" }] } }, { job_id: "b", data: { asks: [office] } }];
  const map = askBeforeApply(jobs, rows, [{ job_id: "b", data: { decisions: [{ question: office.label, value: "Yes" }] } }], me, new Set(["https://x.test/a"]));
  assert.deepEqual(map.get("a"), { asks: [office], written: [{ label: "Why us?", long: true }] });
  assert.deepEqual(map.get("b"), { asks: [], written: [] }, "answered, so nothing holds it");
  assert.equal(map.get("c"), undefined);
  assert.deepEqual(savedAnswers([{ data: { key: "notice period?", value: "new" } }, { data: { key: "notice period?", value: "old" } }]), { "notice period?": "new" });
});

test("the page asks once for every employer, with one main button and a way past", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { AskFirst } = await import("../src/app/agent/AskFirst.tsx");
  const office = { label: "Can you come in 3 days a week?", options: ["Yes", "No"] };
  const job = (id: string, asks: object[], written: object[] = []) => ({ id, status: "queued", company: id, role: "Dev", job_url: "https://x.test/" + id, ask_first: { asks, written } }) as never;
  const jobs = [job("Oak", [office, { label: "How did you hear about us?" }], [{ label: "Why us?", long: true }]), job("Elm", [{ label: "Where did you hear about Elm?" }])];
  const show = (more: object = {}) => renderToStaticMarkup(createElement(AskFirst, { jobs, typed: {}, onType() {}, run: 3, oneClick: true, canApply: true, busy: false, onSave() {}, onSkip() {}, ...more }));
  const html = show();
  assert.match(html, /3 questions before you apply/);
  assert.match(html, /Asked by 2 employers/);
  assert.match(html, /Save and apply to all 3/);
  assert.match(html, /Skip and apply now/);
  assert.match(html, /The last one is in your own words\. Write now, or leave it for when the form is open\..*<textarea/);
  assert.equal(html.match(/ad-main/g)?.length, 1);
  assert.match(show({ oneClick: false, run: 2 }), /Save and fill 2 forms/);
  const typed = show({ jobs: [job("Oak", [office])], typed: { [JSON.stringify(["can you come in 3 days a week?", ["Yes", "No"], "Oak"])]: "Yes" } });
  assert.match(typed, /checked=""/, "the page keeps what was picked");
  assert.doesNotMatch(typed, /Skip and/, "nothing typed is skipped by mistake");
  const offline = show({ canApply: false });
  assert.match(offline, /Save answers/);
  assert.doesNotMatch(offline, /Skip and/);
  assert.match(show({ jobs: [job("Oak", [], [{ label: "Why us?", long: true }])] }), /1 question before you apply.*<textarea/);
  const own = show({ jobs: [job("Oak", [], [{ label: "Why us?", long: true }])], run: 2 });
  assert.match(own, /<button type="submit" class="ad-main">Apply to all 2</, "a written question never shuts the button");
  assert.doesNotMatch(own, /Skip and/);
  assert.equal(show({ jobs: [job("Oak", [])] }), "");
  const started = [job("Oak", [], [{ label: "Tell us about a project", long: true, draft: "I built a booking app." }])];
  assert.match(show({ jobs: started }), /Start from my CV/);
  assert.doesNotMatch(show({ jobs: started }), /I built a booking app|A draft from your CV/, "nothing is filled in before the user presses");
  const lots = show({ jobs: [job("Oak", Array.from({ length: 9 }, (_, i) => ({ label: `Question ${i}` })))] });
  assert.match(lots, /3 more questions/);
});

test("words written for one employer never reach another", async () => {
  const { leverQuestions } = await import("../src/lib/importJob/sources.ts");
  const { formAsks } = await import("../src/lib/agent/askFirst.ts");
  const { questionsFirst } = await import("../src/lib/agent/applyDesk.ts");
  const { remember } = await import("../extension/src/lib/questions.ts");
  const card = { fields: [{ type: "textarea", text: "Your motivation", required: true }, { type: "something-new", text: "Your approach", required: true },
    { type: "file-upload", text: "Portfolio file", required: true }, { type: "text", text: "Current notice", required: true },
    { type: "multiple-choice", text: "Office?", required: true, options: [{ text: "Yes" }, { text: "No" }] }] };
  const asks = formAsks(leverQuestions(`<input type="hidden" name="cards[1][baseTemplate]" value="${JSON.stringify(card).replaceAll('"', "&quot;")}">`));
  assert.deepEqual(asks, [{ label: "Your motivation", long: true }, { label: "Your approach", long: true }, { label: "Current notice" }, { label: "Office?", options: ["Yes", "No"] }]);
  for (const label of ["Please describe your motivation for applying", "Motivation", "Please share an example of a project you led", "Tell us about an AI project you’re proud of.",
    "Do you have experience in building agentic applications in production? Please give an example", "What are you looking for in your next move?", "In a few sentences, what drew you to apply?",
    "What made you apply?", "Reason for applying", "Personal statement", "What makes you a good fit?", "What would you bring to Oakline?", "Anything else?"])
    assert.equal(remember(label, "Short"), null, label);
  assert.equal(remember("What is your notice period?", "x".repeat(121)), null, "too long to be a fact");
  for (const label of ["What's your notice period?", "Please share your degree classification", "Please share a link to your portfolio", "Please share your GitHub profile", "What compensation are you looking for in GBP?",
    "Most Recent Employer", "Preferred First Name", "Please explain your eligibility to work in the UK", "Do you require visa sponsorship to work in the UK?"]) assert.ok(remember(label, "A fact"), label);
  assert.deepEqual(remember("How would you describe your level of Python?", "Good", false, true, true), { key: "how would you describe your level of python?", value: "Good", list: true });
  assert.ok(remember("Which of these programming languages have you used?", "x\n".repeat(90), false, true, true), "a long list of ticks is still a choice");
  const first = (id: string) => ({ id, status: "queued", company: id, role: "Dev", job_url: "https://x.test/" + id, ask_first: { asks: [{ label: "Motivation" }, { label: "Notice period?" }], written: [] } }) as never;
  assert.deepEqual(questionsFirst([first("Oak"), first("Elm")]).map(q => [q.label, q.jobs.length]), [["Notice period?", 2], ["Motivation", 1], ["Motivation", 1]]);
});

test("answers kept by older versions are used again only when they are facts", async () => {
  const { savedAnswers, namesEmployer } = await import("../src/lib/agent/askFirst.ts");
  const row = (key: string, value: string, list?: boolean) => ({ data: { key, value, ...(list ? { list } : {}) } });
  assert.deepEqual(savedAnswers([row("motivation", "Oakline's payments work"), row("notice period?", "One month"), row("do you drive?", "Yes"), row("@heard", "LinkedIn"),
    row("what drew you to apply?", "Payments"), row("your story", "I have always wanted to work on the payments team at Oakline"), row("describe your level of python", "Good", true), row("bad", null as never)]),
    { "notice period?": "One month", "do you drive?": "Yes", "@heard": "LinkedIn", "describe your level of python": "Good" });
  assert.ok(namesEmployer("I can join Oakline’s team in May", ["Oakline Technologies Ltd"]) && namesEmployer("With Fernhill", [null, "Oak", "Fernhill"]));
  assert.ok(!namesEmployer("One month", ["Oakline", null, ""]) && !namesEmployer("University of East London", ["University of Cambridge"]) && !namesEmployer("A First, in London", ["First Derivatives", "London Stock Exchange Group"]));
  assert.ok(namesEmployer("I was at JP Morgan", ["JP Morgan Chase"]));
});

test("what is typed follows its question and leaves the page once saved", async () => {
  const { questionsFirst, typedValues, typeInto, afterSaving, answersByJob } = await import("../src/lib/agent/applyDesk.ts");
  const job = (id: string, ...asks: object[]) => ({ id, status: "queued", company: id, role: "Dev", job_url: "https://x.test/" + id, ask_first: { asks, written: [] } }) as never;
  const heard = (...options: string[]) => ({ label: "How did you hear about us?", options }), notice = { label: "Notice period?" };
  const oak = job("Oak", heard("Glassdoor", "LinkedIn", "Other"), notice);
  const alone = questionsFirst([oak]);
  let typed = typeInto(typeInto({}, alone.find(q => q.options)!, "Glassdoor"), alone.find(q => !q.options)!, "One month");
  const two = questionsFirst([oak, job("Elm", heard("glassdoor", "Friend", "Other"), notice)]);
  const answers = answersByJob(two, typedValues(two, typed));
  assert.deepEqual(answers.get("Elm"), [{ label: "How did you hear about us?", value: "glassdoor" }, { label: "Notice period?", value: "One month" }], "a second employer joins and the tick stays");
  const three = questionsFirst([oak, job("Ash", heard("LinkedIn", "Friend", "Other"))]);
  assert.equal(typedValues(three, typed).heard, undefined, "an option that one form does not offer is not a tick");
  typed = afterSaving(typed, two, new Set(["Oak"]));
  assert.ok(typedValues(two, typed).heard, "Elm still waits on it");
  assert.deepEqual(afterSaving(typed, two, new Set(["Oak", "Elm"])), {}, "saved for all, so the next employer's box is empty");
});

test("a Yes about one employer is never said to the next", async () => {
  const { remember, stillShared } = await import("../extension/src/lib/questions.ts");
  const { savedAnswers } = await import("../src/lib/agent/askFirst.ts");
  for (const label of ["Were you referred by an employee?", "Do you know any current employees?", "Are you a current employee?", "Are you an existing customer?", "Have you previously worked for the group?",
    "Have you interviewed with the organisation in the last 6 months?", "Have you completed the online assessment?", "Do you have any relatives who work in the business?", "Availability for interviews",
    "Have you attended one of the open days?", "Do you have a family member on the board?", "Do you currently use the app?", "Were you introduced by a recruitment agency?", "Have you read the job description?",
    "Have you been rejected by the hiring team?", "Are you happy with the advertised salary?", "Do you have the qualifications listed in the advert?",
    "Is the pay acceptable?", "Have you applied in the last 2 years?", "Can you start on 12 January 2027?", "Link to your completed task"]) {
    assert.equal(remember(label, "Yes", false, true, true), null, label);
    assert.ok(!stillShared({ key: label.toLowerCase(), value: "Yes" }), "saved by an older version: " + label);
  }
  for (const value of ["Oakline careers page", "From my friend Sam at Oakline", "Referred by an employee", "Recruiter", "Company website", "Careers event",
    "Oakline's LinkedIn post", "Oakline newsletter", "LinkedIn message from Sam at Oakline", "Oakline LinkedIn page", "Careers site", ""]) {
    assert.equal(remember("How did you hear about us?", value, false, true, true), null, value);
    assert.deepEqual(savedAnswers([{ data: { key: "@heard", value } }]), {});
  }
  for (const value of ["LinkedIn", "LinkedIn Jobs", "Google Advert", "Job Board (other)", "Glassdoor", "Other", "University careers service"])
    assert.deepEqual(remember("How did you hear about us?", value), { key: "@heard", value });
  for (const label of ["Do you have a driving licence?", "Are you over 18?", "Do you have commercial experience with Python?", "What is your highest level of education?", "Can you work full time?"])
    assert.ok(remember(label, "Yes", false, true, true), label);
  assert.deepEqual(savedAnswers([{ data: { key: "can you drive?", value: "Yes" } }, { data: { key: "do you have the right to work in the uk?", value: "Yes" } }]), { "can you drive?": "Yes", "do you have the right to work in the uk?": "Yes" });
});

test("JH-110: holding the right to work is having it, and anything more is still asked", async () => {
  const { answer } = await import("../extension/src/lib/questions.ts");
  assert.equal(answer("Do you currently hold the right to work in the UK?", {}, facts)?.value, "Yes");
  assert.equal(answer("Do you hold a permanent right to work in the UK?", {}, facts), null);
  assert.equal(answer("Do you hold the right to work in Germany?", {}, facts, true), null);
});
