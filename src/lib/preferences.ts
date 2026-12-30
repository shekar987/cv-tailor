import { firstDates, type FirstDates } from "./preferenceWrites.ts";
// Document preferences — per-user switches for how the CV document renders.
// Stored in user_settings.preferences (migration 20260918120000); the pages
// hold them and apply them client-side, so the download routes never need to
// know: they render whatever profile they are handed.
//
// includeRightToWorkOnCv, default false. A CV reviewer who sees immigration
// status before reading any experience screens on it; the application form
// asks the same question in a better context. So the Right to Work section
// is left off the document by default, its wording is offered as a
// copy-to-clipboard block for forms, and the cover letter pipeline (which
// reads the master CV text) is unchanged. The switch exists for the rare
// posting that asks for it on the document itself.
//
// onePageCv, default false: the CV's length target. Two pages is the
// default — the tailored CV keeps the master CV's content and lib/onePage
// fits it to two pages (restoring left-out master bullets when there is
// room). One page is opt-in: lib/onePage trims by relevance to fit. Until
// 25 Sep one page was forced for anyone whose eligibility answer said under
// three years; the owner found it cut too much of the master CV.
//
// projectLinks: the GitHub and live-site addresses the user set per project
// on /customize (lib/projectLinks — keyed by projectKey, bounded there). The
// pages attach them to every project the document renders, pool selections
// included; a project with no entry shows what its CV text gives.
//
// Since 30 Sep the Right to Work section, when on the document, and the
// copy block for forms are the Eligibility statement (lib/rightToWorkText),
// never the CV's own lines: Eligibility is the one source of that wording.
//
// Imports only ./projectLinks.ts and ./rightToWorkText.ts (both
// import-free), so it runs in the browser and under node:test.

import { normalizeProjectLinks, type SavedProjectLinks } from "./projectLinks.ts";
import { rightToWorkStatement, type RtwFacts } from "./rightToWorkText.ts";
import { normalizeFormatStyle, type FormatStyleId } from "./formatStyles/ids.ts";
import { normalizeRetiredClaims, type RetiredClaim } from "./retiredClaims.ts";
import { DEFAULT_POOL_SETTINGS, normalizePoolCards, normalizePoolSettings, type PoolCard, type PoolSettings } from "./projectPool.ts";
import { type TailoringEngine } from "./tailorJobs.ts";

// formatStyle (16 Oct 2026): the document's format style, UKJI (the default,
// the shape the app always produced) or CareerSet (lib/formatStyles). The
// saved default; /app may override it per run. Anything but "careerset"
// reads as UKJI. For now only the owner's account sees the choice (the
// tailor route runs UKJI for every other account whatever is stored).

// cvLength: "two" is the default and the owner's rule (7 Oct 2026: the
// tailored CV is strictly two pages, filled from the master CV); "one" is the
// user's own opt-in trim. "auto" (30 Sep: one page under EARLY_CAREER_YEARS
// stated years or on a graduate scheme) was the default nobody chose and now
// reads as "two" — it is kept in the type only so a stored value normalises.
// The old boolean `onePageCv` is kept as the derived "one".
export type CvLength = "auto" | "one" | "two";
export const EARLY_CAREER_YEARS = 3;

export type Preferences = FirstDates & {
  jobOrder?: "near" | "remote" | "anywhere";
  agentPaused?: boolean;
  agentDailySubmitCap?: number;
  version: 1;
  includeRightToWorkOnCv: boolean;
  onePageCv: boolean;
  cvLength: CvLength;
  projectLinks: SavedProjectLinks;
  formatStyle: FormatStyleId;
  // Wording this user's CV must never carry (lib/retiredClaims).
  retiredClaims: RetiredClaim[];
  // The project pool as cards, how many go on a CV and in what order (lib/projectPool),
  // and the free text they were read from, to look back at. They live here, not on the
  // master CV's row, so replacing the CV cannot touch them.
  projectCards: PoolCard[];
  projectPoolSettings: PoolSettings;
  poolTextBeforeCards: string;
  // Which engine tailors this account's CVs (Chunk TL-1, Local Tailor).
  // "premium" (the default) is the existing paid pipeline; "local" sends the
  // work to the free open-weight model on the user's own PC via the queue.
  // The default stays "premium" until TL-16.
  tailoringEngine: TailoringEngine;
  // FT-9: opt-out flag for the browser AI polish button (WebGPU, desktop only).
  // undefined / true = shown when WebGPU is available; false = hidden.
  useLaptopAi?: boolean;
};

const MAX_OLD_POOL_TEXT = 15_000;

export const DEFAULT_PREFERENCES: Preferences = { version: 1, includeRightToWorkOnCv: false, onePageCv: false, cvLength: "two", projectLinks: {}, formatStyle: "ukji", retiredClaims: [], projectCards: [], projectPoolSettings: DEFAULT_POOL_SETTINGS, poolTextBeforeCards: "", tailoringEngine: "premium" };

export function normalizePreferences(v: unknown): Preferences {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const cvLength: CvLength = o.cvLength === "one" ? "one" : o.cvLength === "two" || o.cvLength === "auto" ? "two" : o.onePageCv === true ? "one" : "two";
  return {
    version: 1,
    ...firstDates(o),
    ...(o.jobOrder==="near" || o.jobOrder==="remote" || o.jobOrder==="anywhere" ? {jobOrder:o.jobOrder} : {}),
    ...(typeof o.agentPaused === "boolean" ? { agentPaused: o.agentPaused } : {}),
    ...(typeof o.agentDailySubmitCap === "number" && Number.isInteger(o.agentDailySubmitCap) &&
      o.agentDailySubmitCap >= 1 && o.agentDailySubmitCap <= 10 ? { agentDailySubmitCap: o.agentDailySubmitCap } : {}),
    includeRightToWorkOnCv: o.includeRightToWorkOnCv === true,
    onePageCv: cvLength === "one",
    cvLength,
    projectLinks: normalizeProjectLinks(o.projectLinks),
    formatStyle: normalizeFormatStyle(o.formatStyle),
    retiredClaims: normalizeRetiredClaims(o.retiredClaims),
    projectCards: normalizePoolCards(o.projectCards),
    projectPoolSettings: normalizePoolSettings(o.projectPoolSettings),
    poolTextBeforeCards: typeof o.poolTextBeforeCards === "string" ? o.poolTextBeforeCards.slice(0, MAX_OLD_POOL_TEXT) : "",
    tailoringEngine: o.tailoringEngine === "local" ? "local" : "premium",
    ...(typeof o.useLaptopAi === "boolean" ? { useLaptopAi: o.useLaptopAi } : {}),
  };
}

// The page count the downloads lay the CV out to: one when the user chose
// it, two otherwise. Both /app and the tailor route resolve it here. (The
// ctx argument stays for the callers; nothing in it changes the answer now.)
export function pageTargetFor(prefs: Pick<Preferences, "cvLength">, ctx: { yearsExperience?: number | null; graduate?: boolean }): 1 | 2 {
  void ctx;
  return prefs.cvLength === "one" ? 1 : 2;
}
// With nothing known about the candidate: the choice, else two.
export function pageTarget(prefs: Preferences): 1 | 2 {
  return pageTargetFor(prefs, {});
}

// The profile the CV document renders with: identical to the stored profile
// except for Right to Work — dropped unless the switch is on, and when it is
// on, the Eligibility statement's lines (never the CV's own wording; nothing
// when the answer is not set). Every renderer (preview, .docx, PDF, the
// Applied snapshot) reads this one derivation, so the section can never
// appear in one output and not another.
export function profileForDocument<T extends { rightToWork?: string[] } | null | undefined>(profile: T, prefs: Preferences, eligibility?: RtwFacts | null): T {
  if (!profile) return profile;
  const own = Array.isArray(profile.rightToWork) ? profile.rightToWork : [];
  if (prefs.includeRightToWorkOnCv) {
    const lines = rightToWorkForForms(eligibility).split("\n").filter(Boolean);
    if (lines.length > 0) return { ...profile, rightToWork: lines };
  }
  return own.length === 0 ? profile : { ...profile, rightToWork: [] };
}

// The wording offered for application forms: the Eligibility statement, one
// sentence per line; empty until the user has answered.
export function rightToWorkForForms(eligibility: RtwFacts | null | undefined): string {
  return eligibility ? rightToWorkStatement(eligibility).formBlock : "";
}
