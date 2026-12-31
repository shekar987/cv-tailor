import { bestOfThree } from "./support/timing.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { gunzipSync } from "node:zlib";
import { csvNames, findRegister, worthKeeping } from "../scripts/refresh-sponsor-register.mjs";

// Next supplies this marker for server modules. Run the same code in Node.
const marker = registerHooks({resolve(id,context,next) {
  return id === "server-only" ? { url: "data:text/javascript,export{}", shortCircuit: true } : next(id,context);
}});
const { sponsorNote, registerNote } = await import("../src/lib/sponsorRegister.ts");
const { createSponsorMatcher } = await import("../src/lib/sponsorMatch.ts");
const { sponsorAliases } = await import("../src/lib/sponsorAliases.ts");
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
      "Not found on the UK sponsor register under this name. It may be listed under another legal name.");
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

// The copy in the repository. A Vercel build refreshes its own copy after its tests and does not run this file.
const committed = JSON.parse(gunzipSync(readFileSync(new URL("../data/sponsors.json.gz", import.meta.url))).toString("utf8")).names;
const foundAs = (company) => {
  const note = registerNote(company);
  if (note.startsWith("Not found")) return null;
  const [, legal] = note.match(/^On the UK sponsor register(?: as (.+))? \(checked \d+ \w+ \d{4}\)$/);
  return legal ?? "exact";
};

test("an employer is found under its related legal name, and the note says which", () => {
  for (const [company, legal] of Object.entries({
    Google: "Google UK", "Google LLC": "Google UK", OpenAI: "OpenAI UK", "Goldman Sachs": "Goldman Sachs International",
    Barclays: "Barclays Bank UK", SAP: "SAP UK", Veeva: "Veeva Systems UK", "Veeva Systems": "Veeva Systems UK",
    Monzo: "Monzo Bank", "Figma, Inc.": "Figma UK", Stripe: "Stripe Payments UK", Palantir: "Palantir Technologies UK",
    Wayve: "Wayve Technologies", Tide: "Tide Platform", Harvey: "Harvey AI UK", Snowflake: "Snowflake Computing UK",
    Watershed: "Watershed Technology", Via: "Via Transportation UK", UCL: "University College London", Trainline: "Trainline.com",
    "Third Bridge": "Third Bridge Group", "London School of Economics": "The London School of Economics and Political Science",
    "London School of Economics and Political Science (LSE)": "The London School of Economics and Political Science",
    "London School of Economics and Political Science": "The London School of Economics and Political Science",
    "The University of Oxford": "University of Oxford", "University of Manchester": "The University of Manchester",
  })) assert.equal(foundAs(company), legal, company);
  assert.equal(foundAs("The London School of Economics and Political Science"), "exact");
  assert.equal(foundAs("The London School of Economics and Political Science (LSE)"), "The London School of Economics and Political Science");
});

test("a different company with the same first word is not a match", () => {
  for (const company of ["Sierra", "Hawk", "Dust", "Notion", "Cognition", "Genesis", "Orbital", "Modal", "Cresta", "Sage", "Sona",
    "Socket", "Nous", "H Company", "G-P", "The Notion", "Company", "The", "Google (Alphabet)",
    // A full UK legal name means that company only.
    "Tide Ltd", "Harvey Limited", "Watershed Ltd."]) assert.equal(foundAs(company), null, company);
});

test("a similar name that may be another company is not a match", () => {
  for (const company of ["Little Acorns", "Home Decor", "Change Management", "Combined Services", "Connected Security", "Protective Care",
    "Superior Care", "Honest Care", "Chosen Care", "New Directions", "Better Decisions", "Direct Rental", "Digital Sign", "Pride Developments",
    "Status Motor", "White Hart", "Oracle Dental", "Unseen", "Locality", "Cancer Research", "Rational", "Sequent", "Forage", "Deputy",
    "Figment", "Anomaly", "Luminal", "Situation", "Contagious", "Explorer", "Bertha", "Ouster", "Parser", "Convene", "Corgi", "Bullish",
    "MITS", "CMAS", "EPTA", "PROS", "ESTS", "DIAM", "LMTD", "JATE", "COGS",
    // A full legal name with another ending, however it is written, or only a trading name.
    "Harvey L.L.P.", "Harvey (Ltd)", "Harvey L.T.D", "Harvey CIC", "Harvey LLC", "Harvey GmbH", "Griffin Inc", "Via LLC", "Sonar GmbH",
    "Smith Foods t/a Harvey", "Harvey Ltd trading as Harvey"]) assert.equal(foundAs(company), null, company);
  assert.equal(foundAs("Apple Inc."), "Apple Europe");
  assert.equal(foundAs("Epic Games"), "Epic Games UK");
  assert.equal(foundAs("Royal Mail"), "Royal Mail Group");
});

test("the rule needs a UK arm and a name that nobody else uses", () => {
  const find = (company, ...names) => createSponsorMatcher(names.sort())(company);
  assert.deepEqual(find("Zorbly", "zorbly uk"), { legalName: "Zorbly UK" });
  assert.equal(find("Zorbly", "zorbly uk", "zorbly bakery"), null);
  assert.equal(find("Zorbly", "zorbly uk", "little zorbly"), null);
  assert.equal(find("Zorbly", "zorbly technologies"), null);
  assert.equal(find("Zorbly", "zorbly group"), null);
  assert.deepEqual(find("Zorbly Quill", "zorbly quill uk"), { legalName: "Zorbly Quill UK" });
  assert.equal(find("Zorbly Quill", "zorbly quill group"), null);
  assert.equal(find("Zorbly Quill", "zorbly quill uk", "zorbly quill cafe"), null);
  // Four letters are often initials, and an ordinary word is often another firm's name.
  assert.equal(find("Zorb", "zorb uk"), null);
  assert.equal(find("Locality", "locality uk"), null);
  assert.equal(find("Zo", "zo uk"), null);
  assert.equal(find("Ramp", "the ramp"), null);
  // Common words need more proof than one similar name.
  assert.equal(find("Clean Food", "clean food uk", ...Array.from({ length: 30 }, (_, i) => `clean ${i}`), ...Array.from({ length: 30 }, (_, i) => `food ${i}`)), null);
  // An alias whose legal name has left the register stops matching.
  assert.deepEqual(find("Tide", "tide energy", "tide platform"), { legalName: "Tide Platform" });
  assert.equal(find("Tide", "tide energy"), null);
});

test("every hand-checked name is in our copy of the register, which is sorted", () => {
  const names = new Set(committed);
  // If one fails after a refresh by hand, that company has left the register: remove its line.
  assert.deepEqual([...sponsorAliases.values()].filter((legal) => !names.has(legal)), []);
  assert.deepEqual([...sponsorAliases.keys()].filter((name) => names.has(name)), []);
  assert.ok(committed.every((name, i) => !i || committed[i - 1] < name));
});

test("a long company name costs no time", () => {
  registerNote("Google");
  for (const part of [" ", "-", "(", ")", ".", "a ", "(a) ", "trading ", "t ", "the "]) {
    const ms = bestOfThree(() => {
      registerNote("x" + part.repeat(19000) + "x");
      registerNote("x" + part.repeat(19000) + "(x)");
    });
    assert.ok(ms < 200, JSON.stringify(part));
  }
});

test("an unnamed advert gives no negative register verdict", async () => {
  const {advertSponsorNote} = await import("../src/lib/sponsorRegister.ts");
  for (const status of ["time_limited","needs_sponsorship"])
    assert.equal(advertSponsorNote("",status),"The employer is not named. We cannot check the sponsor register.");
  assert.equal(advertSponsorNote("","full"),null);
});

test("a board address never overrides the advert name for the sponsor check",async()=>{
  const {advertEmployer}=await import("../src/lib/advertEmployer.ts");
  const {boardDisplayName}=await import("../src/lib/importJob/parse.ts");
  for(const [slug,name] of [["starlingbank","Starling Bank"],["fundingcircle","Funding Circle"],["octoenergy","Octopus Energy"]]){
    const fallback=boardDisplayName(slug), text="Engineer at Elm\nJoin "+name;
    const picked=advertEmployer(fallback,name,text,"Engineer",true);
    assert.equal(picked,name);
    assert.equal(sponsorNote(picked,"needs_sponsorship"),sponsorNote(name,"needs_sponsorship"));
    assert.equal(advertEmployer(fallback,"Not disclosed",text,"Engineer",true),fallback);
    assert.equal(advertEmployer("Oak",name,text,"Engineer",false),"Oak");
  }
});
