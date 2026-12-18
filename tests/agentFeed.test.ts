
import test from "node:test";
import assert from "node:assert/strict";
import { parseBoard, boardUrl } from "../src/lib/agent/feed.ts";

import { matches } from "../src/lib/agent/feedMatch.ts";
const software = "Alex Green\nBackend Engineer\nSkills: Python, SQL, React, AWS";
const nurse = "Alex Green\nRegistered Nurse\nSkills: triage, wound care, medication administration";
const text = "Work alongside developers building and testing software with Python, SQL, React and AWS.";
const title = "Graduate Software Engineer";
const id = "8451";
const greenhouse = {jobs:[{id, title, location:{name:"Bristol"}, content:"&lt;p&gt;" + text + "&lt;/p&gt;"}]};
const lever = [{id,text:title,categories:{location:"Remote - UK"},descriptionPlain:text,createdAt:1780272000000}];
const ashby = {jobs:[{id,title,location:"London",descriptionPlain:text,isListed:true,publishedAt:"2026-11-30T09:00:00Z"}]};
test("fixed public endpoints and offline posting fixtures", () => {
  for (const source of ["greenhouse","lever","ashby"] as const) {
    const board = {source,slug:"demo",company:"Demo"};
    assert.equal(new URL(boardUrl(board)).protocol,"https:");
    const [job] = parseBoard(board,{greenhouse,lever,ashby}[source]);
    assert.equal(job.title,title);
    assert.ok(job.description.includes(text));
    assert.equal(job.company,"Demo");
    assert.equal(job.board,source);
    if (source === "greenhouse") assert.equal(job.posted_at,null);
    else assert.ok(job.posted_at);
  }
});
test("unlisted Ashby jobs and invalid payloads never enter the feed", () => {
  const board = {source:"ashby" as const,slug:"demo",company:"Demo"};
  assert.deepEqual(parseBoard(board,{jobs:[{...ashby.jobs[0],isListed:false}]}),[]);
  assert.throws(() => parseBoard(board,{error:"unavailable"}));
});

test("fifty distinct employer boards use documented HTTPS hosts", async () => {
  const { employers } = await import("../src/lib/agent/employers.ts");
  assert.equal(new Set(employers.map(boardUrl)).size,50);
  assert.equal(new Set(employers.map(b => b.company)).size,50);
  assert.equal(new Set(employers.map(b => b.source)).size,3);
});

test("UK only, including explicit remote UK, with one row per canonical URL", async () => {
  const { ukOnly } = await import("../src/lib/agent/feedMatch.ts");
  const [job] = parseBoard({source:"lever",slug:"demo",company:"Demo"},lever);
  const places = ["London, Ontario","London, ON, Canada","Cambridge, MA","Remote","Remote EMEA","Birmingham, AL","Leeds","United Kingdom (Remote)","UK","Dublin"];
  const jobs = places.map((location,i) => ({...job,location,url:job.url+i}));
  assert.equal(ukOnly([job,job,...jobs]).length,4);
});
test("same job, different saved eligibility, with hard flags and duplicates excluded", async () => {
  const [job] = parseBoard({source:"lever",slug:"demo",company:"Demo"},lever);
  const role = {...job,posted_at:null,description:text+" We cannot provide visa sponsorship."};
  assert.equal(matches(role,{rightToWork:{status:"needs_sponsorship"}},[],software),false);
  assert.equal(matches(role,{rightToWork:{status:"full"}},[],software),true);
  assert.equal(matches({...role,title:"Senior Software Engineer"},{earlyCareerOnly:true},[],software),false);
  assert.equal(matches({...role,description:text+" Current SC clearance is required."},{clearance:{held:"none"}},[],software),false);
  assert.equal(matches({...role,description:text+" A contract role."},{employmentTypes:["permanent"]},[],software),false);
  assert.equal(matches(role,{},[{company:"Demo",date_applied:new Date().toISOString()}],software),false);
});

test("missing storage hides the feed without affecting the queue", async () => {
  const { availableFeed } = await import("../src/lib/agent/feedStore.ts");
  const unavailable = () => { throw {code:"42P01"}; };
  assert.deepEqual(await availableFeed({from:unavailable} as never,"demo",3),[]);
});

test("an outdated batch never substitutes a different job or accepts an injected URL", async () => {
  const { selectBatch } = await import("../src/lib/agent/feedStore.ts");
  const jobs = parseBoard({source:"lever",slug:"demo",company:"Demo"},lever);
  assert.deepEqual(selectBatch(jobs,[jobs[0].url]),jobs);
  assert.equal(selectBatch(jobs,["https://other.invalid"]),null);
  assert.equal(selectBatch(jobs,[jobs[0].url,jobs[0].url]),null);
  assert.equal(selectBatch([], [jobs[0].url]),null);
});

test("daily feed only offers jobs that fit today's free CV and extension allowances", async () => {
  const { feedSlots } = await import("../src/lib/agent/feedStore.ts");
  assert.equal(feedSlots(4,9,5),1);
  assert.equal(feedSlots(3,2,1),1);
  assert.equal(feedSlots(3,2,0),0);
  assert.equal(feedSlots(0,0,5),0);
});

const advert = (title: string, description = text) => ({
  ...parseBoard({source:"lever",slug:"demo",company:"Demo"},lever)[0], title, description, posted_at:null,
});
for (const title of ["Software Engineer","Junior Backend Engineer","Full Stack Developer","AI Engineer","Graduate Software Engineer"]) {
  test("software accepts " + title, () => assert.ok(matches(advert(title),{},[],software)));
}
for (const title of ["HR Manager","Account Executive","Sales Engineer","Mechanical Engineer","Product Designer",
  "Data Centre Technician","Recruiter","Finance Analyst","Software Sales Engineer"]) {
  test("software rejects " + title + " despite shared skills", () => {
    assert.equal(matches(advert(title,"Work with a Software Engineer. "+text),{},[],software),false);
  });
}
for (const title of ["Software Engineer","Staff Nurse"]) {
  test("nursing CV versus " + title, () => {
    const job = advert(title,"Experience in wound care, triage and medication administration.");
    assert.equal(matches(job,{},[],nurse), title === "Staff Nurse");
  });
}
test("three distinct skills must be evidenced outside the headline, summary, education and learning lines", () => {
  const job = advert("Software Engineer");
  for (const cv of ["","Backend Engineer | AWS\nSkills: Python, SQL",
    "Backend Engineer\nSummary\nUsed AWS and React.\nSkills: Python, SQL\nEducation\nAWS, React",
    "Backend Engineer\nSkills: Python, SQL\nCurrently learning: AWS, React",
    "Backend Engineer\nSkills: Python, SQL\nLearning\nAWS, React",
    "Backend Engineer\nSkills: React.js, React, Python"]) {
    assert.equal(matches(job,{},[],cv,["Software Engineer"]),false,cv);
  }
  assert.equal(matches(advert(job.title,"Python, Python, SQL and MySQL"),{},[],software),false);
});
test("job history, projects and saved roles count without treating a bullet as a job title", () => {
  const cv = "Experience\nBackend Engineer | Demo | 2022 - 2025\n- Used Python and SQL.\nProjects\n- Built tools with React.";
  assert.ok(matches(advert("AI Engineer"),{},[],cv));
  const skills = "Skills: AWS, Python, SQL\nProjects\n- Worked with a Software Engineer.";
  assert.equal(matches(advert("Software Engineer"),{},[],skills),false);
  assert.ok(matches(advert("Software Engineer"),{},[],skills,["Backend Engineer"]));
});

test("rank all pages by overlap then newest, using only this account's saved roles and CV", async () => {
  const { availableFeed } = await import("../src/lib/agent/feedStore.ts");
  const postings = Array.from({length:52}, (_,i) => ({
    ...advert("Software Engineer", i < 50 ? "Python SQL React" : text),
    url:"https://jobs.lever.co/demo/"+i,
    posted_at:new Date(Date.now()-i*3600000).toISOString(),
  }));
  const db = (id: string) => ({
    from(table: string) {
      let first = 0, last = 49, owner = "";
      return {
        select() {return this;}, gte(){return this;}, order(){return this;}, in(){return this;},
        range(a:number,b:number){first=a;last=b;return this;},
        eq(column:string,value:string){if(column==="user_id") owner=value;return this;},
        maybeSingle(){return this;},
        throwOnError() {
          if (table === "public_job_feed") return {data:postings.slice(first,last+1).reverse()};
          assert.equal(owner,id);
          if (table === "master_cvs") return {data:{text:id==="empty" ? "" : "Skills: Python, SQL, React, AWS"}};
          if (table === "cv_profiles") return {data:{data:{tagline:id==="headline" ? "Backend Engineer" : ""}}};
          if (table === "user_settings") return {data:{variants:{variants:[{id:"demo",name:"Target",roleTypes:id==="other"||id==="headline"?[]:["backend"]}]}}};
          return {data:[]};
        },
      };
    },
  });
  for (const user of ["variant","headline","other","empty"]) {
    const jobs = await availableFeed(db(user) as never,user,2);
    assert.deepEqual(jobs.map(j=>j.url),["variant","headline"].includes(user)?postings.slice(50).map(j=>j.url):[]);
  }
});

test("inline learning labels, repeated tool names and unsupported summaries cannot supply a third skill", () => {
  for (const evidence of [
    "Skills: Python, SQL | Currently learning: AWS",
    "Skills: Python, SQL | Learning: React",
    "Skills: Python and SQL",
    "Work Experience\n- Built services in Python, SQL, and Python.",
    "Skills: Python, AWS, Amazon Web Services",
    "Skills: Python, SQL\nLearning: React",
  ]) assert.equal(matches(advert("Software Engineer"),{},[],"Backend Engineer\n"+evidence),false,evidence);
});
test("nursing experience remains eligible for staff nurse with a year of experience", () => {
  const job = advert("Staff Nurse","Staff Nurse\nTriage, wound care, medication administration.");
  assert.ok(matches(job,{yearsExperience:1},[],nurse));
});

for (const title of ["Software Engineer Recruiter","Software Developer Sales Manager","Software Engineering Manager",
  "Software Engineer Talent Partner","Web Developer Marketing Lead"]) {
  test("software rejects " + title + " that only starts like a software job", () =>
    assert.equal(matches(advert(title),{},[],software),false));
}
for (const title of ["Product Engineer","Forward Deployed Engineer","Founding Engineer","Software Development Engineer",
  "LLM Engineer","Generative AI Engineer","Applied AI Engineer","API Engineer"]) {
  test("software accepts " + title, () => assert.ok(matches(advert(title),{},[],software)));
}
