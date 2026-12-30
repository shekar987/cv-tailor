import { bestOfThree } from "./support/timing.ts";
// The CV reader behind the cover letter. A letter may be sent unread, so each
// case here is something an outside review (28 Dec) got a false sentence from.
// All people and companies are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canTell, readForLetter, workplace } from "../src/lib/letterSource.ts";
import { joinWrapped, rejoin } from "../src/lib/cvLines.ts";
import { pagesToText } from "../src/lib/pdfLines.ts";
import { parseMasterExperience } from "../src/lib/bulletIds.ts";
import { smartMatch } from "../src/lib/smartMatch.ts";
import { preparePerJobCv, reviewJobCv } from "../src/lib/agent/perJobCv.ts";

const JOB = "Developer | Pine Dock | Jan 2023 - Present\n- Built booking APIs in Python";
const withProfile = (profile: string, job = JOB) => readForLetter(`Ada Quill\nPROFILE\n${profile}\nEXPERIENCE\n${job}`).years?.text ?? null;

test("a project is never told as paid work, whatever the case or order of the headings", () => {
  for (const [work, projects] of [["Work Experience", "Projects"], ["WORK HISTORY", "PERSONAL PROJECTS"], ["Employment History:", "## Academic Projects"], ["Relevant Experience", "Key projects"]]) {
    const job = `${work}\nSales Assistant | Corner Shop | 2022 - 2024\n- Served 200 customers a day`;
    const project = `${projects}\nRide Board (coursework) 2026\n- Built a booking app in React`;
    for (const cv of [`${job}\n\n${project}`, `${project}\n\n${job}`]) {
      const found = readForLetter(cv).work;
      assert.deepEqual(found.map((w) => [w.opens, w.paid]).sort(), [["At Corner Shop, ", true], ["In my project Ride Board (coursework), ", false]], cv);
    }
  }
});

test("years are only what the profile claims for the applicant", () => {
  assert.equal(withProfile("Developer with 3 years of experience in Python and SQL."), "3 years of experience in Python and SQL");
  assert.equal(withProfile("Developer with 2+ years of experience in Node.js, React and AWS, looking for a team."), "2+ years of experience in Node.js, React and AWS");
  assert.equal(withProfile("Registered nurse with 4 years of experience in acute medical and surgical wards who is moving into health technology."), "4 years of experience in acute medical and surgical wards");
  assert.equal(withProfile("Developer with 3 years of experience in Python and a love of maps."), "3 years of experience in Python");
  assert.equal(withProfile("Adviser with 3 years of experience in retail, looking for a customer support role."), "3 years of experience in retail");
  assert.equal(withProfile("Software engineer with 2+ years of software engineering at Pine Dock."), "2+ years of software engineering at Pine Dock");
  assert.equal(withProfile("I have over 4 years of experience in retail."), "over 4 years of experience in retail");
  for (const said of ["Developer with 1.5 years of experience in Python.", "Developer with nearly 2 years of experience in Python.", "Developer with less than 3 years of experience in Python.",
    "Junior developer trained by a mentor with 12 years of experience in Python.", "Working for a start-up with 2 years of runway in fintech.", "Developer seeking a team with 10 years of experience in Python.",
    "Developer with 3 years of software engineering at Other Firm.", "Requires 5 years of experience in Python.", "Developer with 2 years of experience in Python, 1 of them unpaid.", "Engineer with 2 years of experience in Python (self-taught).",
    "Graduate with 2 years of experience in personal projects.", "Developer with 2 years of experience in Python but no commercial work."])
    assert.equal(withProfile(said), null, said);
  assert.equal(readForLetter(`PROFILE\nDeveloper.\nPROJECTS\nMap Light\n- Analysed data with 10 years of experience in weather records`).years, null);
});

test("an employer is named only when the header makes it plain", () => {
  const cases: [string, string][] = [
    ["Software Engineer, Pine Dock, Hyderabad, Jul 2023 - Aug 2025", "Pine Dock"], ["Developer | Pine Dock, Leeds | 2022 - 2024", "Pine Dock"], ["Pine Dock Ltd — Developer (Jan 2022 – Current)", "Pine Dock Ltd"],
    ["Staff Nurse | Fen Hospital | March 2021 to date", "Fen Hospital"],
    ["Software Engineer, London, Jul 2023 - Aug 2025", ""], ["Software Engineer, Payments", ""], ["Developer | Full-time | 2022 - 2024", ""], ["Developer | Jan - Jun", ""], ["Developer | Current", ""], ["Developer | London | Remote", ""],
    ["Senior Developer at Pine Dock, 2022 - 2024", "Pine Dock"], ["Teacher at Fen School | 2022", "Fen School"], ["School Teacher | Fen Academy | 2022", "Fen Academy"], ["Developer | Payments | 2022", ""], ["Nurse | Stroke Ward | 2022", ""],
    ["Accountant | Smith, Keane & Co | 2022", "Smith, Keane & Co"], ["Engineer | Current Health | 2022 - Current", "Current Health"], ["Holiday Rep | Thomas Cook | 2016 – 2019", ""], ["Staff Nurse | Band 5 | 2022", ""], ["Teacher | Year 4 | 2022", ""],
    ["Sales Assistant | 16 hours a week | 2022", ""], ["Assistant Manager | Northampton | 2022", ""], ["Manager | Maternity cover | 2022", ""], ["Sales Assistant\tTide Board Ltd\tLondon", "Tide Board Ltd"],
    ["Developer | Pine Dock | Tide Board | 2022", ""], ["Pine Dock 2022 - 2024", ""],
  ];
  for (const [header, employer] of cases) assert.equal(workplace(header).employer, employer, header);
  assert.equal(workplace("Lead Engineer, Tide Board (MSc Industrial Placement) Jun 2026 – Present").opens, "On my MSc industrial placement (Tide Board), ");
  assert.equal(workplace("Developer | React | 2022", "React, SQL").employer, "");
});

test("only the applicant's own finished sentences are told", () => {
  for (const said of ["Built booking APIs in Python", "Led a team of 4 through two releases", "Served 200 customers a day", "Lead a team of 4 nurses", "Serve customers and handle tills in a busy store", "Successfully migrated 12 services", "Set up a build pipeline", "Designed, built and tested 4 services", "Worked with 3 teams on releases", "Support customers by phone"]) assert.equal(canTell(said), true, said);
  for (const said of ["Promoted to senior after a year", "Awarded employee of the month", "Registered nurse on a busy ward", "Led by a senior nurse on nights", "Set of scripts for reports", "Lead times cut by half", "Help desk support for staff", "Test automation in Python", "Supervised and mentored by a senior manager", "Trained up by the store manager", "Placed in charge of 12 staff", "Hired to run the desk", "Test scripts written in Excel", "LED lighting installation for shops",
    "Embedded Software Engineer, Pine Dock Ltd", "Lead Operations Manager, Tide Board", "Trained Nurse, Fen Hospital", "Used daily by 40 staff", "Met Office, Exeter, Devon", "Set menus for 80 guests",
    "Python scripts for reports", "Responsible for booking APIs", "BUILT BOOKING APIS IN PYTHON", "Built booking APIs in Python and", "Built booking APIs (Python"]) assert.equal(canTell(said), false, said);
});

test("a wrapped bullet is told whole, or not at all", () => {
  const cv = "EXPERIENCE\nDeveloper | Pine Dock | 2022 - 2024\n• Built booking APIs in Python for four ferry lines and\n  two island councils\n• Wrote the release notes";
  assert.deepEqual(readForLetter(cv).work.map((w) => w.text), ["Built booking APIs in Python for four ferry lines and two island councils", "Wrote the release notes"]);
});

test("volunteering, unpaid work and projects among the jobs are not told as a job", () => {
  for (const header of ["Full Stack Developer | RideX (personal project) | 2024 – 2025", "Lead Developer – Ride Board Ltd (university group project), Leeds", "Volunteer, St John Ambulance"])
    assert.deepEqual(readForLetter(`EXPERIENCE\n${header}\n- Taught maths to 12 pupils`).work, [], header);
  assert.equal(readForLetter("EXPERIENCE\nProject Manager | Pine Dock | 2022 - 2024\n- Managed 4 suppliers").work.length, 1);
  assert.deepEqual(readForLetter("EXPERIENCE\nTutor (Volunteer) | Fen School | 2022 - 2024\n- Taught maths to 12 pupils").work, []);
});

test("a very long CV is read quickly", () => {
  const cv = "EXPERIENCE\nDeveloper | Pine Dock | 2022 - 2024\n" + "- Built booking APIs in Python for four ferry lines, with tests\n".repeat(5000);
  const ms = bestOfThree(() => {
    readForLetter(cv);
  });
  assert.ok(ms < 1500);
});

test("a claim added to the letter's own opening is still checked, and a job with no letter waits", async () => {
  const base = { masterCv: `Ada Quill\n${JOB.replace(/^/, "EXPERIENCE\n")}`, jdText: "Build APIs", company: "Fen Ferry", role: "Developer", projects: [], retiredClaims: [], claims: null, candidateName: "Ada Quill" };
  const sections = (coverLetter: string) => ({ summary: "", skills: "", experience: JOB, projects: [], coverLetter });
  const flags = (letter: string) => reviewJobCv({ ...base, sections: sections(letter) } as never).flaggedLines;
  assert.deepEqual(flags("Dear Fen Ferry team,\n\nI am applying for the Developer role at Fen Ferry.\n\nAt Pine Dock, I built booking APIs in Python.\n\nKind regards,\nAda Quill"), []);
  assert.ok(flags("Dear Fen Ferry team,\n\nI am applying for the Developer role at Fen Ferry, where I led 40 engineers on Kubernetes.\n\nKind regards,\nAda Quill").length > 0);
  const held = await preparePerJobCv({ ...base, masterCv: "Ada Quill\nEXPERIENCE\nDeveloper | Pine Dock | 2022 - 2024\n- Python scripts for reports",
    budget: { dailyUsed: 0, dailyLimit: 5, aiCredit: false, hasOwnKey: false, unlimited: false } } as never);
  assert.equal(held.outcome, "needs_check");
  assert.match(held.flaggedLines[0], /no line in your main CV/);
});

// Found 28 Dec by reading 120 made-up PDF CVs: the live site kept 158 of 1,069 bullets whole and found 131 of 360 jobs.
const PAGE = `Ada Quill
London | ada@example.test | 07700 900123
Profile
Software developer with 3 years of experience in Python and SQL, who likes small teams and clear work and
wants to keep building useful products for people.
Employment History
Software Engineer, Pine Dock, Leeds Jul 2021 – Oct 2024
Built 12 booking APIs in Python and FastAPI for four ferry lines and two island councils, replacing a
paper process used by 40 staff every working day of the week
Indexed the PostgreSQL database behind the timetable, cutting the time for a page to load from eight
seconds to one second for passengers on slow phones
Wrote the release notes
Customer Assistant
Marks & Spencer, Luton
Jan 2020 – Jun 2021
Handled 50 complaints a week and worked with the support team to find the cause of each one before go-
live, with the same care for each customer
Voluntary Work
Taught first aid to 40 adults
Education
BSc Computer Science, University of Leeds, 2016 – 2019`;
const WANT = [["Built 12 booking APIs in Python and FastAPI for four ferry lines and two island councils, replacing a paper process used by 40 staff every working day of the week",
  "Indexed the PostgreSQL database behind the timetable, cutting the time for a page to load from eight seconds to one second for passengers on slow phones", "Wrote the release notes"],
["Handled 50 complaints a week and worked with the support team to find the cause of each one before go-live, with the same care for each customer"]];

test("a PDF's wrapped lines, everyday headings and three-line job headers are read as the person wrote them", () => {
  const verb = /^(?=(?:Built|Indexed|Wrote|Handled|Taught) )/gm;
  for (const page of [PAGE, PAGE.replace(verb, "• "), PAGE.replace("Employment History", "WORK HISTORY").replace(verb, "- "), PAGE.replace("Employment History", "Experience")]) {
    const roles = parseMasterExperience(page);
    assert.deepEqual(roles.map((r) => r.header), ["Software Engineer, Pine Dock, Leeds Jul 2021 – Oct 2024", "Customer Assistant | Marks & Spencer, Luton | Jan 2020 – Jun 2021"]);
    assert.deepEqual(roles.map((r) => r.bullets.map((b) => b.text)), WANT);
    assert.match(smartMatch(page, "- Build APIs", []).sections.experience, /paper process used by 40 staff/);
  }
});

const LONG = "Managed 14 staff on two shifts and answered customer queries by phone, email and at the desk";
test("a new heading, job or project under a full line stays apart, and a sub-heading does not end the jobs", () => {
  const cv = (next: string, heading = "EXPERIENCE") => `Ada Quill\n${heading}\nStore Manager | Tide Board Ltd | Mar 2019 – Dec 2021\n• Prepared rotas\n• ${LONG}\n${next}\n• Trained 40 new starters\nEDUCATION\nBSc Economics`;
  const roles = (text: string) => parseMasterExperience(text).map((r) => [r.header, ...r.bullets.map((b) => b.text)]);
  const first = ["Store Manager | Tide Board Ltd | Mar 2019 – Dec 2021", "Prepared rotas", LONG];
  assert.deepEqual(roles(cv("PROFESSIONAL DEVELOPMENT")), [first]);
  assert.deepEqual(roles(cv("Team Leader, Fen Stores, Luton")), [first, ["Team Leader, Fen Stores, Luton", "Trained 40 new starters"]]);
  assert.deepEqual(roles(cv("Embedded Software Engineer, Pine Dock Ltd\nJan 2017 – Feb 2019")), [first, ["Embedded Software Engineer, Pine Dock Ltd | Jan 2017 – Feb 2019", "Trained 40 new starters"]]);
  assert.deepEqual(roles(cv("Key Projects:\n• Cut waste by 20%\nShift Leader | Fen Stores | 2015 – 2017")), [[...first, "Cut waste by 20%"], ["Shift Leader | Fen Stores | 2015 – 2017", "Trained 40 new starters"]]);
  assert.deepEqual(roles("SKILLS\nRetail experience\nExcel\nEDUCATION\nBSc Economics\n" + cv("Wrote reports").slice(10).replace("\nEDUCATION\nBSc Economics", "")).map((r) => r[0]), [first[0]]);
});

// Words at the positions a PDF gives them.
const at = (x: number, y: number, str: string) => ({ str, x, y, width: str.length * 5, height: 10, fontSize: 10, hasEOL: true });
test("a PDF is read by position: bullets whole, headings apart, two columns one after the other", () => {
  const page = [at(50, 800, "EXPERIENCE"), at(50, 785, "Store Manager | Tide Board Ltd | Mar 2019 – Dec 2021"), at(56, 770, "\uf0b7 " + LONG), at(66, 757, "Executive team meetings"), at(56, 744, "\uf0b7 " + LONG), at(50, 730, "Team Leader, Fen Stores"), at(56, 715, "\uf0b7 Trained 40 new starters")];
  assert.deepEqual(pagesToText([page]).split("\n"), ["EXPERIENCE", "Store Manager | Tide Board Ltd | Mar 2019 – Dec 2021", `• ${LONG} Executive team meetings`, `• ${LONG}`, "Team Leader, Fen Stores", "• Trained 40 new starters"]);
  const left = ["SKILLS", "Python", "SQL", "React", "Excel", "EDUCATION", "BSc Economics", "Leeds", "LANGUAGES", "Welsh"], right = ["EXPERIENCE", "Engineer | Pine Dock | 2020 – 2024", "• Built 12 booking APIs in Python", "• Wrote SQL reports for 4 teams", "• Ran the weekly release", "Tester | Fen Ltd | 2018 – 2020", "• Tested 9 booking screens", "• Logged 40 faults", "• Wrote the test plan"];
  const two = [at(50, 820, "Ada Quill, software engineer in Leeds, open to work across the north"), ...left.map((t, i) => at(50, 790 - i * 15, t)), ...right.map((t, i) => at(220, 790 - i * 15, t))];
  assert.deepEqual(pagesToText([two]).split("\n").slice(1), [...left, ...right]);
  // A narrow column of skills at the far right, beside long bullets: until 28 Dec 2026 its words landed inside the jobs.
  const jobs = [right[0], right[1], "• Built 12 booking APIs in Python that take 40,000 ferry bookings a day from six ports", ...right.slice(3, 6), "• Tested 9 booking screens on three phones and wrote the plan that the next team still uses"], side = ["SKILLS", "Python", "SQL", "Customer care", "LANGUAGES", "Welsh"];
  assert.deepEqual(pagesToText([[...jobs.map((t, i) => at(50, 790 - i * 15, t)), ...side.map((t, i) => at(520, 790 - i * 15, t))]]).split("\n"), [...jobs, ...side]);
  // Dates in a strip of their own stay beside their jobs, and a town at the far edge is not part of the employer's name.
  const table = [at(50, 800, "EXPERIENCE"), ...["Engineer, Pine Dock", "• Built 12 booking APIs", "• Wrote reports", "Tester, Fen Ltd", "• Tested 9 screens", "• Logged faults", "Support Worker, Oak Trust", "• Helped 9 families", "• Kept records"].map((t, i) => at(200, 780 - i * 15, t)),
    ...["2020 – 2024", "2018 – 2020", "2016 – 2018"].map((t, i) => at(50, 780 - i * 45, t))];
  assert.deepEqual(parseMasterExperience(pagesToText([table])).map((r) => [r.header, r.bullets.length]), [["2020 – 2024 | Engineer, Pine Dock", 2], ["2018 – 2020 | Tester, Fen Ltd", 2], ["2016 – 2018 | Support Worker, Oak Trust", 2]]);
  // The usual LaTeX and Word table CV: dates on the left, one of them over two lines, a job and a degree. (Second review, 28 Dec.)
  const cells = [at(130, 800, "Experience"), at(50, 780, "Jun 2024 – Aug"), at(50, 767, "2024"), at(130, 780, "Test Engineer, Rowan Motors, Derby"), at(130, 767, "• Measured parts for the gearbox team"), at(130, 754, "• Wrote the weekly test report"),
    at(130, 734, "Education"), at(50, 714, "2025 – 2026"), at(130, 714, "MSc Computer Science, University of East London"), at(130, 701, "Modules: cloud computing"), at(50, 681, "2021 – 2024"), at(130, 681, "BSc Mathematics, University of Leeds")];
  assert.deepEqual(pagesToText([cells]).split("\n"), ["Experience", "Jun 2024 – Aug 2024 Test Engineer, Rowan Motors, Derby", "• Measured parts for the gearbox team", "• Wrote the weekly test report",
    "Education", "2025 – 2026 MSc Computer Science, University of East London", "Modules: cloud computing", "2021 – 2024 BSc Mathematics, University of Leeds"]);
  // Years in a side column are not the dates of the line that happens to stand beside them. (Third review.)
  const years = ["EDUCATION", "BSc Economics", "2019", "CERTIFICATES", "AWS Cloud", "2023", "SKILLS", "Python", "SQL", "Excel"], beside = ["EXPERIENCE", "Tester | Fen Ltd | 2018 – 2020", "• Helped the project manager plan", "• Logged 40 faults", "• Wrote the test plan", "• Met each shop manager weekly", "• Trained 6 staff"];
  assert.deepEqual(pagesToText([[...years.map((t, i) => at(50, 790 - i * 15, t)), ...beside.map((t, i) => at(220, 790 - i * 15, t))]]).split("\n"), [...years, ...beside]);
  // One line that runs over into the other column takes nothing with it.
  const over = [...left.map((t, i) => at(50, 790 - i * 15, i === 3 ? "React and everything that comes with it" : t)), ...right.map((t, i) => at(220, 790 - i * 15, t))];
  const said = pagesToText([over]);
  for (const t of [...left.filter((t) => t !== "React"), ...right, "React and everything that comes with it"]) assert.ok(said.includes(t), "gone: " + t);
  const latex = [at(50, 800, "EXPERIENCE"), at(50, 785, "Store Manager"), at(450, 785, "Jan 2022 – Jul 2023"), at(50, 770, "Next"), at(520, 770, "Swansea"), at(56, 755, "• Measured the perfor-"), at(66, 742, "mance of 14 staff")];
  assert.deepEqual(parseMasterExperience(pagesToText([latex], true)).map((r) => r.header), ["Store Manager | Jan 2022 – Jul 2023 | Next | Swansea"]);
  assert.equal(workplace("Store Manager | Jan 2022 – Jul 2023 | Next | Swansea").employer, "Next");
});

test("a bullet that runs on to the next page is one bullet, whatever stands at the foot of the page", () => {
  const start = "• Prepared the weekly sales figures of the whole region that the finance team used in their", rest = "monthly report to the board";
  const cv = (one: string, two: string) => pagesToText([[at(50, 800, "EXPERIENCE"), at(50, 785, "Store Manager | Tide Board Ltd | Mar 2019 – Dec 2021"), at(56, 770, start), at(230, 30, one)], [at(66, 800, rest), at(56, 787, "• Trained 40 new starters"), at(230, 30, two)]]);
  for (const [one, two, last] of [["Page 1 of 2", "Page 2 of 2", []], ["1", "2", []], ["Ada Quill | Page 1", "Ada Quill | Page 2", ["Ada Quill | Page 1"]]] as const)
    assert.deepEqual(cv(one, two).split("\n").filter(Boolean).slice(2), [`${start} ${rest}`, "• Trained 40 new starters", ...last]);
  // The dates of a job can be the last line of both pages. They stay.
  assert.deepEqual(cv("Jan 2019 – Dec 2021", "Jan 2015 – Dec 2018").match(/Jan \d+/g), ["Jan 2019", "Jan 2015"]);
});

test("a hyphen at a line's end goes only where a typesetter split the word", () => {
  assert.equal(rejoin("measured perfor-", "mance", true), "measured performance");
  assert.equal(rejoin("measured perfor-", "mance"), "measured perfor-mance");
  for (const [a, b] of [["cross-", "functional teams"], ["front-", "end"], ["in-", "house"], ["AI-", "enabled"]]) assert.equal(rejoin(a, b, true), a + b);
  assert.equal(rejoin("ready for", "launch", true), "ready for launch");
});

test("without bullet marks, one job's work is never told as the next one's", () => {
  const cv = "EXPERIENCE\nSales Assistant | Next | Jan 2022 – Present\nResponsible for the tills and the stock room.\nWinner of a regional service award.\nOffice Manager | Hartley & Sons | Mar 2019 – Dec 2021\nManaged 14 staff and two budgets of £40,000.";
  assert.deepEqual(readForLetter(cv).work.filter((w) => canTell(w.text.replace(/\.$/, ""))).map((w) => w.opens + w.text), ["At Hartley & Sons, Managed 14 staff and two budgets of £40,000."]);
  assert.deepEqual(readForLetter("PROJECTS\nRide Board\nWinner of the 2024 student prize\nFare Book\nBuilt a booking API in Python").work.map((w) => w.opens), []);
  const tail = "EXPERIENCE\nStore Manager | Tide Board | 2020 – 2024\n• Prepared weekly sales figures for the finance team and for the Regional\nManager\n• Trained 20 new starters";
  assert.deepEqual(parseMasterExperience(tail).map((r) => r.bullets.length), [2]);
});

test("without bullet marks, the employer on the line under every job title is not a bullet", () => {
  const cv = (first: string, second: string) => `EXPERIENCE\nAccounts Assistant 01/2024 – 12/2025\n${first}\nLed a team of 4\nStore Manager 03/2021 – 12/2023\n${second}\nTrained 6 staff`;
  assert.deepEqual(parseMasterExperience(cv("Oakfield Academy, Leeds", "Next")).map((r) => [r.header, ...r.bullets.map((b) => b.text)]),
    [["Accounts Assistant 01/2024 – 12/2025 | Oakfield Academy, Leeds", "Led a team of 4"], ["Store Manager 03/2021 – 12/2023 | Next", "Trained 6 staff"]]);
  assert.equal(workplace("Accounts Assistant 01/2024 – 12/2025 | Oakfield Academy, Leeds").employer, "Oakfield Academy");
  // A heading for the duties, an award under one title only, or work in few words, stays what it is.
  assert.deepEqual(parseMasterExperience(cv("Personal Care and Medication", "Food Preparation and Cleaning")).map((r) => r.bullets.length), [2, 2]);
  assert.deepEqual(parseMasterExperience(cv("Oakfield Academy, Leeds", "Winner of the rail award")).map((r) => r.bullets.length), [2, 2]);
  assert.deepEqual(parseMasterExperience("EXPERIENCE\nAccounts Assistant 01/2024 – 12/2025\nWinner, Northern Rail Award\nLed a team of 4").map((r) => r.bullets.length), [2]);
});

test("text that no page wrapped comes back unchanged", () => {
  for (const text of ["", "One line", "EXPERIENCE\nDeveloper | Pine Dock | 2022 - 2024\n- Built booking APIs in Python for four ferry lines\n- Wrote SQL reports\nMap Light\n- Drew maps",
    `- ${"Built booking APIs in Python for ferry lines ".repeat(5)}\nRide Board: Booking Platform (personal portfolio project)`,
    "• Built a dashboard with 8 pages for the final report of the year.\nRetail Forecast\n• Forecast weekly sales for 14 stores with Prophet and SQL"]) assert.equal(joinWrapped(text), text);
});

test("a tailored CV that lost the user's jobs is never ready to send", async () => {
  const cv = "Ada Quill\nWhere I have worked\nSales Assistant | Corner Shop | 2022 - 2024\n- Served 200 customers a day\nPROJECTS\nRide Board (coursework)\n- Built a booking app in React";
  const made = await preparePerJobCv({ masterCv: cv, jdText: "Build apps", company: "Fen Ferry", role: "Developer", projects: [], retiredClaims: [], claims: null, candidateName: "Ada Quill",
    budget: { dailyUsed: 0, dailyLimit: 5, aiCredit: false, hasOwnKey: false, unlimited: false } } as never);
  assert.match(made.flaggedLines.join(" "), /could not find your jobs/);
});
