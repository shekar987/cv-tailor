import { test } from "node:test";
import assert from "node:assert/strict";
import { dutyScore, mainDuties, rankByDuties } from "../src/lib/dutyRank.ts";
import { smartMatch } from "../src/lib/smartMatch.ts";
import { finishEvidence } from "../src/lib/finishEvidence.ts";
import { buildLetterFromEvidence, letterFrame } from "../src/lib/letterFromEvidence.ts";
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

test("only the letter's own frame, word for word, is not sent to the user as unverified wording", () => {
  const bulletText = "Optimised PostgreSQL queries through indexing, making reports 30% faster";
  const { letter } = buildLetterFromEvidence({ profileName: "Sam Vale", roleTitle: "Support Engineer", companyName: "Fen Ferry", cvText: cv, evidence: [{ id: "R1.1", roleTitle: "Engineer", employer: "Pine Dock", bulletText }],
    jobDescription: "Our mission is to link small islands all year round." });
  assert.match(letter, /^Dear Fen Ferry team,\n\nI am applying for the Support Engineer role at Fen Ferry\.\n\nAt Pine Dock, I optimised .+\n\nI would be glad to talk any of this through\. Thank you for considering my application\.\n\nKind regards/);
  const furniture = letterFrame("Support Engineer", "Fen Ferry").map((line) => new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  const sent = (text: string) => supportSentences("", text, { projects: [], paidWork: "", furniture }).map((s) => s.sentence);
  assert.deepEqual(sent(letter), ["At Pine Dock, I optimised PostgreSQL queries through indexing, making reports 30% faster."]);
  const claim = "I am applying for the Support Engineer role at Fen Ferry where I led 40 people.";
  assert.deepEqual(sent(claim), [claim]);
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

test("tool questions: at most two for a job, never the employer's own product", async () => {
  const { advertTools, toolQuestions } = await import("../src/lib/advertTools.ts");
  const jd = "You will use Kubernetes, Azure, dbt and Figma every day.";
  assert.deepEqual(advertTools(jd, "Engineer", [], "Figma"), ["Kubernetes", "Azure", "dbt"]);
  assert.ok(advertTools(jd, "Engineer", [], "Oak Ltd").includes("Figma"));
  const open = ["Kubernetes", "Azure", "dbt"];
  assert.deepEqual(toolQuestions(open, 0), ["Kubernetes", "Azure"]);
  assert.deepEqual(toolQuestions(open.slice(1), 1), ["Azure"]);
  assert.deepEqual(toolQuestions(open.slice(2), 2), []);
});

test("a customer portal is not work with customers", () => {
  const jd = "Responsibilities\n- Work with customers and stakeholders\n- Build APIs and integrations";
  const rows = [{ name: "Tool", bullets: ["Built an API that links two systems."] }, { name: "Rides", bullets: ["Built an app with a customer portal."] }];
  assert.deepEqual(projectOrder(rows, jd), [0, 1]);
});

test("two results in one phrase never become one false result, and a summary is never emptied", () => {
  const cv = "SUMMARY\nImproved API response times by 25% and cut query response times by 30%.\nEXPERIENCE\n- Improved API response times by 25% through service work.\n- Used indexing to improve query response times by 30%.\n- Reduced manual paperwork by 25%.";
  const finish = (part: object) => finishEvidence({ skills: "", ...part } as never, cv, null, "") as unknown as { summary: string; experience: string };
  assert.equal(finish({ experience: "- Improved API and query response times by 25% and 30%, respectively." }).experience,
    "- Improved API response times by 25% through service work. Used indexing to improve query response times by 30%.");
  // Nothing in the CV to split it by: the line stays as written, and no noun is swapped in it.
  const odd = "- Cut costs and errors by 11% and 12%, respectively.";
  assert.equal(finish({ experience: odd }).experience, odd);
  const four = "Built 20+ modules, cut query response times by 30%, improved API response times by 25% and wrote 150 tests. Works well with others.";
  assert.equal(finish({ summary: four }).summary, "Built 20+ modules, cut query response times by 30%, improved API response times by 25% and wrote 150 tests.");
  const team = "Engineer with 2 years' experience. Leads a 3-person team. Improved API response times by 25%. Cut query response times by 30%. Cut load time from 8s to 1s.";
  assert.equal(finish({ summary: team }).summary, team);
});

test("one supported alternative is enough, but both sides of and matter",async()=>{
  const {coveredOption,advertQuote}=await import("../src/lib/advertTools.ts");
  for(const [line,tool,held] of [["AWS, Google Cloud or Azure","Azure","AWS"],["Python or PowerShell","PowerShell","Python"],
    ["Claude Code, Codex, Cursor or similar tools","Cursor","Codex"],["AWS, Google Cloud or Azure","AWS","Google Cloud"]]) {
    assert.ok(coveredOption(line,tool,"Used "+held,[]),line);
    assert.equal(coveredOption(line,tool,"",[]),false);
  }
  assert.equal(coveredOption("AWS and Azure","Azure","AWS",[]),false);
  assert.equal(coveredOption("Python or PowerShell. PowerShell is required.","PowerShell","Python",[]),false);
  assert.equal(advertQuote("Developer\n  Build with Docker.  ","Docker"),"Build with Docker.");
  const quote=advertQuote("Very long line ".repeat(20)+"Docker is required.","Docker");
  assert.ok(quote.includes("Docker") && quote.length<=160);
});

test("abbreviations with a slash do not make the requirements alternatives",async()=>{
  const {coveredOption}=await import("../src/lib/advertTools.ts");
  for(const pair of ["CI/CD","UI/UX","TCP/IP"])
    assert.equal(coveredOption("Docker, "+pair+", Kubernetes","Kubernetes","Docker",[]),false,pair);
  assert.equal(coveredOption("Docker/Kubernetes","Kubernetes","Docker",[]),true);
});

test("a quote skips ordinary lower case words",async()=>{
  const {advertQuote}=await import("../src/lib/advertTools.ts");
  for(const term of ["Go","Excel","Spring","Swift","Rust","Spark","Notion","Express","Cursor","React"]) {
    const line="We go the extra mile. You will excel. We "+term.toLowerCase()+" here.";
    assert.equal(advertQuote(line,term),"");
    assert.equal(advertQuote(line+"\nExperience with "+term,term),"Experience with "+term);
  }
});

test("Go the extra mile is not a technology quote",async()=>{
  const {advertQuote}=await import("../src/lib/advertTools.ts");
  assert.equal(advertQuote("Go the extra mile","Go"),"");
  assert.equal(advertQuote("Go the extra mile\nUse Go daily","Go"),"Use Go daily");
});

test("a separate tool after alternatives is still required",async()=>{
  const {coveredOption}=await import("../src/lib/advertTools.ts");
  assert.equal(coveredOption("AWS or Azure, Terraform","Terraform","AWS",[]),false);
  assert.equal(coveredOption("AWS or Azure, Terraform","Azure","AWS",[]),true);
});

test("Azure variants are alternatives when the CV shows AWS",async()=>{
  const {coveredOption}=await import("../src/lib/advertTools.ts");
  for(const line of ["AWS or Microsoft Azure","AWS (preferred) or Azure","AWS and/or Azure"]) {
    assert.ok(coveredOption(line,"Azure","Used AWS",[]),line);
    assert.equal(coveredOption(line,"Azure","Used Docker",[]),false);
  }
  assert.equal(coveredOption("AWS and Microsoft Azure","Azure","AWS",[]),false);
});

test("advert quotes drop list markers before choosing the source line",async()=>{
  const {advertQuote}=await import("../src/lib/advertTools.ts");
  for(const mark of ["•","-","*","▪","1."]) assert.equal(advertQuote(mark+" Work with C++","C++"),"Work with C++");
  assert.equal(advertQuote("• Go the extra mile\n• Use Go","Go"),"Use Go");
});
