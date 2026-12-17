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
