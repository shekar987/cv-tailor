import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { csvNames, findRegister, worthKeeping } from "../scripts/refresh-sponsor-register.mjs";

// Next supplies this marker for server modules. Run the same code in Node.
const marker = registerHooks({resolve(id,context,next) {
  return id === "server-only" ? { url: "data:text/javascript,export{}", shortCircuit: true } : next(id,context);
}});
const { sponsorNote } = await import("../src/lib/sponsorRegister.ts");
marker.deregister();

test("discover dated GOV.UK worker CSV and discard every field except organisation names", () => {
  const url = "https://assets.publishing.service.gov.uk/media/123/Worker_Web_Register_-_2026-12-23.csv";
  assert.deepEqual(findRegister('<a href="'+url+'">CSV</a>'), { url, date:"2026-12-23" });
  assert.throws(() => findRegister("no file"));
  assert.deepEqual(csvNames('\uFEFFOrganisation Name,Town/City\r\n"HH Kitchens, Ltd Trading as Caprinos Pizza Heywood",Heywood\r\nHH Kitchens Limited,London\r\n'),
    ["caprinos pizza heywood","hh kitchens"]);
  assert.throws(() => csvNames("Town,Route\nLondon,Worker"));
});

test("real register matches exact legal or trading names only for sponsorship now or later", () => {
  for (const status of ["needs_sponsorship","time_limited"]) {
    for (const name of ["HH Kitchens", "HH Kitchens Ltd.", "HH Kitchens PLC", "HH Kitchens Limited",
      "HH Kitchens LLP", "Caprinos Pizza Heywood", "HH Kitchens T/A Caprinos Pizza Heywood"]) {
      assert.match(sponsorNote(name,status), /^On the UK sponsor register \(checked \d+ \w+ \d{4}\)$/);
    }
    assert.equal(sponsorNote("HH Kitchens extra unmatched text", status),
      "Not found on the UK sponsor register. Check the company's legal name.");
    assert.equal(sponsorNote("  ", status), null);
  }
  for (const status of ["full","unknown",undefined]) assert.equal(sponsorNote("HH Kitchens",status),null);
});

test("a build replaces our copy only with a newer and complete register", () => {
  const list = (date, count) => ({ date, names: Array(count).fill("name") });
  const ours = list("2026-12-23", 120000);
  assert.equal(worthKeeping(list("2026-12-24", 121000), ours), null);
  assert.equal(worthKeeping(list("2026-12-24", 121000), null), null);
  assert.match(worthKeeping(list("2026-12-23", 121000), ours), /already have/);
  assert.match(worthKeeping(list("2026-12-24", 100000), ours), /lost more than a tenth/);
  assert.match(worthKeeping(list("2026-12-24", 400), ours), /unexpectedly short/);
});
