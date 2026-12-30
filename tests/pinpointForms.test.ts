import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boardOf, formUrl, sameJob, confirmation } from "../src/lib/agent/oneClick.ts";
import { detectAts } from "../src/lib/agent/ats.ts";
import { isImportFetchHost, parseJobUrl, sourceApiUrl } from "../src/lib/importJob/parse.ts";
import { extractJob } from "../src/lib/importJob/sources.ts";

const root = "https://demo.pinpointhq.com";
const job = root + "/en/postings/00000000-0000-4000-8000-000000000001";
const form = job + "/applications/new";
test("Pinpoint confines links, forms and proofs to the same employer and UUID",()=>{
  assert.equal(boardOf(job),"pinpoint");
  assert.equal(detectAts(job),"pinpoint");
  assert.equal(formUrl(job+"?ref=a"),form+"?ref=a");
  assert.equal(formUrl(form),form);
  assert.equal(formUrl(root+"/en/postings/bad"),null);
  assert.ok(sameJob(job,form));
  for(const other of [job.replace("demo","other"),job.slice(0,-1)+"2",root+"/thanks"]) assert.ok(!sameJob(job,other));
  assert.equal(confirmation(job+"/thanks",""),null);
  assert.equal(confirmation(form,"Your application was not submitted"),null);
  assert.ok(confirmation(job+"/applications","Thank you for applying!"));
  for(const hostname of ["www","api","app","a.b","www.demo","support","-demo","demo-"].map(s=>s+".pinpointhq.com").concat("pinpointhq.com","demo.pinpointhq.com.fake.com")){
    const link=job.replace("demo.pinpointhq.com",hostname);
    assert.equal(boardOf(link),null);
    assert.notEqual(detectAts(link),"pinpoint");
    assert.equal(parseJobUrl(link),null);
    assert.equal(isImportFetchHost(hostname),false);
  }
});
test("Tailor selects just the requested public Pinpoint posting",()=>{
  const ref=parseJobUrl(form)!;
  assert.equal(sourceApiUrl(ref),root+"/postings.json");
  const body=readFileSync("tests/fixtures/pinpoint.json","utf8");
  const ad=extractJob(ref,body)!;
  assert.equal(ad.applyUrl,job);
  assert.equal(ad.companyFromAddress,true);
  assert.match(ad.description,/Python and SQL/);
  assert.equal(extractJob(ref,body.replaceAll("000001","000002")),null);
  assert.equal(extractJob(ref,body.replace(".com/",".com.fake/")),null);
  assert.equal(extractJob(ref,body.replace('"data"', '"next":true,"data"')),null);
});

test("a pasted Pinpoint link reads only the matching employer feed",async()=>{
  const {fetchJobFromUrl}=await import("../src/lib/importJob/fetchJob.ts");
  const body=readFileSync("tests/fixtures/pinpoint.json","utf8");
  const result=await fetchJobFromUrl(job,async(url)=>{
    assert.equal(url,root+"/postings.json");
    return {url,status:200,body};
  });
  assert.ok(result.ok && result.job.source==="pinpoint");
  const moved=await fetchJobFromUrl(job,async()=>({url:"https://other.pinpointhq.com/postings.json",body,status:200}));
  assert.equal(moved.ok,false);
});
