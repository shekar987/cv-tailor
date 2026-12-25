// Unit tests for document preferences (Right to Work off the CV by default). node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePreferences, profileForDocument, rightToWorkForForms, pageTarget, pageTargetFor, EARLY_CAREER_YEARS, DEFAULT_PREFERENCES } from "../src/lib/preferences.ts";

const profile = { name: "Jane", rightToWork: ["Full right to work in the UK", "No sponsorship required"], certifications: ["AWS"] };
const ON = { version: 1 as const, includeRightToWorkOnCv: true, onePageCv: false, cvLength: "auto" as const, projectLinks: {}, formatStyle: "ukji" as const, retiredClaims: [], projectCards: [], projectPoolSettings: { count: "auto" as const, order: "relevance" as const }, poolTextBeforeCards: "", tailoringEngine: "premium" as const };
const ELIG = { rightToWork: { status: "full" as const, countries: ["UK"], permissionEnds: null }, availability: { status: "now" as const, from: null }, canWorkFullTime: "yes" as const };
const UNSET = { rightToWork: { status: "unknown" as const, countries: [], permissionEnds: null }, availability: { status: "unknown" as const, from: null }, canWorkFullTime: "unknown" as const };

test("normalizePreferences: anything but an explicit true is off", () => {
  assert.deepEqual(normalizePreferences(null), DEFAULT_PREFERENCES);
  assert.deepEqual(normalizePreferences({}), DEFAULT_PREFERENCES);
  assert.deepEqual(normalizePreferences({ includeRightToWorkOnCv: "yes" }), DEFAULT_PREFERENCES);
  assert.deepEqual(normalizePreferences([true]), DEFAULT_PREFERENCES);
  assert.equal(normalizePreferences({ includeRightToWorkOnCv: true }).includeRightToWorkOnCv, true);
});

test("profileForDocument: Right to Work is dropped by default and kept only when switched on", () => {
  const off = profileForDocument(profile, DEFAULT_PREFERENCES);
  assert.deepEqual(off.rightToWork, []);
  assert.deepEqual(off.certifications, ["AWS"], "nothing else changes");
  assert.notEqual(off, profile, "a copy, never a mutation");
  assert.deepEqual(profile.rightToWork.length, 2);
  // On the document: the Eligibility statement, never the CV's lines; and
  // nothing at all until the answer is given (30 Sep: one source of truth).
  assert.deepEqual(profileForDocument(profile, ON, ELIG).rightToWork, [
    "I have the permanent right to work in the UK and will not require visa sponsorship.",
    "I am available to start immediately and can work full time.",
  ]);
  assert.deepEqual(profileForDocument(profile, ON, UNSET).rightToWork, [], "switch on, no answer: the CV's wording is not a source");
  assert.deepEqual(profileForDocument(profile, ON).rightToWork, []);
  assert.deepEqual(profileForDocument(profile, DEFAULT_PREFERENCES, ELIG).rightToWork, [], "off the document stays off");
  assert.equal(profileForDocument(null, DEFAULT_PREFERENCES), null);
  const none = { name: "Jane", rightToWork: [] };
  assert.equal(profileForDocument(none, DEFAULT_PREFERENCES), none, "no work when there is nothing to drop");
});

test("CV length: two pages unless one page is explicitly chosen (7 Oct: 'auto' reads as two)", () => {
  assert.equal(DEFAULT_PREFERENCES.onePageCv, false);
  assert.equal(DEFAULT_PREFERENCES.cvLength, "two");
  assert.equal(pageTarget(DEFAULT_PREFERENCES), 2, "nothing known about the candidate: two");
  assert.equal(normalizePreferences({ onePageCv: "yes" }).onePageCv, false);
  assert.equal(normalizePreferences({ onePageCv: true }).onePageCv, true);
  assert.equal(normalizePreferences({ onePageCv: true }).cvLength, "one", "the old boolean reads as the one-page choice");
  assert.equal(normalizePreferences({ onePageCv: false }).cvLength, "two", "a stored false was never a choice");
  assert.equal(normalizePreferences({ cvLength: "two", onePageCv: true }).cvLength, "two", "the new field wins");
  assert.equal(normalizePreferences({ cvLength: "two" }).onePageCv, false);
  assert.equal(normalizePreferences({ cvLength: "big" }).cvLength, "two");
  assert.equal(normalizePreferences({ cvLength: "auto" }).cvLength, "two", "the old automatic setting is two pages now");
  assert.equal(pageTarget(normalizePreferences({ onePageCv: true })), 1);
  // Two pages whatever the years or the posting; one page only by choice.
  const two = normalizePreferences({});
  assert.equal(pageTargetFor(two, { yearsExperience: 2 }), 2);
  assert.equal(pageTargetFor(two, { yearsExperience: EARLY_CAREER_YEARS }), 2);
  assert.equal(pageTargetFor(two, { yearsExperience: null }), 2);
  assert.equal(pageTargetFor(two, { yearsExperience: 1, graduate: true }), 2, "a graduate scheme is two pages too");
  assert.equal(pageTargetFor(normalizePreferences({ cvLength: "one" }), { yearsExperience: 10 }), 1);
  // The two switches are independent.
  assert.deepEqual(normalizePreferences({ includeRightToWorkOnCv: true, onePageCv: true }), { version: 1, includeRightToWorkOnCv: true, onePageCv: true, cvLength: "one", projectLinks: {}, formatStyle: "ukji", retiredClaims: [], projectCards: [], projectPoolSettings: { count: "auto", order: "relevance" }, poolTextBeforeCards: "", tailoringEngine: "premium" });
});

test("rightToWorkForForms is the Eligibility statement, one sentence per line, empty until answered", () => {
  assert.equal(rightToWorkForForms(ELIG), "I have the permanent right to work in the UK and will not require visa sponsorship.\nI am available to start immediately and can work full time.");
  assert.equal(rightToWorkForForms(UNSET), "");
  assert.equal(rightToWorkForForms(null), "");
});

test("tailoringEngine (Chunk TL-1): default premium, only an explicit 'local' switches it", () => {
  assert.equal(DEFAULT_PREFERENCES.tailoringEngine, "premium");
  assert.equal(normalizePreferences({}).tailoringEngine, "premium");
  assert.equal(normalizePreferences({ tailoringEngine: "local" }).tailoringEngine, "local");
  assert.equal(normalizePreferences({ tailoringEngine: "something" }).tailoringEngine, "premium");
  assert.equal(normalizePreferences({ tailoringEngine: true }).tailoringEngine, "premium");
});

test("projectLinks: saved per project, cleaned and bounded (lib/projectLinks)", () => {
  const p = normalizePreferences({ projectLinks: { CampaignPulse: { github: "github.com/me/cp", live: "javascript:alert(1)" } } });
  assert.deepEqual(p.projectLinks, { campaignpulse: { github: "https://github.com/me/cp", live: "" } });
  assert.deepEqual(normalizePreferences({ projectLinks: "x" }).projectLinks, {});
  assert.deepEqual(DEFAULT_PREFERENCES.projectLinks, {});
});

const dates = {
  first_verdict_at:"2026-12-21T10:00:00.000Z",
  first_tailored_at:"2026-12-21T10:05:00.000Z",
  first_download_at:"2026-12-21T10:06:00.000Z",
};

test("normalisation preserves all three dates and drops non-date values",()=>{
  assert.deepEqual(normalizePreferences(dates),{...DEFAULT_PREFERENCES,...dates});
  assert.deepEqual(normalizePreferences({first_download_at:"job text"}),DEFAULT_PREFERENCES);
});

function settingsFixture() {
  let state: {preferences:Record<string,unknown>;updated_at:string} | null=null;
  const db = {from(table:string) {
    assert.equal(table,"user_settings");
    let version="",owner="",write:NonNullable<typeof state> | undefined;
    return {
      eq(name:string,value:string){if(name==="user_id")owner=value;else if(name==="updated_at")version=value;return this;},
      select(){return this;},
      insert(row:NonNullable<typeof state> & {user_id:string}){
        assert.equal(row.user_id,"oak");
        if(state)return {error:{code:"23505"}};
        state=row;
        return {error:null};
      },
      update(row:NonNullable<typeof state>){write=row;return this;},
      maybeSingle(){
        assert.equal(owner,"oak");
        if(write) {
          if(version!==state?.updated_at)return {data:null,error:null};
          state=write;
        }
        return {data:state,error:null};
      },
    };
  }};
  return {db:db as never, prefs:()=>state?.preferences};
}

test("concurrent first dates are set once and preference patches keep unrelated keys",async()=>{
  const {recordFirst,patchPreferences} = await import("../src/lib/preferenceWrites.ts");
  const {db,prefs} = settingsFixture();
  const other={agentPaused:true,customFutureSetting:{enabled:true},projectCards:[{name:"Oak"}]};
  await patchPreferences(db,"oak",other);
  await Promise.all((Object.keys(dates) as (keyof typeof dates)[]).map(key=>recordFirst(db,"oak",key,dates[key])));
  await recordFirst(db,"oak","first_verdict_at","2026-12-24T00:00:00.000Z");
  await patchPreferences(db,"oak",{cvLength:"one",first_verdict_at:null});
  assert.deepEqual(prefs(),{...other,...dates,cvLength:"one"});
});

test("first use can create settings and ignores a storage failure",async()=>{
  const {recordFirst} = await import("../src/lib/preferenceWrites.ts");
  const {db,prefs} = settingsFixture();
  await recordFirst(db,"oak","first_download_at",dates.first_download_at);
  assert.deepEqual(prefs(),{first_download_at:dates.first_download_at});
  await recordFirst({from(){throw Error("offline")}} as never,"oak","first_verdict_at",dates.first_verdict_at);
});

test("account export includes the signed-in user's first CV dates",async t=>{
  const supabase={from(name:string){
    return {
      select(columns:string){if(name==="user_settings")assert.match(columns,/preferences/);return this;},
      eq(_:string,id:string){assert.equal(id,"oak");return this;},order(){return this;},
      limit(){return {data:name==="user_settings"?[{preferences:dates}]:[],error:null};},
      range(){return {data:[],error:null};},
    };
  }};
  t.mock.module(new URL("../src/lib/routeAuth.ts",import.meta.url).href,{namedExports:{
    signedIn:async()=>({userId:"oak",email:"oak@example.org",supabase}),unauthorized:()=>new Response(null,{status:401}),
  }});
  const {GET}=await import("../src/app/api/account/export/route.ts");
  const response=await GET();
  assert.deepEqual((await response.json()).settings.rows[0].preferences,dates);
});
