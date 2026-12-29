// JH-116 (27 Dec 2026): a graduate with projects and a shop job saw no jobs, because the
// matching knew a role only from job titles already on the CV.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { guessRole, MAX_ROLES, ownRole, ROLE_CHOICES, roleLabel, roleSearch, rolesToSave, savedChoices, SHOWN_FIRST, withTyped } from "../src/lib/targetRole.ts";
import { feedEvidence, searchRoles } from "../src/lib/agent/feedEvidence.ts";
import { feedVerdict } from "../src/lib/agent/feedMatch.ts";
import { EMPTY_ELIGIBILITY } from "../src/lib/knockouts.ts";
import { afterSetup, rememberPendingJob } from "../src/lib/startRouting.ts";
import RolePicker from "../src/app/start/RolePicker.tsx";

const NOW = new Date("2026-12-27T12:00:00Z");
const GRADUATE = `Priya Example
London | priya@example.test

PROFILE
MSc Computer Science student. I like building web products and testing them well.

SKILLS
Languages: Python, JavaScript, TypeScript, SQL, Java
Frameworks: React, Node.js, Flask

PROJECTS
Rideshare | React, Node.js, PostgreSQL | 2026
• Built a ride booking web app with React and Node.js.

EXPERIENCE
Sales Assistant, Corner Shop, London, Oct 2025 - Present
• Serve customers in a busy store.
`;
const ENGINEER = `Arjun Example
London | arjun@example.test

EXPERIENCE
Software Engineer | Brightlane | Jul 2023 - Aug 2025
• Built REST APIs in Python and FastAPI.
Junior Web Developer | Oakline | Jan 2022 - Jul 2023
• Built React screens.
Barista | Bean Bar | 2019 - 2021
• Made coffee.

SKILLS
Python, React, SQL, Docker
`;
const job = { external_id: "1", board: "ashby" as const, slug: "oakline", company: "Oakline", url: "https://jobs.ashbyhq.com/oakline/1",
  title: "Software Engineer", location: "London", posted_at: "2026-12-20T00:00:00Z",
  description: "Join our product team. You will use Python, React, TypeScript and SQL with other engineers." };
const settings = { ...EMPTY_ELIGIBILITY, yearsExperience: 0, rightToWork: { ...EMPTY_ELIGIBILITY.rightToWork, status: "time_limited" as const } };

test("a graduate without the job title on the CV finds the job once we know what they want", () => {
  assert.equal(feedVerdict(GRADUATE, [], settings, [], NOW.getTime())(job).verdict, "Skip");
  const role = guessRole(GRADUATE);
  assert.equal(role, "software");
  const wanted = searchRoles(null, null, { targetRoles: rolesToSave([role!]) });
  assert.equal(feedVerdict(GRADUATE, wanted.roles, settings, [], NOW.getTime(), [], wanted.only)(job).verdict, "Apply");
});


const cv = (work: string, about = "") => `Jo Lee\nLondon\n\nPROFILE\n${about}\n\nEXPERIENCE\n${work}\n`;

test("what they say they want comes first, then the title of their latest job", () => {
  assert.equal(guessRole(cv("Software Engineer | Acme | Jan 2020 - Jan 2024\n• Built APIs in Java", "Seeking a data analyst role.")), "data-analyst");
  assert.equal(guessRole(cv("Data Analyst | Acme | Jan 2020 - Jan 2024\n• SQL", "Data analyst looking for a software engineer role.")), "software");
  for (const title of ["Software Engineer", "Senior Software Engineer", "Software Engineer II", "Full Stack Developer (Contract)", "Junior Web Developer", "Java Developer"])
    assert.equal(guessRole(cv(`${title} | Acme | Jan 2020 - Present\n• Built APIs`)), "software", title);
  assert.equal(guessRole(cv("Marketing Manager | Acme | Jan 2018 - Present\n• Ran campaigns")), "marketing");
  assert.equal(guessRole("  "), null);
});

test("nothing is guessed from a tool, an employer's name or another trade", () => {
  for (const [work, about] of [
    ["Registered Nurse | City Hospital | Jan 2019 - Jan 2024\n• Cared for patients", ""],
    ["Senior Accountant | Hale & Co | Jan 2014 - Present\n• Excel, Power BI and Tableau dashboards", "ACA-qualified accountant and Durham graduate."],
    ["UX Designer | Studio | Jan 2016 - Present\n• HTML, JavaScript, React and Vue prototypes", "Design graduate."],
    ["Mobile Engineer | Otis Lifts | Jan 2016 - Present\n• Repaired lifts", ""],
    ["PA to the Marketing Manager | Acme | Jan 2016 - Present\n• Diary", ""],
    ["Store Manager | Corner Shop | Jan 2018 - Present\n• Beat the sales target by 15% through local marketing", ""],
    ["Software Sales Executive | Acme | Jan 2019 - Present\n• Worked with marketing to target new accounts", ""],
    ["Receptionist | Bright Marketing Agency | Jan 2016 - Present\n• Answered calls", ""],
    ["Recruitment Consultant, Software Engineer desk | Hays | Jan 2016 - Present\n• Filled roles", ""],
    ["Project Manager | Acme | Jan 2016 - Present\n• Delivery", "Project manager seeking a delivery role at a web development company."],
    ["Restaurant Manager | Bistro | Jan 2020 - Present\n• Ran the floor", "Not looking for software engineer roles."],
    ["Office Manager | Hays | Jan 2020 - Present\n• Ran the desk", "Looking for a role in software engineer recruitment."],
    ["Web Developer | Old Co | Jan 2010 - Jan 2012\n• Built sites\nRestaurant Manager | Bistro | Jan 2013 - Present\n• Ran the floor", ""],
  ]) assert.equal(guessRole(cv(work, about)), null, work);
});

test("a choice is saved as job titles and read back as the same choice", () => {
  const own = ownRole("  Civil,  engineer\n");
  assert.equal(roleLabel(own), "Civil engineer");
  assert.equal(ownRole(" , "), "");
  assert.equal(roleLabel(ownRole("HR")), "HR");
  const chosen = ["ai", own];
  const titles = rolesToSave(chosen);
  assert.deepEqual(titles, ["Machine Learning Engineer", "AI Engineer", "Civil engineer"]);
  assert.deepEqual(savedChoices({ targetRoles: titles }), chosen);
  assert.equal(roleSearch(own), "Civil engineer");
  for (const { id, label } of ROLE_CHOICES) {
    assert.deepEqual(savedChoices({ targetRoles: rolesToSave([id]) }), [id]);
    assert.ok(roleSearch(id) && roleLabel(id) === label);
  }
  for (const bad of [null, undefined, {}, { targetRoles: 4 }, { targetRoles: [null, 3, ""] }]) assert.deepEqual(savedChoices(bad), []);
  assert.equal(rolesToSave(ROLE_CHOICES.map((role) => role.id)).length, rolesToSave(ROLE_CHOICES.slice(0, MAX_ROLES).map((role) => role.id)).length);
});

test("once a job is chosen, the titles on the CV no longer decide", () => {
  assert.deepEqual(searchRoles(null, "Backend Engineer", null), { roles: ["Backend Engineer"], only: false });
  assert.deepEqual(searchRoles(null, "Backend Engineer", { targetRoles: ["Data Analyst"] }), { roles: ["Data Analyst"], only: true });
  assert.equal(feedEvidence(ENGINEER, []).hasRole("Software Engineer"), true);
  const only = feedEvidence(ENGINEER, ["Data Analyst"], true);
  assert.equal(only.hasRole("Software Engineer"), false);
  assert.equal(only.hasRole("Data Analyst"), true);
});

test("setup ends at the job they came with, or at their jobs", () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  assert.equal(afterSetup(storage), "/jobs?welcome=1");
  rememberPendingJob("https://jobs.example.test/1", storage);
  assert.equal(afterSetup(storage), "/app?welcome=1");
  // Looking does not use the job up: Tailor still has to read it.
  assert.equal(afterSetup(storage), "/app?welcome=1");
  assert.equal(afterSetup({ getItem() { throw Error("blocked"); } }), "/jobs?welcome=1");
});

test("a job typed but not added is still saved, and the picker stops at three", () => {
  assert.deepEqual(withTyped(["software"], " QA "), ["software", ownRole("QA")]);
  assert.deepEqual(withTyped(["software"], "x"), ["software"]);
  assert.deepEqual(withTyped(["software", "ai", "cloud"], "QA"), ["software", "ai", "cloud"]);
  const own = ownRole("Civil engineer");
  const html = renderToStaticMarkup(createElement(RolePicker, { roles: ["software", "ai", own], typed: "", onChange() {}, onTyped() {} }));
  assert.equal((html.match(/checked=""/g) ?? []).length, 3);
  assert.match(html, /Civil engineer/);
  assert.match(html, /Three is the most/);
});

test("a line of programming languages does not end the skills section", () => {
  const skillsCv = (line: string) => `Sam Example\n\nSKILLS\n${line}\nFrameworks: React, Node.js, Flask\nTools: Docker, PostgreSQL\n\nEDUCATION\nBSc Computing`;
  const advert = "You will use Python, TypeScript, React, Flask and Docker.";
  assert.equal(feedEvidence(skillsCv("Languages: Python, TypeScript, SQL"), ["Software Engineer"], true)("Software Engineer", advert), 5);
  // Spoken languages end the section, as before: they are not skills to match on.
  assert.equal(feedEvidence(skillsCv("React, Flask, Docker\\nLanguages: English, French").replace("\\n", "\n"), ["Software Engineer"], true)("Software Engineer", advert + " English and French help."), 3);
  // A section of its own still ends the skills.
  assert.equal(feedEvidence("Sam Example\n\nSKILLS\nReact, Flask, Docker\n\nLANGUAGES\nEnglish, Hindi", ["Software Engineer"], true)("Software Engineer", advert + " English and Hindi help."), 3);
});

test("a chosen job never costs a marketer the adverts their own title matched", () => {
  const { hasRole } = feedEvidence("", rolesToSave(["marketing"]), true);
  for (const title of ["Marketing Executive", "Senior Marketing Manager", "Digital Marketing Executive", "Junior Marketing Assistant"]) assert.ok(hasRole(title), title);
  for (const title of ["Product Marketing Manager", "Marketing Data Analyst", "Sales Executive"]) assert.ok(!hasRole(title), title);
});

// ── JH-119: jobs outside software ────────────────────────────────────────────

// Every title the brief names. They are what a choice is compared with, so none may go missing.
const NEW_TITLES: Record<string, string[]> = {
  qa: ["QA Engineer", "Test Engineer", "QA Analyst", "Test Analyst", "Software Tester", "Quality Assurance Engineer", "SDET", "Software Development Engineer in Test"],
  hr: ["HR Assistant", "HR Administrator", "HR Officer", "HR Advisor", "People Operations Associate", "People Coordinator", "HR Coordinator", "Talent Acquisition Coordinator"],
  "customer-support": ["Customer Support Specialist", "Customer Support Associate", "Customer Service Advisor", "Customer Success Associate", "Support Specialist"],
  "tech-support": ["Technical Support Engineer", "Support Engineer", "IT Support Engineer", "IT Support Analyst", "Service Desk Analyst"],
  finance: ["Finance Assistant", "Finance Analyst", "Accounts Assistant", "Junior Accountant", "Financial Analyst"],
  design: ["Product Designer", "UX Designer", "UI Designer", "UX Researcher", "Graphic Designer"],
  "business-analyst": ["Business Analyst", "Junior Business Analyst", "Operations Analyst"],
  operations: ["Operations Associate", "Operations Coordinator", "Operations Assistant", "Project Coordinator"],
  sales: ["Sales Development Representative", "Business Development Representative", "Account Executive", "Sales Associate"],
};
test("the search behind See all UK jobs finds titles of the same kind", () => {
  for (const { id, titles, search } of ROLE_CHOICES) assert.ok(titles.some((title) => title.toLowerCase().includes(search.toLowerCase())), id);
});

const finds = (id: string) => feedEvidence("", rolesToSave([id]), true).hasRole;
/** The kinds that show this advert. */
const kindsFor = (advert: string) => ROLE_CHOICES.map((role) => role.id).filter((id) => finds(id)(advert));

test("each new kind finds its own titles at every level, and nobody else's", () => {
  for (const [id, titles] of Object.entries(NEW_TITLES)) {
    const saved = rolesToSave([id]);
    for (const title of titles) {
      assert.ok(saved.includes(title), `${id} has lost ${title}`);
      for (const advert of [title, "Junior " + title, "Graduate " + title, "Senior " + title]) assert.ok(finds(id)(advert), `${id}: ${advert}`);
    }
    // The longer list, too: every title is shown by this kind and by no other new one.
    for (const title of saved) assert.deepEqual(kindsFor(title).filter((kind) => kind in NEW_TITLES), [id], title);
  }
});

test("adverts are written in many ways, and each is shown under one kind", () => {
  const adverts: Record<string, string[]> = {
    qa: ["Graduate Test Engineer", "QA Engineer (Automation)", "Senior QA Engineer, Payments", "Quality Assurance Analyst", "Software Tester - Manual", "Junior QA Automation Engineer", "QA Engineer II", "Test Automation Engineer | Remote", "Lead SDET", "QA Tester (Games)", "Engineer, QA"],
    hr: ["People Operations Associate, UK", "HR Co-ordinator", "HR Adviser (12 month FTC)", "Human Resources Assistant", "People & Culture Coordinator", "Graduate HR Administrator - Leeds", "HR Officer, Part time", "Part-time HR Administrator", "HR Operations Administrator", "Recruitment Administrator", "Associate, People Operations", "Talent Acquisition Co-ordinator"],
    "customer-support": ["Customer Support Representative", "Customer Service Adviser", "Customer Support Agent (Night shift)", "Customer Success Associate, EMEA", "Customer Services Advisor", "Junior Customer Support Specialist", "Customer Support Rep", "Specialist, Customer Support", "Customer Support Specialist UK", "Customer Service Administrator", "Customer Service Executive - Hull"],
    "tech-support": ["1st Line Support Engineer", "First Line IT Support Engineer", "2nd/3rd Line Support Analyst", "IT Helpdesk Analyst", "Service Desk Analyst - Shifts", "Technical Support Engineer II", "Customer Support Engineer", "IT Support Technician", "Application Support Analyst", "Graduate Technical Support Engineer (London)", "Product Support Specialist", "IT Support Officer"],
    finance: ["Accounts Assistant - Part time", "Graduate Accountant", "Trainee Accountant (AAT)", "Assistant Accountant", "Finance Analyst, Commercial", "Accounts Payable Assistant", "FP&A Analyst", "Finance Administrator / Office Support", "Senior Financial Analyst", "Accounts Payable Clerk", "Credit Controller"],
    design: ["Junior Product Designer (UX)", "UX/UI Designer", "UI / UX Designer", "User Experience Designer", "Senior Product Designer - Growth", "Digital Designer", "User Researcher", "Graphic Designer, Brand", "Designer, Product"],
    "business-analyst": ["Business Analyst - Payments", "Graduate Business Analyst (2027)", "Technical Business Analyst", "IT Business Analyst", "Business Systems Analyst", "Business Operations Analyst"],
    operations: ["Operations Associate (Fintech)", "Business Operations Associate", "Operations Co-ordinator", "Project Administrator", "Operations Executive", "Junior Project Coordinator, Events", "Graduate Operations Assistant 2027", "Project Support Officer"],
    sales: ["Sales Development Rep", "SDR (German speaking)", "Business Development Executive", "Account Executive, Mid-Market", "Mid-Market Account Executive", "Account Executive UK", "Sales Executive - Leeds", "Graduate Sales Development Representative", "Representative, Sales Development", "Sales Development Executive", "Associate, Sales Development"],
  };
  for (const [id, titles] of Object.entries(adverts)) for (const title of titles) assert.deepEqual(kindsFor(title), [id], title);
  assert.ok(Object.values(adverts).flat().length >= 60);
});

test("a job that only shares a word with a new kind is not shown", () => {
  for (const advert of [
    // Those who lead, or sit beside, the work.
    "QA Manager", "Head of QA", "Test Lead Manager", "HR Manager", "HR Business Partner", "Head of People", "People Director", "Talent Partner", "Finance Director", "Finance Manager", "Finance Business Partner", "Financial Controller",
    "Head of Design", "Design Director", "Product Design Manager", "Customer Support Manager", "Customer Success Manager", "Head of Customer Support", "Service Desk Manager", "Business Analysis Manager", "Operations Manager", "Director of Operations", "Project Manager",
    "Sales Manager", "Sales Director", "Account Manager", "Account Director", "Business Development Manager", "Partner Manager",
    // Engineers and scientists with an office word in the title.
    "Sales Engineer", "Senior Sales Engineer", "Customer Engineer", "Engineer, Customer Engineering", "Operations Research Scientist", "Design Verification Engineer", "Design Engineer", "Product Design Engineer", "HR Systems Developer", "Finance Systems Engineer",
    "Machine Learning Operations Engineer", "Security Operations Analyst", "Network Operations Engineer", "People Scientist", "Test Pilot", "Penetration Tester", "Financial Crime Data Scientist", "Quality Engineer", "Quality Assurance Officer",
    // Shops, care, trades.
    "Sales Assistant", "Shop Assistant", "Store Manager", "Retail Sales Advisor", "Warehouse Operative", "Bar Staff", "Support Worker", "Learning Support Assistant", "Customer Assistant", "Interior Designer", "Fashion Designer", "Kitchen Designer", "Recruitment Consultant", "Financial Adviser",
  ]) assert.deepEqual(kindsFor(advert).filter((id) => id in NEW_TITLES), [], advert);
  assert.ok(!finds("qa")("Software Engineer"));
  assert.ok(!finds("customer-support")("Customer Support Engineer"));
});

test("the choices that were there before match what they matched before", () => {
  // "In test" was, and is, among a software engineer's jobs. It does not bring the others to a tester.
  assert.ok(finds("software")("Software Development Engineer in Test"));
  for (const advert of ["Backend Engineer", "Software Developer", "Full Stack Engineer"]) {
    assert.ok(finds("software")(advert), advert);
    assert.deepEqual(kindsFor(advert).filter((id) => id in NEW_TITLES), [], advert);
  }
  // A shop job on a CV finds shop jobs, never the office kind.
  const shop = feedEvidence("Sam Lee\nLondon\n\nEXPERIENCE\nSales Associate | Corner Shop | Oct 2025 - Present\n• Served customers", []);
  assert.equal(shop.hasRole("Sales Development Representative"), false);
  assert.equal(shop.hasRole("Account Executive"), false);
});

test("a short word typed by hand is the choice it stands for, and any other title stays as typed", () => {
  const short = { QA: "qa", hr: "hr", BA: "business-analyst", SDR: "sales", UX: "design", " ui ": "design", ML: "ai", AI: "ai", "IT support": "tech-support", dev: "software", SWE: "software" };
  for (const [typed, id] of Object.entries(short)) assert.deepEqual(withTyped([], typed), [id], typed);
  assert.deepEqual(withTyped(["qa"], "QA"), ["qa"], "ticked already: not added twice");
  // PM is a product or a project manager. Only they know, so it is kept and nothing is asked.
  for (const typed of ["PM", "Devops", "QA Lead", "HR Business Partner", "Customer Support Engineer", "Graphic Designer", "Sales Executive", "Civil engineer", "constructor"]) {
    assert.equal(roleLabel(ownRole(typed)), typed);
    assert.deepEqual(rolesToSave([ownRole(typed)]), [typed]);
  }
});

test("a title typed by hand is still that title when it is read back", () => {
  // One title of a long list was typed, not ticked: the page must not say "Design" and show graphic designers only.
  for (const typed of ["Graphic Designer", "Sales Executive", "Accounts Assistant", "Customer Support Engineer"]) {
    assert.deepEqual(savedChoices({ targetRoles: [typed] }), [ownRole(typed)]);
    const { roles, only } = searchRoles(null, null, { targetRoles: [typed] });
    assert.deepEqual([roles, only], [[typed], true]);
  }
  const { hasRole } = feedEvidence("", ["Graphic Designer"], true);
  assert.ok(hasRole("Junior Graphic Designer (Brand)") && !hasRole("UX Researcher"));
  assert.deepEqual(savedChoices({ targetRoles: rolesToSave(["design", ownRole("Sales Executive")]) }), ["design", ownRole("Sales Executive")]);
});

test("what older accounts saved is still read, and a short word they typed finds its adverts now", () => {
  assert.deepEqual(savedChoices({ targetRoles: ["Data Analyst"] }), ["data-analyst"]);
  assert.deepEqual(savedChoices({ targetRoles: ["AI Engineer"] }), ["ai"]);
  assert.deepEqual(savedChoices({ targetRoles: ["Marketing Executive", "Marketing Assistant"] }), ["marketing"]);
  assert.deepEqual(savedChoices({ targetRoles: "Software Engineer, Civil engineer; PM" }), ["software", ownRole("Civil engineer"), ownRole("PM")]);
  assert.deepEqual(savedChoices({ targetRoles: ["HR", "QA"] }), ["hr", "qa"]);
  const wanted = searchRoles(null, null, { targetRoles: ["QA"] });
  assert.deepEqual(wanted, { roles: rolesToSave(["qa"]), only: true });
  assert.ok(feedEvidence("", wanted.roles, true).hasRole("Graduate Test Engineer"));
});

const SHOP = "Sales Assistant, Corner Shop, London, Oct 2025 - Present\n• Served customers and reached the sales target";

test("a CV that is plain about a job outside software is read", () => {
  // The title of their latest job, with a tool of that trade beside it.
  const held: Record<string, string> = {
    qa: "QA Engineer | Brightlane | Mar 2022 - Present\n• Wrote test cases and Selenium regression tests",
    hr: "Senior HR Officer | Elm Council | Jan 2021 - Present\n• Ran onboarding and right to work checks",
    "tech-support": "1st Line Support Engineer | Cedar Health | Jun 2022 - Present\n• Closed tickets and password resets in Active Directory",
    finance: "Accounts Assistant | Hale & Co | Jan 2022 - Present\n• Posted invoices in Xero and did bank reconciliations",
    design: "Product Designer | Maple Pay | Jan 2021 - Present\n• Ran user research and built wireframes in Figma",
    "business-analyst": "Junior Business Analyst | Larch Bank | Jan 2020 - Present\n• Gathered requirements and wrote user stories",
    "customer-support": "Customer Support Specialist | Oak Software | Jan 2020 - Present\n• Answered tickets in Zendesk",
    operations: "Operations Coordinator | Birch Labs | Jan 2019 - Present\n• Managed suppliers and purchase orders",
    sales: "Sales Development Representative | Oak Software | Jan 2021 - Present\n• Made cold calls and kept the pipeline in Salesforce",
  };
  assert.deepEqual(Object.keys(held).sort(), Object.keys(NEW_TITLES).sort());
  for (const [id, work] of Object.entries(held)) assert.equal(guessRole(cv(work)), id, work);
  for (const id of ["customer-support", "operations", "sales"])
    assert.equal(guessRole(cv(held[id]) + "\nEDUCATION\nBA English, University of Leeds, 2012 - 2015"), id, "a degree long over: " + id);
  // What they say they want, whatever they do now.
  for (const [id, wish] of Object.entries({
    qa: "Looking for a graduate QA role.", hr: "Seeking an HR assistant role in Leeds.", "tech-support": "Looking for an IT support analyst role.",
    finance: "Aspiring accountant with a love of numbers.", design: "Seeking a junior UX designer role.", "business-analyst": "Looking for a business analyst role in a bank.",
    "customer-support": "Seeking a customer support role at a software company.", operations: "Looking for an operations associate role.", sales: "Seeking a Sales Development Representative role.",
  })) assert.equal(guessRole(cv(SHOP, wish)), id, wish);
  for (const [id, wish] of Object.entries({ hr: "MSc student seeking a graduate role in HR.", finance: "Looking for a career in finance.", design: "Seeking a junior position in UX design.", operations: "Looking for a first role in operations." }))
    assert.equal(guessRole(cv(SHOP, wish)), id, wish);
  // The degree they are doing, when their jobs are the ones students do, or the same trade.
  for (const [id, about] of Object.entries({
    hr: "MSc International Human Resource Management student.", finance: "BSc (Hons) Accounting and Finance graduate.",
    design: "MA User Experience Design student.", "business-analyst": "MSc Business Analysis student.",
  })) for (const job of [SHOP, "Bar Staff | The Crown | Oct 2025 - Present\n• Served drinks", "Care Assistant | Elm Care Home | Oct 2025 - Present\n• Helped residents", "Warehouse Operative | Depot | Oct 2025 - Present\n• Packed parcels"])
    assert.equal(guessRole(cv(job, about)), id, about + job);
  const lagos = "HR Officer | Lagos Bank | Jan 2020 - Aug 2025\n• Kept employee records";
  assert.equal(guessRole(cv(SHOP + "\n" + lagos, "MSc Human Resource Management student.")), "hr");
  // A place, or the words everyone writes, is not another wish.
  for (const wish of ["Seeking a new role in Leeds.", "Looking for a challenging role in a growing company."]) assert.equal(guessRole(cv(held.hr, wish)), "hr", wish);
  // Where a job was held is not where they studied, and an employer that teaches is an employer.
  assert.equal(guessRole(cv("HR Officer | University of Kent | Jan 2019 - Present\n• Ran onboarding") + "\nEDUCATION\nBA English, University of Leeds, 2012 - 2015"), "hr");
});

test("a job beside a degree is never read as the job they want", () => {
  const beside = [SHOP,
    "Sales Associate | Zara | Sep 2025 - Present\n• Helped customers on the shop floor",
    "Sales Executive | Phone Shop | Sep 2025 - Present\n• Sold phones, used the CRM",
    "Customer Service Advisor | Tesco | Oct 2025 - Present\n• Answered customers and closed tickets",
    "Customer Support Associate | Call Centre Ltd | Oct 2025 - Present\n• Closed 40 tickets a day in Zendesk",
    "Business Development Executive | Door to Door Ltd | Jun 2025 - Present\n• Made cold calls and kept the CRM",
    "Operations Assistant | Parcel Depot | Oct 2025 - Present\n• Picked and packed orders from suppliers",
    "Operations Associate | Fulfilment Centre | Oct 2025 - Present\n• Loaded vans, checked suppliers",
    "Project Assistant | Students' Union | Oct 2025 - Present\n• Wrote minutes for stakeholders",
    "Warehouse Operative | Depot | Oct 2025 - Present\n• Packed parcels", "Bar Staff | The Crown | Oct 2025 - Present\n• Served drinks",
    "Care Assistant | Elm Care Home | Oct 2025 - Present\n• Helped residents", "Customer Assistant | Boots | Oct 2025 - Present\n• Worked on the tills",
    "IT Support Technician | Kent College | Oct 2025 - Present\n• Fixed Windows laptops", "HR Assistant | Students' Union | Oct 2025 - Present\n• Ran onboarding", "Graphic Designer | Freelance | Jan 2025 - Present\n• Logos in Illustrator"];
  const study = [["Business Management student.", ""], ["Recent graduate, friendly and reliable.", ""],
    // The CV does not say "student", but the dates do, or nothing says when the degree was.
    ["Friendly and reliable.", "\nEDUCATION\nMSc International Business, University of Kent, Sep 2025 - Sep 2026"],
    ["Friendly and reliable.", "\nEDUCATION\nMBA | University of East London | 2024 - Present"], ["Friendly and reliable.", "\nEDUCATION\nMSc International Business\nUniversity of Kent\nSep 2025 - Sep 2026"]];
  for (const job of beside) for (const [about, education] of study) assert.equal(guessRole(cv(job, about) + education), null, job + about + education);
  // Shops and depots use these titles too, so with no word about studies they are asked just the same.
  for (const job of beside.slice(0, 13).filter((one) => !/Call Centre|Door to Door/.test(one))) assert.equal(guessRole(cv(job)), null, job);
  // It does not hide what is plain, either.
  for (const job of beside.filter((one) => /^(?:Sales Assistant|Customer Service Advisor|Customer Assistant|Warehouse|Bar )/.test(one)))
    assert.equal(guessRole(GRADUATE.replace(/Sales Assistant[\s\S]*/, job)), "software", job);
});

test("a title that other trades use is not enough, and signs that disagree are asked about", () => {
  for (const [work, about] of [
    ["Test Engineer | Otis Lifts | Jan 2016 - Present\n• Tested lift motors on site", ""],
    ["PA to the HR Director | Acme | Jan 2016 - Present\n• Diary and onboarding packs", ""],
    ["Receptionist | People First HR | Jan 2016 - Present\n• Answered calls about payroll", ""],
    ["Support Worker | Elm Care | Jan 2018 - Present\n• Supported residents and kept tickets", ""],
    ["Learning Support Assistant | Hill School | Jan 2018 - Present\n• Ran the Windows and hardware club", ""],
    ["Finance Manager | Hale & Co | Jan 2014 - Present\n• Budgets and forecasts", ""],
    ["Product Designer | Oak Chairs | Jan 2018 - Present\n• Designed chairs in SolidWorks", ""],
    ["Kitchen Designer | Wrens | Jan 2018 - Present\n• Drew kitchens, made mock-ups", ""],
    ["Business Development Manager | Acme | Jan 2016 - Present\n• Pipeline and CRM", ""],
    ["Warehouse Operations Assistant | Depot | Jan 2016 - Present\n• Checked suppliers", ""],
    // Two jobs wanted, or a job for the weekend.
    ["Barista | Bean Bar | 2024 - Present\n• Made coffee", "Looking for a data analyst or business analyst role."],
    ["Barista | Bean Bar | 2024 - Present\n• Made coffee", "Looking for part-time customer service work, or a customer service role in a shop."],
    [SHOP, "Seeking a sales role in a busy store."],
    // The degree or the skills say one thing, and the last job another.
    ["Business Analyst | Larch Bank | Jan 2020 - Aug 2025\n• Gathered requirements", "MSc Data Science student. Pandas, NumPy and regression."],
    ["Graphic Designer | Freelance | Jan 2022 - Present\n• Logos in Illustrator", "MSc Computer Science student. React, Node.js, TypeScript and Java."],
    ["Finance Assistant | Students' Union | Oct 2025 - Present\n• Paid invoices", "MSc Human Resource Management student."],
    [SHOP, "MSc Finance student. Power BI, Tableau and Excel."],
    [SHOP, "MSc Business Analytics student."],
    [SHOP, "Economics student with an interest in finance, HR and design."],
    ["QA Engineer | Infosys | Jan 2021 - Aug 2025\n• Selenium test cases", "MSc Project Management student."],
    // They want something this list does not have. Their last job is not the answer.
    ["Accounts Assistant | Hale & Co | Jan 2022 - Present\n• Posted invoices in Xero", "Looking for a role in sales."],
    ["HR Officer | Elm Council | Jan 2021 - Present\n• Ran onboarding", "Seeking a career change to work as a teacher."],
  ]) assert.equal(guessRole(cv(work, about)), null, work + about);
  // The word "student" is not there, but the dates say it: the last degree came after the job, or beside it.
  const dated = (subject: string, job: string, skills = "") => `Li Wei\nLondon | li@example.test\n\nEDUCATION\n${subject}, University of Kent, Sep 2025 - Sep 2026\n\nEXPERIENCE\n${job}\n\nSKILLS\n${skills}`;
  assert.equal(guessRole(dated("MSc Data Science", "Finance Assistant | ABC Trading | Jul 2023 - Aug 2025\n• Processed invoices", "Python, pandas, NumPy, scikit-learn")), null);
  assert.equal(guessRole(dated("MSc Human Resource Management", SHOP, "Excel, Word")), "hr");
  assert.equal(guessRole(dated("MSc Marketing", "Customer Success Associate | Oak Software | Oct 2025 - Present\n• Answered tickets in Zendesk")), null);
  assert.equal(guessRole(dated("MSc Computer Science", "QA Engineer | Infosys | Jan 2021 - Aug 2025\n• Selenium test cases", "Python, Selenium")), null);
  // An older degree does not hide what they do now.
  assert.equal(guessRole(dated("MSc Computer Science", SHOP, "React, Node.js, TypeScript, Java").replace("EXPERIENCE", "BSc Accounting and Finance, University of Dhaka, 2018 - 2022\n\nEXPERIENCE").replace("EDUCATION", "Accounting and Finance graduate, now studying computing.\n\nEDUCATION")), "software");
  // Two kinds in one wish, or a job to go with the studies.
  for (const wish of ["Seeking a sales or customer support role.", "Seeking a Sales Development Representative or customer support role.", "Looking for a customer service role while I study.", "Looking for evening customer service jobs."])
    assert.equal(guessRole(cv(SHOP, wish)), null, wish);
  // The sector is not the job.
  assert.equal(guessRole(cv(SHOP, "Looking for a software engineer role in finance.")), "software");
  assert.equal(guessRole(cv(SHOP, "Seeking a data analyst role in an HR team.")), "data-analyst");
});

const picker = (roles: string[]) => {
  const html = renderToStaticMarkup(createElement(RolePicker, { roles, typed: "", onChange() {}, onTyped() {} }));
  const chips = [...html.matchAll(/<label[^>]*data-role="([^"]*)"[^>]*>(.*?)<\/label>/g)].map(([, id, inside]) => ({ id, ticked: /checked=""/.test(inside) }));
  return { html, chips };
};

test("the picker opens with eight choices from every side of the list, and the rest behind one button", () => {
  const { html, chips } = picker([]);
  assert.equal(SHOWN_FIRST, 8);
  assert.deepEqual(chips.map((chip) => chip.id), ROLE_CHOICES.slice(0, SHOWN_FIRST).map((role) => role.id));
  assert.ok(chips.some((chip) => !(chip.id in NEW_TITLES)) && chips.some((chip) => chip.id in NEW_TITLES), "software people and everyone else see that it is for them");
  assert.equal((html.match(/More kinds of jobs/g) ?? []).length, 1);
  assert.equal(new Set(ROLE_CHOICES.map((role) => role.id)).size, 17);
});

test("what the CV says, or what was saved, comes first and is ticked, wherever it is in the list", () => {
  for (const { id } of ROLE_CHOICES) {
    const { chips } = picker([id]);
    assert.deepEqual(chips[0], { id, ticked: true });
    assert.equal(chips.length, SHOWN_FIRST);
    assert.equal(chips.filter((chip) => chip.ticked).length, 1);
  }
  const mine = ["sales", ownRole("Civil engineer"), "qa"];
  assert.deepEqual(picker(mine).chips.slice(0, 4).map((chip) => chip.id), [...mine, "software"]);
  assert.match(picker(mine).html, /<button[^>]*disabled=""[^>]*>More kinds of jobs/, "three chosen: nothing more can be ticked");
});

// ── JH-140: AI is a field of its own ─────────────────────────────────────────

test("who chose AI sees AI jobs, however they are written, and no other software job", () => {
  const ai = finds("ai");
  for (const advert of [
    "Machine Learning Engineer", "Applied AI Engineer", "ML Research Engineer", "Software Engineer, Machine Learning", "Forward Deployed AI Engineer", "LLM Engineer", "Computer Vision Engineer",
    "AI Engineer", "Senior AI Engineer", "Graduate Machine Learning Engineer (2027)", "AI/ML Engineer", "AI & ML Engineer", "NLP Engineer", "GenAI Engineer", "Generative AI Developer", "MLOps Engineer", "Deep Learning Engineer",
    "Artificial Intelligence Engineer", "Software Engineer - AI Platform", "Backend Engineer (LLMs)", "Python Developer | AI", "Research Scientist, NLP", "Machine Learning Researcher", "Applied Scientist, Machine Learning", "Full-Stack AI Engineer", "Machine Learning Engineer Intern", "Lead ML Engineer", "Machine-Learning Engineer",
    "AI Engineering Internship Program (Summer 2027)", "Graduate AI Engineering Programme", "Software Engineering Intern (AI)",
    // The team they join is not the job.
    "Machine Learning Engineer, Sales Intelligence", "AI Engineer (Marketing)", "ML Engineer - Network Engineering", "Neural Network Engineer, Machine Learning",
  ]) assert.ok(ai(advert), advert);
  for (const advert of [
    "Software Engineer", "Backend Engineer", "Full Stack Developer", "Frontend Engineer", "Web Developer", "Product Engineer", "Forward Deployed Engineer", "Data Engineer", "Data Scientist", "Research Engineer", "Platform Engineer",
    // Other jobs with the word in the title.
    "AI Product Manager", "AI Sales Lead", "Head of AI", "Engineering Manager, Machine Learning", "AI Engineering Lead", "AI Consultant", "AI Trainer", "AI Research Assistant", "Sales Engineer, AI", "AI Engineer Recruiter", "Technical Recruiter - ML Engineers", "Account Executive, AI", "AI Policy Analyst",
    "AI Developer Advocate", "Developer Relations Lead, AI", "Head of AI (Principal Engineer)", "Director, AI Research Scientist", "UX Researcher, AI",
    "Support Engineer, AI", "QA Engineer (AI)", "Electrical Engineer - AI Data Centres", "Network Engineer, AI Infrastructure", "Mechanical Engineer, AI Hardware", "AI Data Centre Engineers",
    // The letters, not the word.
    "HTML Developer", "Email Developer", "Aircraft Engineer", "Maintenance Engineer", "YAML Engineer",
  ]) assert.ok(!ai(advert), advert);
});

test("who chose Software engineer sees what they saw, and who chose both sees both", () => {
  // As it was on 28 December 2026, AI adverts included.
  const before: [string, boolean][] = [
    ["Software Engineer", true], ["Backend Engineer", true], ["AI Engineer", true], ["Senior AI Engineer", true], ["Machine Learning Engineer", true], ["ML Engineer", true], ["Applied AI Engineer", true], ["LLM Engineer", true], ["Software Engineer, Machine Learning", true], ["Generative AI Developer", true],
    ["ML Research Engineer", false], ["Forward Deployed AI Engineer", false], ["Computer Vision Engineer", false], ["AI/ML Engineer", false], ["Research Scientist, NLP", false], ["AI Product Manager", false],
  ];
  const both = feedEvidence("", rolesToSave(["ai", "software"]), true).hasRole;
  for (const [advert, seen] of before) {
    assert.equal(finds("software")(advert), seen, advert);
    assert.equal(both(advert), advert !== "AI Product Manager", advert);
  }
  // An AI title typed by hand is that field too. The other titles of an AI team stay as typed.
  assert.ok(feedEvidence("", ["NLP Engineer"], true).hasRole("Machine Learning Engineer") && !feedEvidence("", ["NLP Engineer"], true).hasRole("Backend Engineer"));
  const either = feedEvidence("", ["AI Engineer / Backend Engineer"], true).hasRole;
  assert.ok(either("Computer Vision Engineer") && either("Software Engineer"));
  const manager = feedEvidence("", ["AI Product Manager"], true).hasRole;
  assert.ok(manager("Senior AI Product Manager") && !manager("AI Engineer") && !manager("Product Manager"));
});

test("who chose nothing sees no change: their AI title is still one of the software jobs", () => {
  for (const cv of ["Machine Learning Engineer | Acme | Jan 2022 - Present\n• Built models in Python", "Software Engineer | Acme | Jan 2022 - Present\n• Built APIs"]) {
    const { hasRole } = feedEvidence("Sam Lee\nLondon\n\nEXPERIENCE\n" + cv, []);
    for (const advert of ["Software Engineer", "Backend Engineer", "AI Engineer", "Machine Learning Engineer"]) assert.ok(hasRole(advert), advert);
    for (const advert of ["ML Research Engineer", "Forward Deployed AI Engineer", "Computer Vision Engineer"]) assert.ok(!hasRole(advert), advert);
  }
});

test("a grade in front of a title is read away, for every kind", () => {
  const wrote = ["Mid-level X", "Mid Level X", "Mid X", "Sr. X", "Sr X", "Jr. X", "Mid-Senior X", "Mid/Senior X", "Mid to Senior X", "Junior/Mid X", "Junior / Mid-Level X", "Mid - Senior X", "Graduate or Junior X", "Mid/Senior/Lead X", "Entry-Level/Junior X", "Midweight X", "Intermediate X", "X (Mid-Level)", "X - Mid Level", "X, Mid/Senior"];
  for (const { id, titles } of ROLE_CHOICES) for (const way of wrote) assert.ok(finds(id)(way.replace("X", titles[0])), `${id}: ${way.replace("X", titles[0])}`);
  // Someone who typed the job, and someone whose CV says it, too.
  for (const way of ["Mid-level X", "Sr. X", "Mid/Senior X"]) {
    assert.ok(feedEvidence("", ["Civil Engineer"], true).hasRole(way.replace("X", "Civil Engineer")), way);
    assert.ok(feedEvidence("Sam Lee\nLondon\n\nEXPERIENCE\nData Analyst | Acme | Jan 2022 - Present\n• SQL", []).hasRole(way.replace("X", "Data Analyst")), way);
  }
  // The word is part of the job, or of the place.
  assert.deepEqual(kindsFor("Mid-Market Account Executive"), ["sales"]);
  for (const advert of ["Market Account Executive", "Midwife", "Middle School Teacher", "Mid Kent Gardener", "Mid-level Manager"]) assert.deepEqual(kindsFor(advert), [], advert);
  assert.ok(!feedEvidence("", ["Market Trader"], true).hasRole("Mid-Market Trader"));
});

test("a graded title is still told what it is: a senior job stays a long shot for a graduate", () => {
  const wanted = searchRoles(null, null, { targetRoles: rolesToSave(["software"]) });
  const decide = feedVerdict(GRADUATE, wanted.roles, settings, [], NOW.getTime(), [], wanted.only);
  assert.equal(decide({ ...job, title: "Junior/Mid Software Engineer" }).verdict, "Apply");
  for (const [title, level] of [["Sr. Software Engineer", "senior"], ["Mid/Senior Software Engineer", "senior"], ["Mid-level Software Engineer", "mid-level"]]) {
    const { verdict, reason } = decide({ ...job, title });
    assert.deepEqual([verdict, reason], ["Skip", `This looks like a ${level} job.`], title);
  }
});

test("a job beside a degree is not a career, however the years of the degree are written", () => {
  for (const years of ["2025-27", "2025/27", "2025 – 27", "2025-2027", "2025 - 2027", "Sept 2025 - present", "2025 onwards"])
    for (const [title, line] of [["Customer Support Advisor | Just Eat", "Replied to live chat and tickets in Zendesk"], ["Operations Coordinator | DPD", "Planned routes and suppliers"], ["Business Development Executive | PureGym", "Used the CRM"]])
      assert.equal(guessRole(`Amy Lin\nHard working and reliable\nLondon\n\nEXPERIENCE\n${title} | Feb 2026 - Present\n• ${line}\n\nEDUCATION\nMSc Public Health | UEL | ${years}\n\nSKILLS\nExcel`), null, `${title}, ${years}`);
  // The degree was over before this job began.
  assert.equal(guessRole("Amy Lin\nHard working\nLondon\n\nEXPERIENCE\nCustomer Support Associate | Monzo | Aug 2023 - Present\n• Answered live chat and tickets in Zendesk\n\nEDUCATION\nBA History | Exeter | 2019-22\n\nSKILLS\nZendesk, Intercom"), "customer-support");
});
