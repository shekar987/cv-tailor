import { roleNames } from "../src/lib/letterFromEvidence.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { repairInvented } from "../src/lib/claimRepair.ts";
import { seedClaimsFromCv } from "../src/lib/claims.ts";
import { buildEvidenceMap } from "../src/lib/evidenceMap.ts";
import * as support from "../src/lib/tailorSupport.ts";

test("grouped skills keep existing lines, separate capabilities and preserve supported tools", () => {
  const initial = "Functional Competencies: Automated testing\nTechnical Tools:\nCloud & DevOps: CI/CD\nOther: PaperMill";
  const roles = ["Full-stack engineer","Developer","Software engineering","Full-stack development"];
  const skills = ["Functional programming","Technical communication","API design","Automated testing"];
  const tools = ["Python","Docker","Jest","Figma","Excel","C++","Visual Studio Code"];
  const all = [...roles,...skills,...tools,"Automated testing and CI/CD practices"];
  const source = all.join(", ");
  const out = support.placeSkills(initial, support.supported(source,null,[...all,"UnlistedTool"]),true);
  for (const role of roles) assert.ok(!out.includes(role));
  for (const skill of skills) assert.ok(out.split("\n")[0].includes(skill));
  for (const tool of [...tools,"PaperMill","CI/CD"]) assert.ok(out.includes(tool),tool);
  assert.doesNotMatch(out,/UnlistedTool|practices/);
  assert.equal(out.match(/Automated testing/g)?.length,1);
  assert.match(out,/Other: PaperMill, Figma, Excel, C\+\+, Visual Studio Code/);
  assert.equal(support.placeSkills(initial,roles,true), initial);
});

test("flat skills keep the existing keyword behaviour", () => {
  assert.equal(support.placeSkills("Technical Tools: Git",["Software engineering"],false),"Technical Tools: Git | Software engineering");
});

const cv = "MSc Computing\nExperience\nAcme Engineer 2024\n- Built a platform with Python.\nProjects\nAtlas\n- Built a dashboard with SQL.\nBeacon\n- Built a parser with Rust.\nCurrently studying: Kubernetes, Docker";
const registry = seedClaimsFromCv(cv, [{ name: "Kubernetes", level: "learning" }]);
const ticked = { ...registry, skills: ["Microsoft 365","AI agents"].map(name => ({ name, level: "familiar" as const, confirmed: true })) };
const terms = ["Microsoft 365","AI agents","Python","SQL"];
test("study never supports production or close terms", () => {
  assert.deepEqual(support.supported(cv, registry, ["Kubernetes","containers in production","containers"]), []);
});
test("remove the whole broken sentence or restore the original line", () => {
  for (const summary of ["Built a Kubernetes-based platform with Python.", "Deployed on Kubernetes, and tested APIs.", "Used Python and Kubernetes."]) {
    const r = repairInvented({ summary, skills:"", experience:"", projects:{}, coverLetter:"" },registry,[cv],"",[],undefined,cv);
    assert.doesNotMatch(r.sections.summary,/Kubernetes| -based|on,|and\./i);
    if (summary.includes("-based")) assert.ok(["","Built a platform with Python."].includes(r.sections.summary));
  }
});
test("confirmed basics count as listed, without inventing work", () => {
  assert.deepEqual(buildEvidenceMap({required_skills:terms.slice(0,2)},cv,"",ticked).items.map(i=>i.status),["listed","listed"]);
  const skills = support.placeSkills("", support.supported(cv,ticked,terms),true);
  assert.match(skills,/Microsoft 365/);
  assert.match(skills,/AI agents/);
});
test("no transfer from project to job or between project IDs", () => {
  const r = support.anchor(cv,ticked,terms,["Atlas","Beacon"],{
    summary:"Used AI agents.", experience:"Acme Engineer 2024\n- Built a dashboard with SQL.",
    projects:{"0":["Built a parser with Rust."],"1":["Built a parser with Rust."]}, skills:"",coverLetter:""
  });
  assert.doesNotMatch(r.experience,/SQL/);
  assert.doesNotMatch(r.summary,/agents/);
  assert.doesNotMatch(r.projects["0"].join(" "),/Rust/);
  assert.match(r.projects["1"].join(" "),/Rust/);
});
test("SQL belongs with databases",()=>{
  assert.equal(support.placeSkills("Technical Tools:\nTesting: SQL, Jest\nCloud & DevOps: SQL",["SQL"],true).match(/^.*SQL.*$/gm)?.join(""),"Databases: SQL");
});
test("close terms cannot invent named tools",()=>{
  assert.deepEqual(support.supported("AWS",null,["Azure"]),[]);
  assert.deepEqual(support.supported("Excel and MCP",null,terms.slice(0,2)),terms.slice(0,2));
});

test("one tap survives a fresh extraction without duplication",()=>{
  const next = support.confirmSkill(support.confirmSkill(registry,"Excel","project"),"Excel","production");
  assert.equal(next.skills.filter(s=>s.name==="Excel").length,1);
  assert.deepEqual(support.supported(cv,next,["Excel"]),["Excel"]);
});

test("letter only names selected CV projects",()=>{
  const letter = support.plainLetter("Having read the job description, these are the four areas:\nI built Atlas.\nI built Beacon.",["Atlas","Beacon"],["Atlas"]);
  assert.equal(letter,"I built Atlas.");
});

test("MSc suggestions are opt-in",()=>{
  assert.ok(support.suggestedBasics(cv).has("algorithms"));
  assert.deepEqual(support.supported(cv,null,["algorithms"]),[]);
});

test("broader wording is searchable both ways without licensing sibling tools",()=>{
  for (const [signal,target] of [["n8n","agentic workflows"],["tool calling","AI agents"],["RAG","Generative AI"],["GitHub Actions","CI/CD"],["Docker","containers"],["Teams","Microsoft 365"]]) {
    assert.ok(support.signalsFor(target).includes(signal));
    assert.deepEqual(support.supported(signal,null,[target]),[target]);
  }
  assert.deepEqual(support.supported("AI agents and Microsoft 365",null,["n8n","Excel"]),[]);
});

test("a new saved registry changes the next check with identical CV text",()=>{
  const saved = support.confirmSkill(registry,"Microsoft 365","familiar");
  assert.deepEqual(support.supported(cv,registry,["Microsoft 365"]),[]);
  assert.deepEqual(support.supported(cv,saved,["Microsoft 365"]),["Microsoft 365"]);
});

const body = "\n- Built Python services.\n- Wrote SQL queries.\n- Reviewed changes.";
function anchored(master:string, experience:string, projects:Record<string,string[]>={}) {
  return support.anchor("Experience\n"+master,null,["Python","SQL","Rust"],["Data Lab","Beacon","Unknown"],{
    summary:"", skills:"", coverLetter:"", experience, projects
  });
}
test("split role headers preserve all three bullets",()=>{
  for(const header of ["Backend Engineer, Acme Ltd, London\nJan 2022 – Mar 2024","Acme Ltd\nBackend Engineer\t2022 – 2024"]) {
    const out = "Backend Engineer | Acme Ltd | "+header.split(/[\n\t]/).pop()+body;
    assert.equal(anchored(header+body,out).experience,out);
  }
});
test("three-line and reordered roles keep their own evidence",()=>{
  const master = "**Acme Ltd**\nBackend Engineer\n2022 – 2024"+body+"\nBeta\nBackend Engineer, 2022 – 2024\n- Used Rust.";
  const out = "2022-2024 | Acme Ltd | Developer"+body+"\n- Used Rust.\nBackend Engineer | Beta\n- Used Rust.\n- Used SQL.";
  assert.equal(anchored(master,out).experience,"2022-2024 | Acme Ltd | Developer"+body+"\nBackend Engineer | Beta\n- Used Rust.");
});
test("unmatched headers fall back within the section and formatted project names stay isolated",()=>{
  const master = "Acme 2024"+body+"\nProjects\n**Data-Lab**\n- Used SQL.\nBeacon\n- Used Rust.";
  const out = "Unknown role"+body;
  const r = anchored(master,out,{0:["Used SQL.","Built Rust code."],2:["Used Rust."]});
  assert.equal(r.experience,out);
  assert.deepEqual(r.projects,{0:["Used SQL."],2:["Used Rust."]});
});

import { namesRequirement } from "../src/lib/claims.ts";
test("ordinary words do not establish technical skills or Microsoft 365",()=>{
  const terms = ["Word","Excel","Teams","Outlook","Microsoft 365","REST","Git","Agile","containers"];
  for (const line of ["Gave a word of advice; excel at communication.","Excel at communication","Worked with Teams across three offices","shipping containers","A positive Outlook on life","the rest of the agile athletes","a silly git","Skills: word, excel, teams, outlook"]) {
    assert.deepEqual(terms.filter(t=>namesRequirement(line,t)),[],line);
    assert.deepEqual(support.supported(line,null,terms),[],line);
    assert.deepEqual([...support.suggestedBasics(line)],[],line);
  }
});
test("capitalised office tools and technical contexts count",()=>{
  for (const [line,t] of [["Built reports in Excel","Excel"],["Skills: Word, Excel","Word"],["Microsoft Teams","Teams"],["using Outlook","Outlook"],["REST APIs","REST"],["Git commits","Git"],["Agile sprints","Agile"],["Docker containers","containers"]]) {
    assert.ok(namesRequirement(line,t),line);
    assert.deepEqual(support.supported(line,null,[t]),[t]);
  }
});

const draft = {summary:"",skills:"",experience:"",projects:{},coverLetter:""};
test("empty project restores only its own ordered CV bullets up to the draft count",()=>{
  const master = "Projects\nOther\n- Used React.\nJobhuntz\n- Built a Next.js app.\n- Added tests.\n- Documented setup.";
  const rejected = "Built a Next.js and React app.";
  for (const count of [1,2]) {
    const result = support.anchor(master,null,["React"],["Jobhuntz","Other"],{
      ...draft,projects:{0:[rejected,"Added React hooks."].slice(0,count)}
    });
    assert.deepEqual(result.projects[0],["Built a Next.js app.","Added tests."].slice(0,count));
  }
});
test("a project without source bullets cannot restore rejected claims",()=>{
  const r = support.anchor("Projects\nJobhuntz",null,["React"],["Jobhuntz"],{...draft,projects:{0:["Used React."]}});
  assert.deepEqual(r.projects[0],[]);
});
test("a surviving project bullet prevents restoration",()=>{
  const r = support.anchor(cv,null,["React"],["Atlas"],{...draft,projects:{0:["Used SQL.","Used React."]}});
  assert.deepEqual(r.projects[0],["Used SQL."]);
});
test("empty job restores its own first bullet only for a one-bullet draft",()=>{
  const header = "Engineer | Acme | 2024";
  const r = support.anchor("Experience\n"+header+body,null,["React"],[],{...draft,experience:header+"\n- Used React."});
  assert.equal(r.experience,header+"\n- Built Python services.");
});
test("a job without source bullets cannot restore rejected claims",()=>{
  const header = "Engineer | Acme | 2024";
  const r = support.anchor("Experience\n"+header,null,["React"],[],{...draft,experience:header+"\n- Used React."});
  assert.equal(r.experience,header);
});

const roleHeader = "Backend Engineer | Acme | 2022 – 2024";
const historyText = roleHeader+"\n- Built 12 REST APIs in Python\n- Tuned SQL queries\n- Mentored juniors";
const evidenceTerms = ["Python","SQL","REST","mentored juniors","React","Kubernetes"];
const intro = "Backend engineer with Python.";
for (const heading of ["Relevant Experience","Career History","Professional Background","Roles","**Career**","Placements and work","","Recent highlights"]) {
  test("work and summary survive under "+(heading || "no heading"),()=>{
    const master = [heading,historyText].filter(Boolean).join("\n");
    const result = support.anchor(master,null,evidenceTerms,[],{
      ...draft,experience:historyText+"\n- Used Kubernetes.",summary:intro+" Used Kubernetes."
    });
    assert.equal(result.experience,historyText);
    assert.equal(result.summary,intro);
  });
}
test("Work and Side builds retain separate job and inline project evidence",()=>{
  const master = "Work\nAcme — Engineer, 2022 to 2024\n• Built Python APIs\nSide builds\nJobhuntz: Next.js app with React";
  const experience = "Engineer | Acme | 2022 – 2024\n- Built Python APIs.";
  const r = support.anchor(master,null,evidenceTerms,["Jobhuntz"],{
    ...draft,experience:experience+"\n- Built a React app.",projects:{0:["Built a React app.","Used Kubernetes."]}
  });
  assert.equal(r.experience,experience);
  assert.deepEqual(r.projects[0],["Built a React app."]);
});
for (const excluded of ["Summary","Technical Skills","Education","Currently learning"]) {
  test("fallback excludes "+excluded,()=>{
    const master = "Highlights\n- Built Python APIs.\n"+excluded+"\n- Used React.";
    const r = support.anchor(master,null,evidenceTerms,[],{...draft,summary:intro+" Used React.",experience:"- Used Python.\n- Used React."});
    assert.equal(r.summary,intro);
    assert.equal(r.experience,"- Used Python.");
  });
}
for (const [master,summary,expected] of [
  ["Profile\nSoftware engineer based in Leeds.\nRoles\n"+historyText,"Used Kubernetes.","Software engineer based in Leeds."],
  [historyText,"Backend engineer with Kubernetes.","Backend engineer."],
  [historyText,"Used Kubernetes.","Built 12 REST APIs in Python."]
]) {
  test("rebuild rejected summary as "+expected,()=>{
    const r = support.anchor(master,null,evidenceTerms,[],{...draft,summary});
    assert.equal(r.summary,expected);
  });
}

test("an unsupported summary cannot leave a skills-only CV blank or invent experience",()=>{
  const r = support.anchor("Skills: SQL",null,evidenceTerms,[],{...draft,summary:"Used Kubernetes."});
  assert.ok(r.summary.trim());
  assert.doesNotMatch(r.summary,/Kubernetes|Used SQL/i);
});
test("unlabelled work prose supports a summary without copying contact details",()=>{
  const r = support.anchor("alex@example.org\nBuilt APIs in Python.",null,evidenceTerms,[],{...draft,summary:"Used Kubernetes."});
  assert.equal(r.summary,"Built APIs in Python.");
});

for (const [heading,job] of [
  ["What I have done","Acme, Platform Lead, 2022 – 2024"],
  ["Where I've worked","Platform Lead, Acme\n2022 to 2024"],
  ["Selected engagements","Acme, Platform Lead"],
  ["Delivery record","Backend Engineer, Acme Ltd, London\nJan 2022 – Mar 2024"]
]) {
  test("a comma job after SKILLS starts work under "+heading,()=>{
    const bullets = "\n• Built 12 REST APIs in Python\n• Tuned SQL queries\n• Mentored juniors";
    const master = "SKILLS\nReact, Kubernetes\n"+heading+"\n"+job+bullets;
    const result = support.anchor(master,null,evidenceTerms,[],{
      ...draft,experience:job+bullets+"\n• Used Kubernetes.",summary:intro+" Used React."
    });
    assert.equal(result.experience,job+bullets);
    assert.equal(result.summary,intro);
  });
}
test("skills-only summary names only the listed skill without a placeholder",()=>{
  const r = support.anchor("SKILLS\nSQL",null,evidenceTerms,[],{...draft,summary:"Used Kubernetes."});
  assert.equal(r.summary,"Skills include SQL.");
});
test("an empty CV cannot supply an invented summary or a placeholder",()=>{
  const r = support.anchor("",null,evidenceTerms,[],{...draft,summary:"Used Kubernetes."});
  assert.equal(r.summary,"");
});

test("one excluded sentence leaves all three letter paragraphs intact", () => {
  const text = "I worked with Dr. Rose.\n\nI saved 2.5 hours. I built Beacon. I tested Atlas.\n\nI welcome a call.";
  assert.equal(support.plainLetter(text, ["Atlas","Beacon"], ["Atlas"]), text.replace(" I built Beacon.", ""));
});

test("letter readiness ignores furniture and accepts old missing letters", () => {
  const frame = (body: string) => "26 December 2026\nDear team,\n\n"+body+"\n\nYours sincerely,\nJo Example";
  for (const text of [undefined, "", frame("I used Dr. Ray’s tool for 3.5 hours."), frame("One sentence. Another sentence.")])
    assert.equal(support.letterIsComplete(text), false);
  assert.ok(support.letterIsComplete(frame("I write tests. I ship tools. I welcome a call.")));
});

test("lost paragraphs get one free, grounded alternative with the same wording rules", () => {
  const input = {cvText: cv, roleTitle:"Developer", companyName:"Lake", profileName:"Jo Example",
    rtwStatement:"I can work in the UK.", known:["Beacon"], selected:[], rules:[{phrase:"platform",replacement:"service"}]};
  const stripped = support.plainLetter("I built Beacon.\n\nI tested Beacon.\n\nI released Beacon.", input.known, []);
  assert.equal(stripped, "");
  const letter = support.recoverLetter({coverLetter:stripped}, input).coverLetter;
  assert.ok(support.letterIsComplete(letter));
  assert.match(letter,/service with Python/);
  assert.match(letter,/I can work in the UK/);
  assert.doesNotMatch(letter,/Beacon|platform/);
  assert.equal(support.recoverLetter({coverLetter:letter}, input).coverLetter, letter);
  assert.equal(support.recoverLetter({}, {...input, cvText:""}).coverLetter, "");
});

test("the free letter names an employer once, and only when the CV makes it clear", () => {
  for (const [header, employer] of [
    ["Software Developer | Acme Ltd | Jan 2022 - Dec 2023","Acme Ltd"], ["Acme Ltd | Software Developer | 2022 - Present","Acme Ltd"],
    ["Software Developer — Acme Ltd\tJan 2022 – Dec 2023","Acme Ltd"], ["Software Developer | 2022 - 2023",""], ["Acme Ltd | 2022 - 2023",""],
  ]) assert.equal(roleNames(header).employer, employer, header);
  const letter = (header: string) => support.recoverLetter({coverLetter:""}, {
    cvText:`Work Experience\n${header}\n- Built REST APIs in Python\n- Automated releases with GitHub Actions\n- Mentored three junior developers`,
    roleTitle:"Full Stack Engineer", companyName:"Lake", profileName:"Jo Example", known:[], selected:[], rules:[],
  }).coverLetter;
  const named = letter("Software Developer | Acme Ltd | Jan 2022 - Dec 2023");
  assert.equal(named.match(/At Acme Ltd, I built/g)?.length, 1);
  assert.equal(named.match(/Acme Ltd/g)?.length, 1);
  const unnamed = letter("Software Developer | Jan 2022 - Dec 2023");
  assert.ok(support.letterIsComplete(unnamed));
  assert.doesNotMatch(named + unnamed, /At ,|At (?:Jan|20)/);
});

test("a named tool found only in work bullets stays with the tools", () => {
  const skills = support.placeSkills("Functional Competencies: API design\nTechnical Tools:\nTesting: Jest", ["Kafka"], true, "");
  assert.match(skills, /^Other: Kafka$/m);
  assert.doesNotMatch(skills, /Competencies:.*Kafka/);
});

test("unsupported named alternatives cannot reappear alone in a sentence", async () => {
  const { finishEvidence } = await import("../src/lib/finishEvidence.ts");
  const out = finishEvidence({skills:"Cloud: AWS, GCP (Cloud Run)", summary:"I build with AWS. I deploy on GCP.", coverLetter:"I use Azure."},
    "Skills: AWS", null, "Use AWS, GCP or Azure.");
  assert.deepEqual(out, {skills:"Cloud: AWS", summary:"I build with AWS.", coverLetter:""});
});

test("an advert's alternatives are checked individually before and after writing", async () => {
  const { finishEvidence } = await import("../src/lib/finishEvidence.ts");
  const source = "Skills: AWS, JavaScript, HTML and CSS, CI/CD, TCP/IP, A/B testing";
  const saved = support.confirmSkill(seedClaimsFromCv(source), "Azure", "familiar");
  assert.deepEqual(support.supported(source, saved, ["AWS, GCP or Azure", "JavaScript/TypeScript"]), ["AWS","Azure","JavaScript"]);
  for (const list of ["AWS/GCP/Azure","AWS, GCP or Azure","AWS and/or GCP","AWS, GCP, Azure"]) {
    const final = finishEvidence({
      skills: "Cloud & DevOps: "+list+"\nTools: CI/CD, TCP/IP, A/B testing, HTML/CSS, JavaScript/TypeScript",
      summary:"I use AWS/GCP/Azure.", experience:"- Built with JavaScript/TypeScript.",
      projects:{0:["Used AWS/GCP."]}, coverLetter:"I used AWS/GCP."
    },source,saved,"Familiarity with AWS, GCP or Azure and JavaScript/TypeScript.");
    assert.doesNotMatch(JSON.stringify(final), /GCP|TypeScript/);
    assert.match(final.skills,/AWS/);
    if(list.includes("Azure")) assert.match(final.skills,/Azure/);
    assert.match(final.skills,/CI\/CD, TCP\/IP, A\/B testing, HTML\/CSS, JavaScript/);
    assert.equal(final.experience,"- Built with JavaScript.");
  }
  assert.equal(finishEvidence({skills:"Tools: HTML/CSS"},"Skills: CSS",null,"").skills,"Tools: CSS");
  assert.equal(finishEvidence({skills:"Cloud: AWS/GCP/Azure"},"AWS",null,"").skills,"Cloud: AWS");
});

test("finished skills keep specific capabilities and regroup tools across lines", async () => {
  const { finishEvidence } = await import("../src/lib/finishEvidence.ts");
  const skills = [
    "Functional Competencies: Technical support or triage experience | API design | Database queries | security",
    "Technical Tools:",
    "Other: API, REST API Design, Database query optimisation, AWS, Docker, PostgreSQL, Kafka",
    "Testing: technical support",
  ].join("\n");
  const result = finishEvidence({skills},skills,null,"Technical support or triage experience").skills;
  assert.doesNotMatch(result,/support|triage|security|Database queries|^Technical Tools:|^Testing:/im);
  assert.deepEqual(result.match(/API/gi), ["API"]);
  assert.match(result,/REST API Design/);
  assert.match(result,/Database query optimisation/);
  assert.match(result,/Cloud & DevOps: AWS, Docker/);
  assert.match(result,/Databases: PostgreSQL/);
  assert.match(result,/Other: Kafka/);
  assert.equal(finishEvidence({skills:"Technical Tools: API | security"},skills,null,"").skills,"");
});

test("a confirmed alternative survives the tool guard without a warning", async () => {
  const { guardFacts } = await import("../src/lib/factGuard.ts");
  const result = guardFacts({summary:"",skills:"Cloud: Azure, GCP"},"AWS","AWS or Azure or GCP", {confirmedTools:["Azure"]});
  assert.equal(result.skills,"Cloud: Azure");
  assert.deepEqual(result.report.droppedTools,["GCP"]);
});

test("only a result with its action survives, and a frame cannot pass for a letter", () => {
  const input = {cvText:"", roleTitle:"Developer", companyName:"Fen Ferry", profileName:"Sam Vale", known:[], selected:[], rules:[]};
  const frame = (body:string) => "Dear team,\n\nI am applying for the Developer role.\n\n"+body+"\n\nI would be glad to talk any of this through. Thank you for considering my application.\n\nKind regards,\nSam Vale";
  const finish = (body:string) => support.recoverLetter({coverLetter:frame(body)},input).coverLetter;
  const result = "This saved 20% of repeated frontend effort.";
  const action = "At Pine Dock, I built reusable React components.";
  assert.equal(support.letterIsComplete(frame(result)),false);
  assert.equal(support.letterIsComplete(frame("I have two years of experience. I can work in the UK.")),false);
  assert.equal(finish(action+" "+result),frame(action+" "+result));
  for (const verb of ["saved","cut","reduced","improved","increased","lowered","eliminated","halved","shortened"]) {
    assert.equal(finish("It "+verb+" delays. "+action),frame(action));
  }
  assert.equal(finish("at Pine Dock, I built reusable React components."),frame(action));
  for(const name of ["iSAM","monday.com"]) assert.equal(finish(name+" hired me."),frame(name+" hired me."));
  const rebuilt = support.recoverLetter({coverLetter:frame(result)}, {...input,cvText:"EXPERIENCE\nDeveloper | Pine Dock | 2022 - 2025\n- Indexed ferry booking records."}).coverLetter;
  assert.match(rebuilt,/I indexed ferry booking records/);
  assert.doesNotMatch(rebuilt,/20%/);
  assert.ok(support.letterIsComplete(rebuilt));
});

test("an applicant's own reason is never recased or stripped as a loose result", () => {
  const whyCompany = "this saved me a long commute.";
  const coverLetter = "Dear team,\n\nI am applying for the role.\n\n"+whyCompany+"\n\nat Sea Mill, I tested invoices.\n\nThank you for your time.";
  const output = support.recoverLetter({coverLetter}, {whyCompany,cvText:"",roleTitle:"Tester",companyName:"Bay",profileName:"Jo",known:[],selected:[],rules:[]});
  assert.equal(output.coverLetter,coverLetter.replace("at Sea","At Sea"));
});

test("job titles are not skills in flat or grouped layouts unless listed as skills", async () => {
  const { finishEvidence } = await import("../src/lib/finishEvidence.ts");
  const real = ["Prompt Engineering","Data Engineering","Test Automation","Engineering Mathematics","Google Tag Manager"];
  const titles = ["Software Engineer in Test","Software Developer Graduate","Junior Analyst","Entry Level Manager","Graduate Data Scientist","Customer Success Champion"];
  for (const separator of [" | ",", "]) {
    const label = separator===" | " ? "Technical Tools: " : "Other: ";
    const skills = label + [...titles,...real].join(separator);
    const clean = (cv:string, title?:string) => finishEvidence({skills},cv,null,"Customer Success Champion\nWork with customers.",title).skills;
    const result = clean("EXPERIENCE\nSoftware Engineer in Test | Lime Bay | 2020 - 2022", "Customer Success Champion");
    for (const name of titles) assert.ok(!result.includes(name),name);
    for (const name of real) assert.ok(result.includes(name),name);
    assert.ok(clean("SKILLS\nTechnical Tools: Software Engineer in Test | Git","Software Engineer in Test").includes("Software Engineer in Test"));
    assert.ok(clean("SKILLS\nData Engineering").includes("Customer Success Champion"),"never assume the first line is a title");
  }
});

test("an unnamed employer still gets a complete letter without an invented name", () => {
  const letter = support.recoverLetter({}, {
    cvText:"Work Experience\nSoftware Developer | Oak Lane | Jan 2022 - Dec 2023\n- Built REST APIs in Python\n- Automated releases with GitHub Actions\n- Mentored three junior developers",
    roleTitle:"Software Engineer", companyName:"", profileName:"Jo Example", known:[], rules:[],
  }).coverLetter;
  assert.match(letter,/Dear recruitment team,/);
  assert.match(letter,/the Software Engineer role\./i);
  assert.ok(support.letterIsComplete(letter));
});

test("a board name wins, otherwise clean the employer and reject third parties", async () => {
  const {advertEmployer} = await import("../src/lib/advertEmployer.ts");
  const employer = (name:string, text:string, given = "") => advertEmployer(given,name,text,"Engineer");
  assert.equal(employer("Not specified","Engineer"),"");
  assert.equal(employer("",""),"");
  assert.equal(employer("AIDA Recruitment (venture-backed AI startup client)","AIDA Recruitment is hiring"),"AIDA Recruitment");
  assert.equal(employer("Acme (UK) Ltd","At Acme (UK) Ltd we build boats"),"Acme (UK) Ltd");
  assert.equal(employer("Partnerize","Partnerize is recruiting"),"Partnerize");
  assert.equal(employer("Elm Agency","Elm Agency is hiring for our own client services team."),"Elm Agency");
  assert.equal(employer("Other","Engineer","O'Brien's [UK office]"),"O'Brien's");
  const line = "We are one of six Anthropic Preferred Services Partners.";
  for (const name of ["Anthropic","Anthropic Preferred Services Partner"]) {
    assert.equal(employer(name,line),"");
    for (const title of ["Engineer, Version 1","Engineer at Version 1"])
      assert.equal(employer(name,title+"\nVersion 1 is hiring. "+line),"Version 1");
  }
  for (const ref of ["Our client Oak","Our investor is Oak","Our customer Oak","We partner with Oak","Oak certification required","Oak is our partner"])
    assert.equal(employer("Oak",ref),"",ref);
  assert.equal(employer("Oak","Engineer at O'Brien's\nOur partner Oak"),"O'Brien's");
  assert.equal(employer("Unknown","Engineer, London"),"");
});

test("an unmatched analysis name survives and prose is not a title line", async () => {
  const {advertEmployer} = await import("../src/lib/advertEmployer.ts");
  assert.equal(advertEmployer(null,"Pine Mill",""),"Pine Mill");
  assert.equal(advertEmployer(null,"Pine Mill","Engineer, Elm Ward\nJoin our team."),"Pine Mill");
  assert.equal(advertEmployer(null,"Not stated","As an engineer, you will work shifts."),"");
  assert.equal(advertEmployer(null,"Pine Mill","Our clients include Pine Mill and Leaf Forge."),"");
  assert.equal(advertEmployer(null,"Leaf Forge","Our clients include Pine Mill and Leaf Forge."),"");
  assert.equal(advertEmployer(null,"Pine Mill","Pine Mill is hiring. Our client is Leaf Forge."),"Pine Mill");
});

test("employer spelling and descriptions of the employer's own business keep the name", async()=>{
  const {advertEmployer} = await import("../src/lib/advertEmployer.ts");
  for(const text of ["Acme","Business Partner at Acme","Acme is a certified B Corp","Acme partners with schools","Acme customers love us"])
    assert.equal(advertEmployer(null,"Acme",text),"Acme",text);
  assert.equal(advertEmployer(null,"Acme Ltd","Acme"),"Acme Ltd");
  assert.equal(advertEmployer(null,"Acme (UK)","Join us"),"Acme (UK)");
  for (const name of ["Confidential","Not disclosed","Our client"]) assert.equal(advertEmployer(null,name,name),"");
  for(const suffix of ["Ltd","Limited","plc","Inc","LLP"]) {
    const name="O'Brien & Elm "+suffix;
    const ref="We are a partner of O’Brien  and\u00a0Elm Limited.";
    assert.equal(advertEmployer(null,name,ref),"");
    assert.equal(advertEmployer(null,name,ref+"\nO'Brien & Elm is hiring."),name);
  }
});

test("comma title needs a second employer mention",async()=>{
  const {advertEmployer} = await import("../src/lib/advertEmployer.ts");
  for(const title of ["Backend Engineer, Python","Software Engineer, Platform"])
    assert.equal(advertEmployer(null,"",title),"");
  assert.equal(advertEmployer(null,"","Engineer, Elm\nJoin Elm Ltd"),"Elm");
  assert.equal(advertEmployer(null,"","Engineer at Elm"),"Elm");
});

test("generic descriptions and technology headings do not supply an employer",async()=>{
  const {advertEmployer}=await import("../src/lib/advertEmployer.ts");
  for(const text of ["Undisclosed","Confidential company","Not Specified.","a fintech startup"])
    assert.equal(advertEmployer(null,text,text),"",text);
  assert.equal(advertEmployer(null,"","Software Engineer, Python\nWe write Python."),"");
});

test("long spaces in the title are read in linear time",async()=>{
  const {advertEmployer}=await import("../src/lib/advertEmployer.ts");
  const {bestOfThree}=await import("./support/timing.ts");
  const text="Developer"+" ".repeat(30000)+"requirements";
  assert.ok(bestOfThree(()=>advertEmployer(null,"",text))<50);
});

test("at names an employer even when the same word is a tool",async()=>{
  const {advertEmployer}=await import("../src/lib/advertEmployer.ts");
  for(const tool of ["MongoDB","Figma"]) {
    assert.equal(advertEmployer(null,"","Software Engineer at "+tool),tool);
    assert.equal(advertEmployer(null,"","Software Engineer, "+tool+"\nWe use "+tool),"");
  }
});

test("company descriptions and confidential clients are unnamed",async()=>{
  const {advertEmployer}=await import("../src/lib/advertEmployer.ts");
  for (const name of ["A leading fintech","Confidential client"]) assert.equal(advertEmployer(null,name,name),"");
});

test("ability and idioms after at are not employers",async()=>{
  const {advertEmployer}=await import("../src/lib/advertEmployer.ts");
  const read=(text:string)=>advertEmployer(null,"",text);
  for(const adjective of ["good","great","strong","skilled","excellent","brilliant","expert","experienced"])
    assert.equal(read("Looking for an engineer who is "+adjective+" at coding"),"");
  for(const text of ["Looking for an engineer who is good at Python","Graduate developer strong at Python","Developer great at React",
    ...["Python","React","scale","heart","home","work","speed","pace"].map(term=>"Engineer at "+term)])
    assert.equal(read(text),"",text);
  for(const name of ["MongoDB","Figma","Stripe","GitHub","Databricks","Snowflake","Elastic","Monzo","Scale AI","AND Digital"])
    assert.equal(read("Software Engineer at "+name),name);
  for(const name of ["Leading fintech","A leading bank","Confidential Client Ltd"]) assert.equal(advertEmployer(null,name,name),"");
  for(const name of ["Leading Edge Ltd","Leading Resolutions"]) assert.equal(advertEmployer(null,name,name),name);
});

test("ability at a task never names an employer",async()=>{
  const {advertEmployer}=await import("../src/lib/advertEmployer.ts");
  for(const word of ["proficient","adept","talented","capable","brilliant"])
    assert.equal(advertEmployer(null,"","Developer "+word+" at coding"),"");
});
