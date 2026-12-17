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

const now = Date.parse("2026-12-17T10:00:00Z");
const hoursAgo = (hours: number) => new Date(now - hours * 3600000).toISOString();

for (const status of ["claimed", "processing"]) {
  for (const age of [1, 72]) {
    test(status + " at " + age + " hours with a daily limit of one", async () => {
      const { readControls, claimRetry } = await import("../src/lib/agent/controls.ts");
      const job = {status, heartbeat_at: status === "processing" ? hoursAgo(age) : null,
        claimed_at: hoursAgo(status === "processing" ? 80 : age)};
      const db = {
        from(table: string) {
          return {
            select() { return this; }, eq() { return this; }, or() { return this; }, maybeSingle() { return this; },
            throwOnError() { return {data: table === "user_settings" ? {preferences:{agentDailySubmitCap:1}} : [job]}; },
          };
        },
      };
      const policy = await readControls(db as never,"demo",now);
      assert.equal(policy.blocked, age === 1);
      assert.equal(policy.sent, 0);
      assert.equal(claimRetry(job, false, now), age === 1 ? "live" : "check");
      assert.equal(claimRetry(job, true, now), age === 1 ? "live" : "retry");
    });
  }
}

test("a fresh claim or heartbeat overrides an older timestamp, including after the email prompt", async () => {
  const { claimRetry } = await import("../src/lib/agent/controls.ts");
  const old = {status:"processing",heartbeat_at:hoursAgo(2),claimed_at:hoursAgo(72)};
  assert.equal(claimRetry(old, false, now),"check");
  assert.equal(claimRetry({...old, heartbeat_at:hoursAgo(0)}, true, now),"live");
  assert.equal(claimRetry({...old, claimed_at:hoursAgo(1)}, true, now),"live");
  assert.equal(claimRetry({status:"submitted"}, true, now),null);
});
