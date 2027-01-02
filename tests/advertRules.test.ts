import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withServerOnly } from "./support/serverOnly.mjs";
import { advertRules, checkAdvert } from "../src/lib/advertRules.ts";
import { boardLink, carriedJob, carryJob, dropJob, shareText } from "../src/lib/checkShare.ts";

const examples = [
  ["Global Relay is unable to offer visa sponsorship for this position.", "No visa sponsorship"],
  ["Visa sponsorship: We do sponsor visas!", "They can sponsor a visa"],
  ["Based in the United Kingdom with the legal right to work in the United Kingdom", "Right to work"],
  ["Eligible for UK security clearance (SC).", "Security clearance"],
  ["Associate, Client Service, Danish Speaker, 2027", "Language"],
  ["A full UK driving licence for field days.", "Licence or qualification"],
  ["The ideal candidate will have at least 5 years of experience", "Years of experience (nice to have)"],
  ["An advanced degree in a quantitative field is useful but not required.", "Degree (nice to have)"],
];
test("six public topics use the advert's words, title included", () => {
  for (const [line, label] of examples) {
    const rows = advertRules(line);
    assert.deepEqual(rows.map(r => r.label), [label], line);
    assert.ok(rows[0].quote && line.includes(rows[0].quote));
  }
  assert.equal(advertRules("Our team", examples[4][0])[0].label, "Language");
  assert.deepEqual(advertRules(examples.slice(2).reverse().map(e => e[0]).join("\n")).map(r => r.topic),
    ["sponsorship","clearance","language","licence","years","degree"]);
  const must = "You must have 3 years of experience.";
  assert.equal(advertRules(examples[6][0] + "\n" + must)[0].quote, must);
});
test("a right to work on its own says nothing about visa sponsorship", () => {
  for (const text of [examples[2][0], "You must have the right to work in the UK.", "Right to work in the UK"]) {
    const result = checkAdvert({ text });
    assert.equal(result.rows[0]?.label, "Right to work");
    assert.deepEqual(result.silent, ["visa sponsorship","years of experience"]);
  }
  assert.deepEqual(checkAdvert({text:examples[0][0]+"\n"+examples[6][0]}).silent,[]);
});
test("benefits, history, location and contract wording are not public rules", () => {
  for (const line of ["We grew over 50% with nearly £3bn worth of cars bought on site","Hybrid working","implement permanent fixes to improve platform reliability","founded 10 years ago","Benefits\nVisa card","Permanent, based in London"]) assert.deepEqual(advertRules(line), [], line);
});
const link = "https://job-boards.greenhouse.io/oakline/jobs/4012345";
test("share is plain text with only labels, safe metadata and a recognised board link", () => {
  const result = checkAdvert({text:"Software Engineer at Oakline\n"+examples[0][0]});
  const plain = "Software Engineer\nOakline\nNo visa sponsorship\nhttps://www.jobhuntz.app/check";
  for (const value of ["javascript:alert(1)", "https://unknown.example/jobs","private pasted text", "See " + link]) {
    assert.equal(boardLink(value), "");
    assert.equal(shareText(result,value),plain);
  }
  assert.equal(shareText(result,link),plain+"?job="+encodeURIComponent(link));
  assert.ok(!shareText({...result,title:"Engineer https://example.com",company:"https://evil.invalid"}, "").includes("https://e"));
});
test("public route refuses other hosts and never follows a private address or an offsite redirect", async () => {
  const fetched:string[] = [];
  mock.module(new URL("../src/lib/supabase/server.ts", import.meta.url).href, { namedExports: { createClient: () => { throw new Error("unexpected database read"); } } });
  mock.module("node:dns/promises", {namedExports:{lookup:async (host:string)=>[{address:host==="inside.bamboohr.com"?"10.0.0.5":"93.184.216.34"}]}});
  mock.method(globalThis,"fetch",async (url:URL|string)=>{
    fetched.push(String(url));
    return Response.redirect("https://unknown.example/job");
  });
  try {
    const { POST } = await withServerOnly(()=>import("../src/app/api/check/route.ts"));
    const { NextRequest } = await import("next/server.js");
    const ask = (job:string,headers:Record<string,string>={})=>POST(new NextRequest("https://www.jobhuntz.app/api/check",{method:"POST",headers,body:JSON.stringify({job})}));
    assert.equal((await ask(link,{"sec-fetch-site":"cross-site"})).status,403);
    assert.equal((await ask("x".repeat(21000))).status,413);
    assert.equal((await ask("http://127.0.0.1/")).status,422);
    assert.equal((await ask("https://inside.bamboohr.com/careers/1")).status,422);
    assert.deepEqual(fetched,[]);
    assert.equal((await ask(link)).status,422);
    assert.deepEqual(fetched,["https://boards-api.greenhouse.io/v1/boards/oakline/jobs/4012345"]);
    for (const ch of [" ","-","(","["]) {
      const start = performance.now();
      const res = await ask("Software Engineer\nWe need "+ch.repeat(19000)+" someone to test our software. ".repeat(8));
      assert.equal(res.status,200);
      assert.equal(res.headers.get("cache-control"),"no-store");
      assert.deepEqual((await res.json()).rows,[]);
      assert.ok(performance.now()-start<2000,ch);
    }
  } finally { mock.restoreAll(); }
});

test("a visa refusal is never hidden and never invented", () => {
  const right="You must have the right to work in the UK.", no="We do not offer visa sponsorship.";
  const label=(text:string)=>checkAdvert({text}).rows.find(r=>r.topic==="sponsorship");
  for (const text of [right+"\n"+no, no+"\n"+right]) assert.deepEqual([label(text)?.label,label(text)?.quote],["No visa sponsorship",no]);
  assert.equal(label("We offer visa sponsorship.\nWe cannot sponsor visas for this role.")?.label,"No visa sponsorship");
  assert.equal(label([1,2,3,4,5].map(n=>"Applicants for team "+n+" must have the right to work in the UK.").join("\n")+"\n"+no)?.label,"No visa sponsorship");
  for (const text of ["Full right to work in the country of application is required.","You need the right to work in London.","Right to work in the UK or Ireland is required."])
    assert.equal(label(text)?.label,"Right to work",text);
  for (const text of ["Applicants must have the legal right to work without the need for visa sponsorship.","A valid VISA or right to work in the UK without sponsorship"])
    assert.equal(label(text)?.label,"No visa sponsorship",text);
  for (const text of ["Visa sponsorship may be available, subject to role and individual eligibility","Relocation support and visa sponsorship where applicable"])
    assert.equal(label(text)?.label,"Sponsorship may be possible",text);
});
test("what an advert does not mention is said only when it is true", () => {
  const silent=(text:string)=>checkAdvert({text}).silent;
  for (const text of ["Visa sponsorship may be available, subject to role","We are unable to provide visas.","Holders of a Skilled Worker permit can apply."]) assert.ok(!silent(text).includes("visa sponsorship"),text);
  assert.ok(silent("Benefits: a Visa card for lunch").includes("visa sponsorship"));
  for (const text of ["7+ years of B2B marketing programs or demand generation experience","Two to three years in sales","3-5 yrs in a similar job"]) assert.ok(!silent(text).includes("years of experience"),text);
});
test("a wish about a detail does not soften the rule", () => {
  const label=(text:string)=>advertRules(text)[0]?.label;
  assert.equal(label("You must have 3 years of experience, ideally in retail"),"Years of experience");
  assert.equal(label("5+ years of experience in customer success, ideally in financial services."),"Years of experience");
  assert.equal(label("A PhD is required, ideally in physics"),"Degree");
  assert.equal(label("Active SC clearance required, DV preferred"),"Security clearance");
  assert.equal(label("Nice to have\n- 3 years of experience in retail"),"Years of experience (nice to have)");
  assert.deepEqual(advertRules("With millions of diners, 70,000+ restaurant partners and 25+ years of experience, Oakline, part of Oak Holdings, is a leader."),[]);
});
test("a shared board link is made again without the rest of the address", () => {
  const result=checkAdvert({text:"Engineer\nBuild things."});
  for (const extra of ["?email=me@x.com&token=SECRET","#me@x.com","?gh_src=abc"]) assert.ok(shareText(result,link+extra).endsWith("/check?job="+encodeURIComponent(link)),extra);
  assert.ok(!shareText(result,"https://www.linkedin.com/jobs/view/4012345678/?midToken=SECRET").includes("SECRET"));
});
test("an advert is carried for half an hour in one tab", () => {
  const m=new Map<string,string>(), store={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>void m.set(k,v),removeItem:(k:string)=>void m.delete(k)};
  assert.equal(carriedJob(store,0),null);
  carryJob("advert",store,1000);
  assert.equal(carriedJob(store,1000+29*60_000),"advert");
  assert.equal(carriedJob(store,1000+31*60_000),null);
  carryJob("",store,0); assert.equal(carriedJob(store,1),"");
  dropJob(store); assert.equal(m.size,0);
});

test("refusals in other words, and lines that refuse nothing", () => {
  const label=(text:string)=>checkAdvert({text}).rows.find(r=>r.topic==="sponsorship");
  for (const text of ["We are unable to provide visas.","We cannot consider candidates who need a visa.","Visa sponsorship\nNot available","Visa sponsorship offered? No","Sponsorship is available for some roles, but not this one"])
    assert.equal(label(text)?.label,"No visa sponsorship",text);
  assert.equal(label("Visa sponsorship offered? No")?.quote,"Visa sponsorship offered? No");
  for (const text of ["You will advise clients when they cannot sponsor a visa","We do not accept sponsorship requests from clubs","We do not refuse visa sponsorship"])
    assert.notEqual(label(text)?.label,"No visa sponsorship",text);
  assert.equal(label("We sponsor visas.")?.label,"They can sponsor a visa");
  for (const text of ["✅ We can sponsor visas\nNo agencies please","Visa sponsorship: Yes\nNo previous experience needed","Visa sponsorship available\nNo degree required","Visa sponsorship\nNo agencies please"])
    assert.notEqual(label(text)?.label,"No visa sponsorship",text);
  for (const text of ["We are unable to accept sponsorship requests for this role.","We cannot consider visa sponsorship requests at this time.","Visa sponsorship\nNo","Visa sponsorship?\nNo, we do not."])
    assert.equal(label(text)?.label,"No visa sponsorship",text);
});
test("years asked of the reader are never taken for the company's", () => {
  for (const text of ["Over 5 years of experience with AWS, Docker, and Kubernetes.","With 3+ years of experience in Java, Spring, and SQL, you will build services.","With at least 5 years of experience, our ideal candidate leads a team."])
    assert.equal(advertRules(text)[0]?.topic,"years",text);
  for (const text of ["At least 12 months' experience","one (1) year experience","a decade of experience"]) assert.ok(!checkAdvert({text}).silent.includes("years of experience"),text);
});

test("the public stamp counts possible barriers only, keeping wishes and positive visa information readable", () => {
  const wishes = ["A degree is preferred.", "SC clearance is desirable.", "Nice to have\n3 years of experience in retail."];
  for (const text of wishes) {
    const result = checkAdvert({text});
    assert.equal(result.ruleCount,0,text);
    assert.ok(result.rows[0]?.optional,text);
  }
  const mixed = checkAdvert({text:"We cannot sponsor visas.\nYou must have 3 years of experience, ideally in retail.\nA degree is preferred."});
  assert.equal(mixed.ruleCount,2);
  assert.deepEqual(mixed.rows.filter(r=>r.optional).map(r=>r.quote),[wishes[0]]);
  for (const text of ["We can sponsor visas.", "Visa sponsorship may be available.", "Join our team."]) {
    assert.equal(checkAdvert({text}).ruleCount,0,text);
  }
  assert.equal(checkAdvert({text:"Active SC clearance required, DV preferred"}).ruleCount,1);
});

test("only a clear role and employer open a single paragraph", () => {
  const intro = "Junior Web Developer at Fernhollow Studio, Bristol.";
  const result = checkAdvert({text:intro+" We are hiring a developer. "+"Build tools for shops. ".repeat(12)});
  assert.equal(result.title,"Junior Web Developer");
  assert.equal(result.company,"Fernhollow Studio");
  for (const text of ["We are hiring a developer at Fernhollow Studio. Join our team.", "You will work as a developer at Elm House", "Our team is hiring a nurse. We are based in York.",
    "We work at Elm Harbour. Our founder was an engineer.", "Junior Web Developer at home. You will support customers.",
    "Developer at least 3 years of experience. We are hiring.", "You will be a developer at Elm Harbour. Help us build."]) {
    const got = checkAdvert({text});
    assert.equal(got.title,"Job advert",text);
    assert.equal(got.company,undefined,text);
  }
  assert.equal(checkAdvert({text:intro,title:"Board role",company:"Board name"}).title,"Board role");
  assert.equal(checkAdvert({text:"Junior Web Developer\nBristol\nJoin us."}).title,"Junior Web Developer");
});

test("Closes quotes only explicit application dates and only marks known past dates in the UK", () => {
  const now = Date.parse("2027-07-05T23:05:00Z");
  for (const [line, passed] of [
    ["Applications close on 5 July 2027.",true],["Closing date: 6th July 2027.",false],
    ["Apply by 16/05/2027.",true],["Application deadline: 2027-08-09.",false],
    ["Please submit your application by 12 September 2026.",true],["Applications close at 5pm on 1 January 2027.",true],
    ["The closing date for applications is Friday 8 January 2027.",true],["Applications close on 2 January.",false],
    ["Closes: January 8, 2027.",true],["Deadline: 8 January 2027.",true],["Applications are open until 9 August 2027.",false],
  ] as const) {
    const text = "Posted on 22 June 2025. "+line+" Interviews start on 7 February 2028.";
    const result = checkAdvert({text},now);
    assert.deepEqual(result.closing,{quote:line,passed},line);
    assert.equal(result.ruleCount,0);
    assert.ok(!shareText(result,text).includes(line));
  }
  for (const text of ["Interview deadline: 12 May 2025.", "Interview date: 12 May 2025.", "Start date: 29 June 2026.", "Founded in 2010.",
    "Posted on 7 April 2026.", "Apply within 5 days.", "No closing date. Interviews on 8 January 2027.",
    "Applications may close early. Start date: 12 April 2027.", "Applications close 31 February 2027.",
    "The shop closes on 10 December 2026.", "Apply by email. Posted on 4 May 2025.", "Closing date: TBC, interviews on 12 May 2027."]) {
    assert.equal(checkAdvert({text},now).closing,null,text);
  }
});

test("only the employer's own no is a refusal: not a question to the reader, advice, a card, or another country", () => {
  const { harmless, refusals } = JSON.parse(readFileSync(new URL("./fixtures/visa-lines.json", import.meta.url), "utf8")) as Record<"harmless" | "refusals", string[]>;
  const refuses = (text: string) => advertRules(text).some((row) => row.label === "No visa sponsorship");
  assert.ok(harmless.length > 200 && refusals.length > 45);
  assert.deepEqual(harmless.filter(refuses), []);
  assert.deepEqual(refusals.filter((text) => !refuses(text)), []);
});
