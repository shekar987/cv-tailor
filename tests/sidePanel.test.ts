import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
