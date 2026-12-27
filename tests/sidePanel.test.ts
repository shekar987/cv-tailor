import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCoverLetterPdf } from "../src/lib/buildCoverLetterPdf.ts";
import { extractLetterText } from "../src/lib/pdfTextCheck.ts";
import { panelAnswers, formDestination } from "../src/lib/agent/sidePanel.ts";

test("only saved, non-empty answers and this job’s letter are offered",()=>{
  assert.deepEqual(panelAnswers({lines:[{label:"Pay",value:" £35,000 "},{label:"Start",value:null}],
    saved:[{key:"@heard",value:"Website"},{key:"empty",value:" "},{key:"@diversity",value:"Prefer not to say"}]}," Hello "),
    [{label:"Pay",value:"£35,000"},{label:"How you heard about the job",value:"Website"},{label:"Letter",value:"Hello"}]);
});

test("form fallback accepts secure web links only",()=>{
  for(const url of ["file:///private","javascript:alert(1)","https://name@fake.test","http://example.test","https://example.test:123"]) assert.equal(formDestination(url),null);
  assert.equal(formDestination("https://example.myworkdayjobs.com/job"),"https://example.myworkdayjobs.com/job");
});

test("the panel has no web access or persistent storage of its own",()=>{
  const manifest=JSON.parse(readFileSync("extension/manifest.json","utf8"));
  assert.equal(manifest.side_panel.default_path,"panel.html");
  assert.deepEqual(manifest.permissions.sort(),["scripting","sidePanel","storage"]);
  assert.equal(manifest.host_permissions.length,10);
  assert.doesNotMatch(readFileSync("extension/src/panel.ts","utf8"),/executeScript|chrome\.scripting|storage\.local|localStorage|innerHTML|fetch\(/);
});

// The panel copies this text into an employer's box, so the page's own line ends must not come with it.
const paragraphs = [
  "Dear Hiring Team,",
  "I build and ship web products with Python and TypeScript, and your role asks for someone who can own a feature from the first sketch to the live release.",
  "At my last company I wrote REST services with FastAPI and looked after the tests and the deployment steps, which is close to the work in your advert.",
  "I would be glad to talk it through.",
];
test("a copied letter keeps its paragraphs and none of the page's line ends",async()=>{
  const letter = [...paragraphs,"Yours faithfully,","Alex Green"].join("\n\n");
  assert.equal(await extractLetterText(buildCoverLetterPdf(letter)),letter);
  const short = "Dear Sam,\n\nThank you for your time.\n\nAlex Green";
  assert.equal(await extractLetterText(buildCoverLetterPdf(short)),short);
});

test("a long letter reads the same after it is copied",async()=>{
  const body = Array.from({length:9},(_,i)=>`${paragraphs[1+i%2]} ${paragraphs[2-i%2]}`);
  const text = await extractLetterText(buildCoverLetterPdf([paragraphs[0],...body,"Yours faithfully,\nAlex Green"].join("\n\n")));
  for(const p of body) assert.ok(text.includes(p),text.slice(0,900));
});
