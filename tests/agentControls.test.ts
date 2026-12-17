import test from 'node:test';
import assert from 'node:assert/strict';
import { needsCheck } from '../src/lib/agent/controls.ts';

test('an uncertain submission requires explicit acknowledgement', () => {
  assert.ok(needsCheck('extension','check_needed'));
  assert.ok(needsCheck('submit_unconfirmed'));
  assert.ok(!needsCheck('extension','skipped'));
});

test("pause prevents any new claim", async () => {
  const { controls } = await import("../src/lib/agent/controls.ts");
  assert.ok(controls({agentPaused: true}).paused);
  assert.equal(controls({}).paused, false);
});

test("cap defaults to ten, reserves pending claims and permits the last active slot", async () => {
  const { controls, capacity } = await import("../src/lib/agent/controls.ts");
  for (const cap of [0,11,1.5,undefined]) assert.equal(controls({agentDailySubmitCap:cap}).cap,10);
  const policy = controls({agentDailySubmitCap:3});
  assert.equal(capacity(policy,2,1).blocked,true);
  assert.equal(capacity(policy,2,1).active,true);
  assert.equal(capacity(policy,2,2).active,false);
  assert.equal(capacity(policy,3,0).active,false);
});

test("timeline explains extension steps in plain words", async () => {
  const { eventLabel } = await import("../src/lib/agent/controls.ts");
  assert.equal(eventLabel("extension_start"),"Started filling the form");
  assert.equal(eventLabel("tailored_cv"),"Tailored CV ready");
});

test("an expired device may only be offered for renewal on the original site", async () => {
  const { shouldRenew } = await import("../extension/src/lib/storage.ts");
  const cred = { origin: "https://jobhuntz.app", expiresAt: Date.now()-1, deviceId:"d", userId:"u", token:"test" };
  assert.equal(shouldRenew(cred,cred.origin),true);
  assert.equal(shouldRenew(cred,"https://other.invalid"),false);
  assert.equal(shouldRenew({...cred,expiresAt: Date.now()+86400000},cred.origin),false);
});

test("account controls need no job id and preserve unrelated preferences", async () => {
  const { updateControls } = await import("../src/lib/agent/controls.ts");
  assert.deepEqual(updateControls({version:1, agentPaused:true},{action:"controls",id:"",cap:3}),
    {version:1,agentPaused:true,agentDailySubmitCap:3});
  assert.equal(updateControls({}, {cap:11}), null);
});
