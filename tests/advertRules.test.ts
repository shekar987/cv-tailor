import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withServerOnly } from "./support/serverOnly.mjs";
import { advertRules, checkAdvert } from "../src/lib/advertRules.ts";
import { boardLink, shareText } from "../src/lib/checkShare.ts";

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
