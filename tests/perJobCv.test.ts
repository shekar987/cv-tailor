// AA-4: a tailored CV and cover letter for one auto-apply job.
// Fictional people and companies only. No network, no Supabase.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chooseTailorPath,
  holdKind,
  jobCvFilenames,
  NEEDS_YOUR_CHECK,
  preparePerJobCv,
  reviewJobCv,
  WAITING_FOR_FREE_CVS,
  type TailorBudget,
} from "../src/lib/agent/perJobCv.ts";

const MASTER = `Jane Doe
jane.doe@example.com

SUMMARY
Software engineer building Python services and REST APIs.

SKILLS
Languages: Python, SQL

EXPERIENCE
Software Engineer | Northwind Labs | 2022 - 2024
- Built Python services for the billing API.
- Wrote SQL reports for the finance team.

EDUCATION
BSc Computer Science, Example University, 2021
`;

const JD = `Software Engineer
Northwind Labs

Requirements:
- Python
- SQL
- REST APIs
`;

const NO_CREDIT: TailorBudget = {
  dailyUsed: 0,
  dailyLimit: 3,
  aiCredit: false,
  hasOwnKey: false,
  unlimited: false,
};

test("file names are first, last and company, with unsafe characters removed", () => {
  const names = jobCvFilenames("Jane Doe", "Northwind Labs");
  assert.equal(names.cv, "Jane_Doe_Northwind_Labs_CV.pdf");
  assert.equal(names.letter, "Jane_Doe_Northwind_Labs_CoverLetter.pdf");
  const odd = jobCvFilenames("Jane Doe", "Acme/Corp?");
  assert.equal(odd.cv, "Jane_Doe_Acme_Corp_CV.pdf");
  assert.equal(odd.cv.includes("/") || odd.cv.includes("?"), false);
});

test("the daily cap waits, and no AI credit uses Smart Match", () => {
  assert.equal(chooseTailorPath(NO_CREDIT), "smart");
  assert.equal(
    chooseTailorPath({ ...NO_CREDIT, dailyUsed: 3 }),
    "wait",
  );
  assert.equal(
    chooseTailorPath({ ...NO_CREDIT, dailyUsed: 3, unlimited: true }),
    "pipeline",
  );
  assert.equal(
    chooseTailorPath({ ...NO_CREDIT, aiCredit: true }),
    "pipeline",
  );
  assert.equal(
    chooseTailorPath({ ...NO_CREDIT, hasOwnKey: true }),
    "pipeline",
  );
});

test("a strong job with no AI credit gets its own CV and letter, and the gate passes", async () => {
  const result = await preparePerJobCv({
    masterCv: MASTER,
    jdText: JD,
    company: "Northwind Labs",
    role: "Software Engineer",
    candidateName: "Jane Doe",
    budget: NO_CREDIT,
  });
  assert.equal(result.outcome, "ready");
  assert.equal(result.source, "smart");
  assert.deepEqual(result.flaggedLines, []);
  assert.ok(result.files);
  assert.equal(result.files.cvName, "Jane_Doe_Northwind_Labs_CV.pdf");
  assert.equal(result.files.letterName, "Jane_Doe_Northwind_Labs_CoverLetter.pdf");
  assert.equal(Buffer.from(result.files.cvPdf.subarray(0, 4)).toString("utf8"), "%PDF");
  assert.equal(Buffer.from(result.files.letterPdf.subarray(0, 4)).toString("utf8"), "%PDF");
  assert.match(result.sections?.experience ?? "", /Python services for the billing API/);
  assert.match(result.sections?.coverLetter ?? "", /Northwind Labs/);
  assert.doesNotMatch(result.sections?.summary ?? "", /Kubernetes/);
});

test("a CV that claims a skill the master CV does not have waits as Needs your check", async () => {
  const invented = "Used Kubernetes to deploy services.";
  const result = await preparePerJobCv({
    masterCv: MASTER,
    jdText: `${JD}\n- Kubernetes\n`,
    company: "Northwind Labs",
    role: "Software Engineer",
    candidateName: "Jane Doe",
    budget: { ...NO_CREDIT, aiCredit: true },
    runPipeline: () => ({
      summary: invented,
      skills: "Languages: Python, Kubernetes",
      experience: MASTER.slice(MASTER.indexOf("EXPERIENCE")),
      projects: {},
      coverLetter: "Dear Northwind Labs team,\n\nI am applying for the Software Engineer role at Northwind Labs.\n\nKind regards,\nJane Doe",
    }),
  });
  assert.equal(result.outcome, "needs_check");
  assert.equal(result.message, NEEDS_YOUR_CHECK);
  assert.equal(result.source, "pipeline");
  assert.ok(
    result.flaggedLines.some((line) => line.includes(invented)),
    `expected the Kubernetes line, got ${JSON.stringify(result.flaggedLines)}`,
  );
  assert.ok(result.files);
  assert.equal(result.files.cvName, "Jane_Doe_Northwind_Labs_CV.pdf");
});

test("the daily tailor limit holds the job for tomorrow's free CVs", async () => {
  const result = await preparePerJobCv({
    masterCv: MASTER,
    jdText: JD,
    company: "Northwind Labs",
    role: "Software Engineer",
    candidateName: "Jane Doe",
    budget: { ...NO_CREDIT, dailyUsed: 3 },
  });
  assert.equal(result.outcome, "wait");
  assert.equal(result.message, WAITING_FOR_FREE_CVS);
  assert.equal(result.files, null);
});

test("the newest hold tells a tap what it is confirming", () => {
  assert.equal(holdKind([{ step: "honesty_hold" }, { step: "fit_gate", data: { verdict: "stretch" } }]), "needs_check");
  assert.equal(holdKind([{ step: "cv_wait" }]), "waiting");
  assert.equal(holdKind([{ step: "fit_gate", data: { verdict: "stretch" } }]), "stretch");
  assert.equal(holdKind([{ step: "cv_accepted" }, { step: "honesty_hold" }]), "none");
});

test("board and feed jobs use Smart Match with honesty review even after the daily allowance", async () => {
  const budget = {...NO_CREDIT, dailyUsed:3, aiCredit:true, feed:true};
  assert.equal(chooseTailorPath(budget),"smart");
  const result = await preparePerJobCv({budget, masterCv:MASTER, jdText:JD, company:"Lake", role:"Software Engineer",
    candidateName:"Jo Example", runPipeline:async()=>{throw Error("AI must stay off");}});
  assert.equal(result.source,"smart");
  assert.equal(result.outcome,"ready");
  assert.ok(result.files?.cvPdf);
});

test("true work lines pass when the finished work section has no heading", () => {
  const work = MASTER.slice(MASTER.indexOf("EXPERIENCE")).split(/\n(?=PROJECTS|EDUCATION|SKILLS)/)[0];
  const claims = { version: 1 as const, confirmedAt: null, seededFrom: null,
    skills: [{ name: "Python", level: "project" as const, confirmed: false }] };
  const review = (experience: string) => reviewJobCv({
    sections: { summary: "", skills: "Languages: Python", experience, projects: {}, coverLetter: "" },
    masterCv: MASTER, jdText: JD, role: "Software Engineer", claims: claims as never,
  }).flaggedLines.filter((line) => line.includes("is not in your main CV as work"));
  const bare = work.replace(/^EXPERIENCE\s*\n/, "");
  assert.match(bare, /Python/);
  assert.deepEqual(review(work), []);
  assert.deepEqual(review(bare), []);
  // A line the main CV does not say is still held.
  assert.equal(review(`${bare}\n• Led a Python rewrite for a national bank with nine million customers`).length, 1);
});

test("a line we reworded goes out in the user's own words, and only an invented one waits", () => {
  const master = MASTER.replace("- Built Python services for the billing API.", "- Built Python services for the billing API and cut the frequently used queries by 30%.\n- Mentored two trainees through their first release.") + `
PROJECTS
RideX
- Built a booking app with React and Kubernetes for a class project.
`;
  const claims = { version: 1 as const, confirmedAt: null, seededFrom: null,
    skills: ["Python", "SQL", "Kubernetes"].map((name) => ({ name, level: "project" as const, confirmed: false })) };
  const review = (...bullets: string[]) => reviewJobCv({
    sections: { summary: "", skills: "Languages: Python, SQL", experience: ["Software Engineer | Northwind Labs | 2022 - 2024", ...bullets.map((b) => "• " + b)].join("\n"), projects: {}, coverLetter: "" },
    masterCv: master, jdText: JD, role: "Software Engineer", claims: claims as never });
  const reworded = "Built Python services for the billing API, cutting frequently accessed queries by 30%.";
  assert.deepEqual(review(reworded).flaggedLines, [], "the user's own line says the same skill");
  const named = review("Built Kubernetes services for the billing API and cut the used queries by 30%.");
  assert.deepEqual(named.flaggedLines, []);
  assert.match(named.sections.experience, /Built Python services for the billing API and cut the frequently used queries by 30%/, "a skill from a project never moves into a job");
  assert.doesNotMatch(named.sections.experience, /Kubernetes/);
  const number = review("Built Python services for the billing API and cut the frequently used queries by 45%.");
  assert.match(number.sections.experience, /by 30%/);
  assert.deepEqual(number.flaggedLines, []);
  const twice = review("Built Python services for the billing API and cut the frequently used queries by 30%.", "Built Python services for the billing API and cut the used queries by 45%.");
  assert.equal(twice.sections.experience.match(/billing API/g)?.length, 1, "never printed twice");
  const invented = review("Led a Python rewrite of the national payments platform for nine million customers.");
  assert.equal(invented.flaggedLines.length, 1);
  assert.match(invented.flaggedLines[0], /^Python is not in your main CV as work: "Led a Python rewrite/);
});

test("a skill level the user never confirmed holds nothing by its place in the list", () => {
  const review = (confirmed: boolean) => reviewJobCv({
    sections: { summary: "", skills: "Technical Tools: Docker, SQL, Python", experience: "", projects: {}, coverLetter: "" },
    masterCv: MASTER.replace("Languages: Python, SQL", "Technical Tools: Docker, SQL, Python"), jdText: JD, role: "Software Engineer",
    claims: { version: 1, confirmedAt: confirmed ? "2026-12-27" : null, seededFrom: null, skills: [{ name: "Docker", level: "project", confirmed }] } as never }).flaggedLines;
  assert.deepEqual(review(false), []);
});

test("two jobs with the same words are each put right from their own job", () => {
  const master = MASTER.replace("- Wrote SQL reports for the finance team.", "- Built booking services in Python for 35 clinics across the north.") .replace("EDUCATION", `Junior Engineer | Oak Health | 2020 - 2022
- Built booking services in Python for 20 clinics across the south.

EDUCATION`);
  const printed = "Built OpenAPI booking services in Python for clinics across the country with Kubernetes.";
  const claims = { version: 1, confirmedAt: null, seededFrom: null, skills: [{ name: "Kubernetes", level: "project", confirmed: false }] };
  const { sections } = reviewJobCv({
    sections: { summary: "", skills: "", projects: {}, coverLetter: "",
      experience: `Software Engineer | Northwind Labs | 2022 - 2024\n• ${printed}\n\nJunior Engineer | Oak Health | 2020 - 2022\n• ${printed}` },
    masterCv: master, jdText: JD, role: "Software Engineer", claims: claims as never });
  const [north, oak] = sections.experience.split("Junior Engineer");
  assert.match(north, /35 clinics/);
  assert.match(oak, /20 clinics/);
  assert.doesNotMatch(sections.experience, /Kubernetes/);
});

test("a project skill is never sold as experience, whoever set its level", () => {
  const review = (summary: string, master = MASTER) => reviewJobCv({
    sections: { summary, skills: "Languages: Python, SQL", experience: "", projects: {}, coverLetter: "" },
    masterCv: master + "\nPROJECTS\nRideX\n- Deployed a class project on Kubernetes.\n", jdText: JD, role: "Software Engineer",
    claims: { version: 1, confirmedAt: null, seededFrom: null, skills: ["Kubernetes", "Python"].map((name) => ({ name, level: "project", confirmed: false })) } as never }).flaggedLines;
  assert.ok(review("Backend engineer with 2 years' experience in Python and Kubernetes.").some((line) => /Kubernetes/.test(line)));
  assert.deepEqual(review("Backend engineer with production experience in Python."), [], "Python is used at work in the main CV");
  assert.ok(review("Two years building production platforms on Kubernetes.").some((line) => /Kubernetes/.test(line)));
  assert.ok(review("Engineer with 2 years' experience in Kubernetes and Python.", MASTER.replace("billing API.", "billing API on Docker.")).some((line) => /Kubernetes/.test(line)));
});

test("a figure must come from the same job, and a wrapped line is put back whole", async () => {
  const master = MASTER.replace("- Wrote SQL reports for the finance team.", "- Built booking services in Python for clinics across the north, with an audit trail for the online\n  appointments team and 35 partners.").replace("EDUCATION", `Junior Engineer | Oak Health | 2020 - 2022
- Kept reports running for 20 clinics across the south.

EDUCATION`);
  const review = (line: string) => reviewJobCv({ sections: { summary: "", skills: "", projects: {}, coverLetter: "", experience: "Software Engineer | Northwind Labs | 2022 - 2024\n• " + line },
    masterCv: master, jdText: JD, role: "Software Engineer", claims: null });
  const wrapped = review("Built booking services in Python for 20 clinics across the north, with an audit trail.");
  assert.match(wrapped.sections.experience, /audit trail for the online appointments team and 35 partners\./, "20 is another job's figure; the whole line comes back");
  assert.deepEqual(wrapped.flaggedLines, []);
  assert.ok(review("Trained 50 colleagues to review invoices.").flaggedLines.some((line) => /50 colleagues/.test(line)), "a small invented count waits for the user");
  const { wholeLine } = await import("../src/lib/agent/ownLine.ts");
  assert.equal(wholeLine("Built one", "- Built one\nTwo things"), null, "not plain where it ends");
  assert.equal(wholeLine("Built one", "- Built one\n- Built two"), "Built one");
});

test("years, counts and being in charge must stand in the main CV", async () => {
  const { figuresIn, monthsWorked, wrongYears, strayClaim } = await import("../src/lib/agent/bigClaims.ts");
  assert.deepEqual([...figuresIn("1,000 users, 30%, 2.50 and fifty services for two workers")], ["1000", "30", "2.5", "50"]);
  const now = new Date("2026-12-27");
  assert.equal(monthsWorked(["Engineer | Oak | Jul 2022 – Oct 2024"], now), 28);
  assert.equal(monthsWorked(["Engineer | Oak | Jul 2022 – Oct 2024", "Tutor | Elm | Jan 2024 - Oct 2024"], now), 28, "two jobs at once count once");
  assert.equal(monthsWorked(["Engineer | Oak | 2022 - 2024"], now), 24);
  assert.equal(monthsWorked(["Engineer | Oak | Jan 2026 – Present", "No dates"], now), 12);
  const headers = ["Engineer | Oak | Jul 2022 – Oct 2024"];
  for (const line of ["2 years' experience in Python", "Two years of production Python", "Over 1 year with SQL", "No number here"]) assert.equal(wrongYears(line, "", headers, now), null, line);
  assert.equal(wrongYears("3 years' experience in Python", "", headers, now), 3);
  assert.equal(wrongYears("I bring five years' experience", "", headers, now), 5);
  assert.equal(wrongYears("3+ years of Python", "Developer with 3 years of freelance work", headers, now), null, "the main CV says so");
  assert.ok(strayClaim("Led the billing team", "Helped the billing team") && !strayClaim("Leading the billing team", "Led the billing team"));
  assert.ok(strayClaim("Mentored junior engineers", "Built APIs"));
  const review = (summary: string, coverLetter = "") => reviewJobCv({ sections: { summary, skills: "", projects: {}, coverLetter, experience: "" }, masterCv: MASTER, jdText: JD, role: "Software Engineer", claims: null }).flaggedLines;
  assert.match(review("Engineer with 12 years' experience in Python.")[0], /does not show 12 years/);
  assert.match(review("", "I have five years of experience in Python.").join(), /does not show 5 years/);
  assert.match(review("", "I led the billing team.").join(), /Not in your main CV: "I led/);
  assert.deepEqual(review("Software engineer building Python services.", ["Your team leads the market, and I would like to help.", "I admire your leading role in clinic software.",
    "I worked with a product manager and two designers.", "I would like to learn from your engineering leadership.", "I finished my degree in 3 years."].join("\n")).filter((line) => /^Not in|does not show/.test(line)), []);
});

test("the queued CV files and tracker use the employer resolved in the pipeline",async()=>{
  const result=await preparePerJobCv({
    masterCv:MASTER,jdText:JD,company:"Northwindlabs",role:"Software Engineer",candidateName:"Jane Doe",
    budget:{...NO_CREDIT,aiCredit:true},
    runPipeline:()=>({companyName:"Northwind Labs",summary:"",skills:"Python",experience:MASTER,projects:{},coverLetter:"Dear Northwind Labs team,"}),
  });
  assert.ok(result.files);
  assert.equal(result.files.cvName,"Jane_Doe_Northwind_Labs_CV.pdf");
  assert.equal(result.companyName,"Northwind Labs");
});
