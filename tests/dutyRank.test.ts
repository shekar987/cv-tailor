import { test } from "node:test";
import assert from "node:assert/strict";
import { dutyScore, mainDuties, rankByDuties } from "../src/lib/dutyRank.ts";
import { smartMatch } from "../src/lib/smartMatch.ts";
import { finishEvidence } from "../src/lib/finishEvidence.ts";
import { buildLetterFromEvidence, LETTER_FRAME } from "../src/lib/letterFromEvidence.ts";
import { supportSentences } from "../src/lib/supportCheck.ts";

const cv = `Sam Vale
EXPERIENCE
Engineer | Pine Dock | 2022 – 2024
• Optimised PostgreSQL queries through indexing, making reports 30% faster
• Built a shared library of React components
• Traced production incidents to root cause, reducing downtime by 15%
Intern | Fen Ltd | 2021 – 2022
• Tuned a MySQL schema
• Diagnosed faults in a booking service
SKILLS
Tools: PostgreSQL, React, security`;
const jd = `Fen Ferry
What you'll do
- Diagnose incidents with customers and find the root cause
- Tune our databases and SQL queries
- Improve our React front end
Requirements
- PostgreSQL
- SQL`;

test("bullets follow the advert's main duties, and jobs keep their order", () => {
  assert.equal(mainDuties(jd).length, 3);
  assert.deepEqual(mainDuties("We need PostgreSQL."), []);
  const text = cv.split("EXPERIENCE\n")[1].split("\nSKILLS")[0];
  for (const out of [rankByDuties(text, jd), smartMatch(cv, jd).sections.experience]) {
    const lines = out.split("\n").filter((l) => l.trim());
    assert.match(lines[0], /^Engineer/);
    assert.match(lines[1], /production incidents/);
    assert.match(lines[2], /PostgreSQL/);
    assert.match(lines[4], /^Intern/);
    assert.match(lines[5], /Diagnosed/);
    assert.deepEqual([...lines].sort(), text.split("\n").sort(), "nothing added, dropped or reworded");
  }
});

test("an LLM role puts the LLM work first, and no duties means no change", () => {
  const text = "Dev | A | 2024 – 2025\n- Tuned SQL queries\n- Built an LLM pipeline with prompts";
  assert.match(rankByDuties(text, "Responsibilities:\n- Build LLM agents\n- Write SQL").split("\n")[1], /LLM/);
  assert.equal(rankByDuties(text, "We use SQL and LLMs."), text);
  const wrapped = "Dev | A | 2024 – 2025\n- Tuned SQL queries\n  for reports\n- Built an LLM pipeline";
  assert.equal(rankByDuties(wrapped, "Responsibilities:\n- Build LLM agents"), wrapped, "a wrapped bullet is never split");
  assert.equal(dutyScore("Drew maps", ["Build LLM agents"]), 0);
});

test("the letter's own frame is not sent to the user as unverified wording", () => {
  const { letter } = buildLetterFromEvidence({ profileName: "Sam Vale", roleTitle: "Support Engineer", companyName: "Fen Ferry", cvText: cv, evidence: [],
    jobDescription: "Our mission is to link small islands all year round." });
  assert.match(letter, /Your advert says your mission is to link small islands all year round\./);
  assert.deepEqual(supportSentences("", letter, { projects: [], paidWork: "", furniture: LETTER_FRAME }), []);
});

test("security stays when the CV's own skills list has it", () => {
  assert.match(finishEvidence({ skills: "Tools: PostgreSQL, security" }, cv, null, "").skills, /security/);
  assert.doesNotMatch(finishEvidence({ skills: "Tools: PostgreSQL, security" }, "SKILLS\nTools: PostgreSQL", null, "").skills, /security/);
});

import { projectOrder } from "../src/lib/dutyRank.ts";
test("project order travels with links, bullets and pinned cards", () => {
  const rows = [
    {name:"Front", links:["ui"], bullets:["React dashboards"]},
    {name:"Help", links:["help"], bullets:["Diagnosed incidents"]},
    {name:"Store", links:["db"], bullets:["SQL queries"], pinned:true},
  ];
  const order = projectOrder(rows, jd);
  assert.deepEqual(order.map(i => rows[i]), [rows[2], rows[1], rows[0]]);
  assert.deepEqual(projectOrder(rows.slice(0,2), ""), [0,1]);
});

test("the final summary keeps whole sentences within both limits", () => {
  const summary = "Built Node.js tools. Fixed 10 faults and closed 12 tickets. Saved 4 hours. Shipped 8 releases.";
  const finish = (summary:string) => finishEvidence({summary, skills:""}, cv, null, jd).summary;
  assert.equal(finish(summary), "Built Node.js tools. Fixed 10 faults and closed 12 tickets. Saved 4 hours.");
  const long = "Built " + "large ".repeat(78) + "tools.";
  assert.equal(finish(long + " Also tested."), long);
  assert.equal(finish("Engineer. " + long), "Engineer.");
});

test("paired results follow the source even when a draft reverses them", () => {
  const source = "- Cut load time by 20%\n- Cut errors by 10%";
  const joined = "Cut load time and errors by 10% and 20% respectively.";
  const result = finishEvidence({skills:"",summary:joined, projects:{"0":[joined]}}, source, null, "");
  assert.equal(result.summary, "Cut load time by 20%. Cut errors by 10%.");
  assert.deepEqual(result.projects["0"],[result.summary]);
  assert.equal(finishEvidence({skills:"",experience:"- "+joined},joined,null,"").experience,
    "- Cut load time by 10% and cut errors by 20%.");
});

import { swapBanned } from "../src/lib/stylePass.ts";
test("style swaps and rewritten metrics keep the original measured noun", () => {
  const source = "Reduced application load time by 20%. Cut response time by 12%.";
  assert.equal(swapBanned(source, "load", "startup"), null);
  const draft = "Reduced application startup time by 20%. Cut response time by 12%.";
  const out = finishEvidence({skills:"",summary:draft,experience:"- "+draft},source,null,"");
  assert.equal(out.summary,source);
  assert.equal(finishEvidence({skills:"",summary:"Cut startup time by 20%."},source,null,"").summary,"Cut application load time by 20%.");
  assert.equal(finishEvidence({skills:"",summary:"A 20% reduction in startup time."},source,null,"").summary,"A 20% reduction in application load time.");
  assert.equal(out.experience,"- "+source);
  assert.equal(finishEvidence({skills:"",summary:"Served 50 customers."},"Served 50 clients.",null,"").summary,"Served 50 clients.");
});

import { documentLocation } from "../src/lib/documentLocation.ts";
test("relocation needs a saved yes and one different UK workplace", () => {
  const base = "London, UK";
  assert.equal(documentLocation(base,"Location: Leeds, UK (hybrid)",true),"London, UK, happy to relocate to Leeds");
  for (const answer of [false,null,undefined]) assert.equal(documentLocation(base,"Location: Leeds",answer),base);
  for (const job of ["London", "Remote", "Cambridge, MA", "Location: Leeds or London", "We have customers in Leeds"]) {
    assert.equal(documentLocation(base,job,true),base);
  }
});

import { advertTools } from "../src/lib/advertTools.ts";
test("ask about named tools once, never a job title or a generic phrase", () => {
  const title = "Junior Forward Deployed Python Developer";
  const advert = title + "\nUse Claude Code and Terraform. Terraform or Docker. Work in pairs.";
  assert.deepEqual(advertTools(advert,title,["junior forward","Terraform","terraform","Docker","Python","Teamwork","Jest"]),["Claude Code","Terraform","Docker"]);
  assert.deepEqual(advertTools("Work with Salesforce and Visual Studio Code", "", ["Salesforce", "Visual Studio Code"]),["Salesforce","Visual Studio Code"]);
  assert.deepEqual(advertTools("Go to the office. React to requests.","",[]),[]);
});
