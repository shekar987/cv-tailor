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
  }).flaggedLines.filter((line) => line.startsWith("written as work experience"));
  const bare = work.replace(/^EXPERIENCE\s*\n/, "");
  assert.match(bare, /Python/);
  assert.deepEqual(review(work), []);
  assert.deepEqual(review(bare), []);
  // A line the main CV does not say is still held.
  assert.equal(review(`${bare}\n• Led a Python rewrite for a national bank with nine million customers`).length, 1);
});
