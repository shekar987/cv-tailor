// "npm test" names every file, so one that is not on the list never runs and nobody notices.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("every test file is on the npm test list", () => {
  const root = new URL("../", import.meta.url);
  const listed = new Set(JSON.parse(fs.readFileSync(new URL("package.json", root), "utf8")).scripts.test.split(" "));
  const files = fs.readdirSync(new URL("tests", root)).filter(name => /\.test\.(?:ts|tsx|mjs|js)$/.test(name)).map(name => "tests/" + name);
  assert.deepEqual(files.filter(file => !listed.has(file)), []);
});
