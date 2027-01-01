"use client";
import { realValue, advertEmployer } from "@/lib/advertEmployer";
import { useState, useEffect, useMemo, useRef } from "react";
import { readMasterCV, readProfile, getUserSettings, importFromLocalStorageIfNeeded, saveClaims, type Profile } from "@/lib/cvStore";
import { checkOutcome } from "./Checking";
import { checkForm, formGates } from "@/lib/formCheck";
import { jdQuality, summarizeGates, type Eligibility, type GateVerdict, type GateRead, type GatesSummary } from "@/lib/knockouts";
import { initialWorkspace, isJobLink, jobForPrefill, rememberPendingJob, setupRoute } from "@/lib/startRouting";
import { normalizeProfile } from "@/lib/profile";
import { companyNamesMatch } from "@/lib/companyMatch";
import { findDuplicateApplication, sendConfirmReasons } from "@/lib/tracker";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type CvPreviewHandle } from "../CvPreview";

import { triageJd, buildTriageProfile } from "@/lib/triage/jdTriage";
import { type CoverLetterPreviewHandle } from "../CoverLetterPreview";
import { type TailorGameStatus } from "../TailorGamePopup";

import { gameForTailorCount, nextTailorCount } from "@/lib/games/pick";
import type { GameKind } from "@/lib/games/core";
import { exampleLine, tailoredSectionsText, type AtsMatchResult } from "@/lib/atsMatch";
import { coveredByTool, matchCoverage } from "@/lib/coverage";
import { checkContact, contactBlockMessage } from "@/lib/contactCheck";
import { factGuardNotices, normalizeFactGuard, type FactGuardReport } from "@/lib/factGuard";
import { confirmSkill, jobTerms, supported } from "@/lib/tailorSupport";
import { cvFingerprint, skillKey, normalizeClaims, checkClaims, seedClaimsFromCv, type ClaimsRegistry, type ClaimCheck } from "@/lib/claims";
import { qualityReport, type QualityReport } from "@/lib/quality";
import { type RepairChange, type LeftOutClaim } from "@/lib/claimRepair";
import { CLAIMS_CHECK_FAILED, claimsDownloadHeld } from "@/lib/claimsHold";
import { buildEvidenceMap, graftRules, type EvidenceMap, type EvidenceItem } from "@/lib/evidenceMap";
import { coreGapBanner, normalizeGapCheck, type GapCheck } from "@/lib/gapCheck";
import { checkCompanyRules, mergeCompanyHits, normalizeRule, type CompanyRule } from "@/lib/companyRules";
import { companyWindow, type CompanyWindow, type LoggedRow } from "@/lib/applicationLog";
import type { TriageHit } from "@/lib/triage/jdTriage";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";
import type { SupportReport } from "@/lib/supportCheck";
import type { RightToWorkReport } from "@/lib/rightToWorkText";
import type { HeaderLock, ChronologyReport } from "@/lib/bulletIds";
import { normalizeVariants, pickVariant, type VariantsConfig, type LeadSkillDrop } from "@/lib/variants";
import { normalizePreferences, profileForDocument, pageTargetFor, DEFAULT_PREFERENCES, type Preferences } from "@/lib/preferences";
import { normalizeFormatStyle, SKILLS_SHAPE, STYLE_RULES, FORMAT_STYLE_LABELS, type FormatStyleId } from "@/lib/formatStyles/ids";
import { checkStyle, type StyleCheckItem } from "@/lib/styleCheck";
import type { MasterCvNote } from "@/lib/stylePass";
import { coveredOption, advertTools, notYetTools, rememberNotYet, toolQuestions } from "@/lib/advertTools";
import { documentLocation } from "@/lib/documentLocation";
import { projectOrder } from "@/lib/dutyRank";
import { downloadEvidence } from "@/lib/advertAsks";
import { attachProjectLinks, linksForProject, projectKey } from "@/lib/projectLinks";
import { projectLabels, withProjectLabels } from "@/lib/projectLabels";
import PoolRunLine from "./PoolRunLine";
import { cardsToPoolText, poolCardLinks, resolveCount, type PoolSettings } from "@/lib/projectPool";
import { parseMasterExperience } from "@/lib/bulletIds";
import { type ProjectUsed } from "./ProjectsUsed";
import { documentProjects, finishWording, editWording, mergeReports, applyRetiredToProfile, findRetired, retiredBlockMessage, type RetiredReport, type RetiredLocation } from "@/lib/retiredClaims";
import type { SkillLinesFix } from "@/lib/formatRules";
import type { SeniorityFit } from "@/lib/seniority";
import { isGraduateScheme, graduateSectionOrder } from "@/lib/graduateMode";
import type { BulletChanges, RoleChanges } from "@/lib/bulletIds";

import { practiceQuestionsForResult, type FreeQuestion } from "@/lib/freePractice";

import { postingAgeDays } from "@/lib/postingAge";
import { checkDraft } from "@/lib/savedDraft";
import { placeOriginals } from "@/lib/placedBullets";
import { loadWorkspace, saveWorkspace } from "@/lib/workspace";
import { writeJustSaved } from "@/lib/justSaved";
import { scoreChange, scoreCardCopy, splitMisses } from "@/lib/scoreChange";
import { describeRouting } from "@/lib/routingText";
import { salaryFromJd, buildAppliedNotes, localIsoDate, addDays } from "@/lib/applicationSnapshot";
import { bandFor, parseCoverage, combineWithFit, reconcileAtsScore, type VisibilityBand, type CombinedVerdict } from "@/lib/visibilityVerdict";
import { MAX_JD_CHARS, JD_TOO_LONG, MAX_APPLIED_NOTES_CHARS } from "@/lib/limits";
import { letterIsComplete, withReason } from "@/lib/letterReady";
import { SOURCE_LABELS, type JobSource } from "@/lib/importJob/parse";
import { getUsage, type Usage } from "@/lib/usage";

import { takeOmissions } from "@/lib/startNotice";
import { useConfirm } from "@/components/ConfirmDialog";

import { formatDate } from "@/lib/formatDate";

import type { PolishResult } from "@/lib/browserAi/polish";

// Server strings for the unlimited-account provider override (tailor route Path A)
type TailorProvider = "anthropic" | "gemini" | "openrouter";
const PROVIDER_LABELS: Record<TailorProvider, string> = {
  anthropic: "Claude",
  gemini: "Gemini",
  openrouter: "OpenRouter",
};

// errorTypes that render their own dedicated notice block below the JD card.
// The plain inline error is suppressed for these so the message isn't shown
// twice. Kept as ONE list because it was previously duplicated across two
// conditions, which meant adding an errorType silently double-rendered it.
const ERROR_TYPES_WITH_OWN_NOTICE = new Set([
  "contact_invalid",
  "user_limit",
  "provider_limit",
  "claude_limit_reached",
  "needs_keys",
  "needs_openrouter_key",
  "user_key_limit",
  "key_decrypt_failed",
  "provider_credit",
]);

function hasOwnNotice(errorType: string | null): boolean {
  return errorType !== null && ERROR_TYPES_WITH_OWN_NOTICE.has(errorType);
}

type Result = {
  previewStudies?: Pick<Profile,"education"|"certifications">;
  manualFacts?: string[];
  confirmedFacts?: string[];
  /** The main CV this was made from (lib/claims cvFingerprint), to know later whether it was edited. */
  madeFrom?: string;
  provider?: string; // echoed back for unlimited accounts only
  summary?: string;
  keywordUsage?: string;
  skills?: string;
  experience?: string;
  projects?: any;
  profileOrder?: number[];
  workplace?: string;
  coverLetter?: string;
  whyCompany?: string;
  // Step 1's JD analysis, echoed back by /api/tailor. Only the fields the
  // client reads are typed here.
  analysis?: {
    company_name?: string;
    role_title?: string;
    // The role's terms; the Applied snapshot is scored against them server-side.
    top_15_ats_keywords?: string[];
    required_skills?: string[];
  };
  // lib/visibilityVerdict's VisibilityScore: every figure and the verdict are
  // computed server-side from the keyword match; only the annotations and the
  // edits (`recommendations`) are the model's.
  atsScore?: {
    band?: VisibilityBand;
    verdict?: string;
    keyword_coverage?: string;
    required_skill_coverage?: string;
    required_misses?: string[];
    hits?: string[];
    misses?: string[];
    recommendations?: string[];
    // Suggestions the master CV can't back (lib/suggestionCheck): the term, never a line to paste.
    needs_evidence?: { term: string | null; note: string }[];
  };
  // The pre-check's gap read (lib/gapCheck), kept with the run so the Missing
  // list can say which terms are a rename and which are a core gap.
  gapCheck?: GapCheck | null;
  // Pool mode (Advanced customization): the 2 projects the pipeline selected
  // from the user's project pool. Present only when a pool was sent; the
  // display profile derives its projects from this instead of the master CV's.
  selectedProjects?: { name?: string; date?: string; tech?: string; bullets?: string[] }[];
  // Which cards the run used and why, and what the page fit had to say (lib/projectPool).
  projectsUsed?: ProjectUsed[];
  poolFit?: { message: string | null; pinWarning: string | null; count: number; techLeftOut?: string[] };
  // Attached client-side on a JD run: the eligibility-gate read the pre-check
  // gave this job, kept with the result (and its workspace copy) so the
  // Applied row can store it after the gate state is cleared.
  gatesSummary?: GatesSummary;
  // The server's deterministic claim check of this exact output (lib/claims).
  claimCheck?: ClaimCheck;
  // Invented figures and tools the tailor removed before the preview. Empty when nothing was removed.
  claimsLeftOut?: LeftOutClaim[];
  // The final repair threw, or it finished with a check that still blocks.
  claimsCheckFailed?: boolean;
  // Attached client-side: the positioning variant this run was made with.
  variantName?: string;
  variantReason?: string;
  // What the server's hard formatting rules dropped from this run
  // (lib/formatRules): tools cut from the Technical Tools line, sentences
  // cut from the summary. Null entries mean the rule had nothing to do.
  formatFixes?: {
    // The style pass (lib/stylePass, CareerSet): bold, highlight prefixes and
    // trailing full stops removed, banned words swapped or dropped.
    style?: { debolded: number; highlightsStripped: number; fullStopsStripped: number; swapped: { where: string; from: string; to: string; bullet: string }[] } | null;
    // dropStrayLines() (lib/skillsLines, grouped blocks): commentary the model
    // wrote under the skills labels, dropped.
    strayLines?: string[] | null;
    tools?: { kept: string[]; dropped: string[] } | null;
    summary?: { sentences: number; kept: number; words?: number } | null;
    // Technical Tools the master CV never names, and Functional
    // Competencies naming a work context it never shows — dropped.
    unsupportedTools?: string[] | null;
    competencies?: string[] | null;
    // Tools the posting asks for that the master CV's own list names, put
    // back on the Technical Tools line.
    restoredTools?: string[] | null;
    // The two skills lines kept apart (lib/formatRules separateSkillLines).
    skillLines?: SkillLinesFix | null;
    // A skills line written twice; the later copy dropped.
    duplicateLines?: string[] | null;
    // A tool that never holds a lead slot (GitHub Actions), moved or dropped.
    leadTools?: { moved: string[]; dropped: string[] } | null;
    // "…, applying for the X role" taken out of the summary (lib/roleTitle stripAppliedFor).
    appliedFor?: string[] | null;
    // The British-English pass: how many words, and examples.
    spelling?: { count: number; examples: string[] } | null;
    // The real page count: bullets dropped to bring the built PDF inside the target.
    pageOverflow?: { target: 1 | 2; pagesBefore: number; pagesAfter: number; dropped: { where: "experience" | "projects"; owner: string; bullet: string }[]; fits: boolean } | null;
  };
  // Requirement → evidence for this posting, and what the sentence-by-
  // sentence check of the summary and letter against the master CV changed.
  evidence?: EvidenceMap;
  supportCheck?: SupportReport | null;
  // Visa / sponsorship sentences the server removed from the CV text and the
  // letter because Right to Work is off the document (lib/rightToWorkText).
  rtwStripped?: { cv: string[]; letter: string[] };
  // The letter's shape (lib/letterLint): what was removed, and whether an
  // essential gap the CV has is stated in the letter.
  letterCheck?: {
    unsupported: string[];
    rewritten: boolean;
    dropped: number;
    lint?: { secondPerson: string[]; restatedJd: string[] };
    honestGap?: { expected: boolean; stated: boolean; gaps: string[] };
    pageFit?: { target: 1; pagesBefore: number; pagesAfter: number; removed: string[]; fits: boolean };
    // CareerSet (lib/letterStyle): the interest line's fate and the numbered points that stand.
    interestLine?: { status: "kept" | "removed" | "missing"; line: string | null };
    points?: { found: number; expected: number; bareRemoved: number; renumbered: boolean };
  } | null;
  // What the route did with the letter's right-to-work and availability
  // sentences: the Eligibility statement placed, a model sentence replaced
  // by the Eligibility answer or removed, and the answers still to give.
  rightToWork?: RightToWorkReport | null;
  // The header line under the name for this run (lib/headline); replaces the
  // extracted tagline in the display profile when present.
  headline?: string;
  // The format style this run was made with (lib/formatStyles): UKJI or
  // CareerSet. The preview and both downloads draw the contact line by it.
  formatStyle?: string;
  // The style's own format check and the notes only the master CV can answer
  // (lib/styleCheck, lib/stylePass) — a style that has them (CareerSet).
  styleCheck?: StyleCheckItem[] | null;
  masterCvNotes?: MasterCvNote[];
  // lib/factGuard: degree labels fixed, tools dropped, JD phrases in the summary.
  factGuard?: FactGuardReport;
  // lib/retiredClaims: what the user's list changed, and what it could not fix, plus where
  // each change acted (JH-4), for the located "Removed because you asked us never to say it" line.
  retiredClaims?: RetiredReport & { remaining: string[]; locations?: RetiredLocation[] };
  // "Changes vs master CV" (lib/bulletIds): the finished bullets against the
  // master's own — kept, edited (which words), reverted, dropped, new.
  bulletChanges?: { protocol: boolean; headers?: HeaderLock | null; chronology?: ChronologyReport | null; experience: BulletChanges | null; projects: RoleChanges[] };
  // The variant's lead skills the run could not use (lib/variants): only
  // production-level registry skills lead.
  variantLeadSkills?: { kept: string[]; dropped: LeadSkillDrop[] } | null;
  // The polish retries were skipped to fit the time limit (OpenRouter runs).
  fastMode?: boolean;
  // The run was retried on an OpenRouter key because the shared Claude
  // account could not serve it (lib/fallbackRoute).
  fallback?: { from: string; to: "openrouter"; source: "own_key" | "env_key"; reason: "provider_credit" | "provider_limit" } | null;
  // Page fit (lib/onePage): two pages by default — master bullets restored to
  // fill them, or the least relevant left out when it ran past two; one page
  // when the user chose it. What changed, and whether it now fits.
  pageFit?: {
    target: 1 | 2;
    fits: boolean;
    pagesBefore: number;
    pagesAfter: number;
    leftOut: { summary: string[]; tools: string[]; experience: { role: string; bullet: string }[]; projects: { project: string; bullet: string }[] };
    restored: { section: string; bullet: string }[];
  } | null;
  // Smart Match (FT-1/FT-2): no AI call, no credit spent.
  isFreeMatch?: boolean;
  // Bullet IDs (R1.1 …) from the smart match, used to build the free letter.
  evidenceIds?: string[];
  // TL-4: must-have terms the CV has no evidence for.
  gaps?: string[];
  // TL-4: requirement → first 60 chars of the bullet that covers it.
  coveredBy?: Record<string, string>;
};

// Said wherever a claims block holds Download or Applied shut: the way out
// is an edit, re-checked in the browser — never another paid tailor.
// The employer name Step 1 read off the JD, for the relevance bolt-on check.
function companyOf(analysis: unknown): string | undefined {
  const a = analysis as { company_name?: unknown } | null | undefined;
  return typeof a?.company_name === "string" ? a.company_name : undefined;
}
function roleTitleOf(analysis: unknown): string | undefined {
  const a = analysis as { role_title?: unknown } | null | undefined;
  return typeof a?.role_title === "string" ? a.role_title : undefined;
}

// What /api/analyze returns beside the keyword pre-check.
type GateExtras = {
  sponsorNote?: string | null;
  required: AtsMatchResult | null;
  knockouts: { profileSet: boolean; verdicts: GateVerdict[]; read: { read: GateRead; reason: string } } | null;
  duplicateOf: { id: string; company_name: string; role: string; date_applied: string }[] | null;
  // Live applications to this company in the last 90 days, matched on the whole
  // name (Wise is not Wise Owl Consulting). Warns at one, and the tracker
  // refuses a third. same_role is the same company and role inside 90 days.
  companyWindow: CompanyWindow | null;
  relatedEmployer?: {name: string; count: number} | null;
  // What this company said about applying again, and the same role before
  // (lib/companyRules), read for the JD in the box when the pre-check ran.
  companyHits: { jd: string; hits: TriageHit[] } | null;
  // Which level the posting is written for, against the user's years
  // (lib/seniority). fits === false is a blocking warning: the continue
  // button demotes to "Tailor anyway" exactly as a skip read does.
  seniority: SeniorityFit | null;
  // The pre-check ran on the user's own OpenRouter key (shared account out of credit).
  fallback: { source: "own_key" | "env_key"; reason: "provider_credit" | "provider_limit" } | null;
  // Requirement → evidence (lib/evidenceMap): where the master CV shows each
  // requirement the posting names.
  evidence: EvidenceMap | null;
  // Each gap sorted (lib/gapCheck): shown under another word, or a core gap.
  gapCheck: GapCheck | null;
};

const EVIDENCE_LABEL: Record<EvidenceItem["status"], string> = {
  experience: "shown in paid work",
  project: "shown in a personal project only",
  listed: "listed, not shown in use",
  learning: "marked learning — never claimed",
  gap: "not in your CV",
};

const READ_LABEL: Record<GateRead, string> = {
  apply: "FITS",
  long_shot: "Low chance",
  skip: "Likely to be rejected automatically",
};
const VERDICT_RANK: Record<GateVerdict["verdict"], number> = { hard: 0, soft: 1, pass: 2, unknown: 3 };

// A line of the score card with every "main CV" as a link to the page that
// holds it (My CV, /customize), so "not in your main CV" is one click from the fix.
function MainCvText({ text }: { text: string }) {
  const parts = text.split(/(main CV)/);
  return (
    <>
      {parts.map((p, i) => (p === "main CV" ? <Link key={i} href="/customize" className="inlineLink" data-main-cv-link>main CV</Link> : p))}
    </>
  );
}

function formatDay(iso: string): string {
  return formatDate(iso) || iso;
}

// "saved" / "already": the run is on the tracker. Since Chunk 24 (12 Nov 2026) the result
// stays on screen after a save: the CV, the letter and the form answers are still what the
// user is about to send. "Start a new job" empties the workspace when they are done.
type AppliedState = "idle" | "saving" | "saved" | "already" | "error";

// What "Fix it" (/api/fix-claims) changed, and how: exact trims, one model
// rewrite, then removal of anything still failing. `passed` = the claims
// check of the fixed text no longer blocks.
type ClaimFixReport = {
  changes: RepairChange[];
  model: { used: boolean; provider: string | null; fallback: boolean; rejected: number; error: string | null } | null;
  passed: boolean;
};
const FIX_HOW_LABEL: Record<RepairChange["how"], string> = {
  trimmed: "trimmed",
  rewritten: "rewritten",
  removed: "removed",
  reordered: "reordered",
};
const clip = (t: string, n = 160) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
// The JD box no longer holds this run's posting: both downloads and Applied
// are held shut with this reason.
const STALE_REASON = "The job description changed since this CV was tailored — restore it or clear the result.";
// Why the summary/letter fact check did not run (lib/supportCheck `skipped`).
function supportSkippedText(r: SupportReport): string {
  if (r.skipped === "fast") return "This result was tailored before the fact check ran on free models, so the summary and letter were never checked against your main CV.";
  if (r.reason === "time") return "There was no time left for the fact check (free models are slow), so the summary and letter were not checked against your main CV.";
  return "The fact check of the summary and letter gave no usable answer, so they were not checked against your main CV.";
}
// What the fact check did on this run, for the fast-mode notice.
function fastCheckText(r: SupportReport | null | undefined): string {
  if (!r) return "";
  if (r.skipped) return "The fact check of the summary and letter did not run — the cover letter's download is held until you confirm you have read it.";
  return `The fact check read ${r.checked} sentence${r.checked === 1 ? "" : "s"} of the summary and letter against your main CV.`;
}

// ── Stage 3: company research (the /api/research payload, typed loosely — the
// server owns the shape; the UI renders what's present and skips what isn't).
type ResearchProfile = {
  company_name?: string;
  what_they_build?: string;
  target_audience?: string;
  ai_footprint?: string;
  pain_points?: string[];
  engineering_stack?: string[];
  tone_words?: string[];
};
type ResearchFit = {
  total?: number;
  tier?: "low" | "medium" | "high";
  components?: Record<string, { score?: number; evidence?: string }>;
  matched_stack?: string[];
  missing_stack?: string[];
  honest_gaps?: string;
  headline?: string;
};
type ResearchOpening = { title?: string; location?: string; url?: string; description?: string };
type ResearchData = {
  profile?: ResearchProfile;
  websiteStack?: string[];
  stackKeywords?: { keyword: string; count: number }[];
  openings?: ResearchOpening[];
  jobBoard?: { provider?: string; count?: number } | null;
  fitScore?: ResearchFit | null;
  researchedAt?: string;
  cached?: boolean;
  // The domain the research was run for (absent on envelopes saved before it
  // was returned). Shown beside the company name so the user can see exactly
  // which company a run is bound to.
  domain?: string;
};

const FIT_COMPONENT_META: { key: string; label: string }[] = [
  { key: "hard_skills", label: "Hard skills" },
  { key: "domain", label: "Domain experience" },
  { key: "scale", label: "Complexity & scale" },
  { key: "product", label: "Product empathy" },
];



// Download filename, e.g. Jane_Doe_Acme_Backend_Engineer_CV. Also stored as
// the tracker row's cv_reference, so the two always name the same document.
// CvPreview is memoised on this string — keep it deterministic. Missing
// pieces are simply left out (filter(Boolean) below).
// What separateSkillLines did, as one sentence for the formatting notice.
function skillLinesNotice(f: SkillLinesFix): string {
  const parts = ["Each skill now sits on one line: capabilities under Functional Competencies, named technologies under Technical Tools."];
  if (f.moved.length) parts.push(`Moved to Functional Competencies: ${f.moved.join(", ")}.`);
  if (f.removedFromTools.length) parts.push(`Taken off Technical Tools, already under Functional Competencies: ${f.removedFromTools.join(", ")}.`);
  if (f.removedFromCompetencies.length) parts.push(`Taken off Functional Competencies, already under Technical Tools: ${f.removedFromCompetencies.join(", ")}.`);
  return parts.join(" ");
}

// The document profile with each project's links attached (lib/projectLinks).
function withProjectLinks<T extends Profile | null>(p: T, prefs: Preferences, sources: string[]): T {
  if (!p || p.projects.length === 0) return p;
  return { ...p, projects: attachProjectLinks(p.projects, prefs.projectLinks, sources) };
}

function buildFileBaseName(profile: Profile | null, analysis: Result["analysis"], suffix: string): string {
  const first = (profile?.name || "User").trim().split(/\s+/).slice(0, 2).join("_");
  const cn = realValue(analysis?.company_name).replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  const rt = realValue(analysis?.role_title).replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return [first, cn, rt, suffix].filter(Boolean).join("_");
}

// What "Import job from link" (/api/jd/fetch) read for the posting now in
// the JD box. Applied falls back to its company and title when the analysis
// named none — only while the box still holds the imported text.
// `questions` is the application form as the board gave it, read by lib/formCheck.
type ImportedJob = { company: string; companyFromAddress?: boolean; title: string; location: string; description: string; applyUrl: string; source: string; questions?: unknown };
const IMPORT_FAILED = "We couldn't read that link — paste the description instead.";

// Only consume a link once the workspace is restored and setup has finished.
// Both /today's ?job= and a link saved before signup use the normal import.
function JobQueryPrefill({ ready, onJob }: { ready: boolean; onJob: (url: string) => void }) {
  const params = useSearchParams();
  const onJobRef = useRef(onJob);
  onJobRef.current = onJob;
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const job = jobForPrefill(params.get("job"));
    if (job) onJobRef.current(job);
  }, [ready, params]);
  return null;
}

export function useTailor() {
  const [jobDescription, setJobDescription] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<{ message: string; detail: string } | null>(null);
  const [importedJob, setImportedJob] = useState<ImportedJob | null>(null);
  const boardFor = (text: string) => importedJob?.description.trim() === text.trim() ? importedJob : undefined;
  // The in-page confirm (components/ConfirmDialog) — never window.confirm.
  const [confirm, confirmDialog] = useConfirm();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  // The opt-in waiting-room game (TailorGamePopup). A run starts with the
  // inline progress card; `open` becomes true only when the user clicks
  // "Play a mini-game while you wait". Closing the popup never cancels the run.
  const [gameRun, setGameRun] = useState<{ id: number; game: GameKind; startedAt: number; status: TailorGameStatus; error: string; open: boolean } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  // Fact-guard items the user has OK'd, as "<run>|<kind>:<item>".
  const [factGuardOk, setFactGuardOk] = useState<string[]>([]);
  // One run's project settings, when they differ from the saved defaults.
  const [runPool, setRunPool] = useState<PoolSettings | null>(null);
  const [swapBusy, setSwapBusy] = useState(false);
  const [swapError, setSwapError] = useState("");
  const [swapNote, setSwapNote] = useState("");
  // The user's list against the preview as edited (lib/retiredClaims); null until the first edit.
  const [liveRetired, setLiveRetired] = useState<{ cv: string[]; letter: string[] } | null>(null);
  const [error, setError] = useState("");
  const [errorType, setErrorType] = useState<string | null>(null); // "user_limit" | "provider_limit" | null
  // Which step raised the provider notice, so its title tells the truth.
  const [errorStep, setErrorStep] = useState<"pre-check" | "tailoring">("tailoring");

  // Master CV — read-only here. Uploading/editing/replacing it lives on
  // /customize; this page only needs to know whether one exists.
  const [masterCvUpdatedAt, setMasterCvUpdatedAt] = useState<number>();
  const [masterCvText, setMasterCvText] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  // The contact details every generated CV prints, checked (lib/contactCheck):
  // a problem stops the pre-check, the tailor and the CV downloads.
  const contactBlock = useMemo(() => (profile ? contactBlockMessage(checkContact(profile)) : ""), [profile]);
  const [cvLoading, setCvLoading] = useState(true);  // true while initial DB fetch is in-flight
  const [setupReadFailed, setSetupReadFailed] = useState(false);
  // Advanced customization (saved on /customize): the user's full project
  // pool. Non-empty = every tailor run sends it, and the pipeline selects the
  // 2 most relevant pool projects instead of tailoring the master CV's own.
  const [projectsPool, setProjectsPool] = useState("");

  // Provider selector — owner accounts only (profiles.is_unlimited).
  // Fails closed: unless the flag reads back true, normal users see nothing.
  const [isUnlimited, setIsUnlimited] = useState(false);
  const [provider, setProvider] = useState<TailorProvider>("anthropic");
  const [ranProvider, setRanProvider] = useState<string | null>(null);

  // Pre-tailoring ATS gate: a free-ish preview (Step 1 only, ~1/9th the cost of
  // a full tailor) run before the paid 8-step pipeline. `gateAnalysis` is the
  // JD analysis it produced — held so that if the user proceeds, /api/tailor
  // reuses it instead of paying for Step 1 a second time. Both are cleared
  // whenever the JD or CV changes, since a stale analysis would be reused
  // against a different job/CV than it was computed for.
  // The user's saved CV section order. Left as null until loaded (and on any
  // failure), which resolveSectionOrder treats as "use the default order".
  const [sectionOrder, setSectionOrder] = useState<unknown>(null);

  const [preCheck, setPreCheck] = useState<AtsMatchResult | null>(null);
  const [gateAnalysis, setGateAnalysis] = useState<unknown>(null);
  const [gateLoading, setGateLoading] = useState(false);
  const [gateError, setGateError] = useState("");
  // The rest of the pre-check: required-skill coverage, eligibility-gate
  // verdicts + the one-line read, and tracker rows with this exact JD.
  // Cleared with preCheck — it belongs to the same JD.
  const [gateExtras, setGateExtras] = useState<GateExtras | null>(null);
  // The user's eligibility answers (Customize), sent with the pre-check so
  // the server can compare each gate. null = never set up.
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  // The JD triage (lib/triage/jdTriage): Apply / Review / Skip read off the
  // box as it stands, typed or imported — free and instant. A Skip makes the
  // full tailor ask first (runFullTailor). The eligibility answers and what the
  // master CV's experience shows decide which rules apply (lib/triage/jdTriage).
  const triageProfile = useMemo(() => buildTriageProfile(eligibility, masterCvText), [eligibility, masterCvText]);
  const triageEmployer = (gateExtras?.companyHits?.jd === jobDescription && companyOf(gateAnalysis)) || boardFor(jobDescription)?.company;
  const jdTriage = useMemo(() => (jobDescription.trim() ? triageJd(jobDescription, triageProfile, triageEmployer) : null), [jobDescription, triageProfile, triageEmployer]);
  // The claims registry (Customize), sent with every tailor/extras call and
  // used for the live re-check of the edited preview. null = none yet.
  const [claims, setClaims] = useState<ClaimsRegistry | null>(null);
  // The claim check of the preview AS EDITED, after a re-check; null means
  // "use the server's check of the original output".
  const [liveCheck, setLiveCheck] = useState<ClaimCheck | null>(null);
  const [coldEmailCheck, setColdEmailCheck] = useState<ClaimCheck | null>(null);
  // Quality read of the preview AS EDITED (page estimate, duplicates, weak
  // bullets, filler); null = read the original result.
  const [liveQuality, setLiveQuality] = useState<QualityReport | null>(null);
  // "Fix it": the claims repair of the edited preview (/api/fix-claims). The
  // run as it stood before the fix is kept for one undo; previewKey remounts
  // both memoised contentEditable previews so they show the fixed text.
  const [fixingClaims, setFixingClaims] = useState(false);
  const [claimFixReport, setClaimFixReport] = useState<ClaimFixReport | null>(null);
  const [claimFixError, setClaimFixError] = useState("");
  const [preFixResult, setPreFixResult] = useState<Result | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  // Positioning variants (Customize) and the user's override for this run
  // (null = pick by the posting's role type; "none" = apply none).
  const [variants, setVariants] = useState<VariantsConfig | null>(null);
  // Document preferences (lib/preferences): Right to Work off the CV unless switched on.
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [variantOverride, setVariantOverride] = useState<string | null>(null);
  // The format style for the NEXT run (lib/formatStyles): the owner's pick on
  // this page, else the saved default; session-only, like variantOverride.
  // A result keeps the style it was made with (result.formatStyle).
  const [styleOverride, setStyleOverride] = useState<FormatStyleId | null>(null);
  const runStyle: FormatStyleId = styleOverride ?? preferences.formatStyle;
  // The style's format check re-run on the preview as edited (lib/styleCheck).
  const [liveStyleCheck, setLiveStyleCheck] = useState<StyleCheckItem[] | null>(null);

  // Stage 3 — company research + Fit Score. Self-contained error state: the
  // server's limit messages are shown verbatim inside the research card, so
  // this never crosses wires with the tailor pipeline's notice blocks.
  const [companyUrl, setCompanyUrl] = useState("");
  const [research, setResearch] = useState<ResearchData | null>(null);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState("");
  const [showAllOpenings, setShowAllOpenings] = useState(false);

  // High-fit (80+) extras — pitch script + interview talking points. Session
  // state only: cheap to regenerate, and each is one burst-limited call.
  const [pitchScript, setPitchScript] = useState("");
  const [talkingPoints, setTalkingPoints] = useState("");
  const [extrasLoading, setExtrasLoading] = useState<"" | "pitch" | "talking_points" | "cold_email">("");
  const [extrasError, setExtrasError] = useState("");

  // Cold outreach email — owner-only (the server gates on is_unlimited too).
  // Its own error slot: the high-fit extras card isn't always mounted.
  const [coldEmail, setColdEmail] = useState("");
  const [coldEmailError, setColdEmailError] = useState("");
  const [emailCopied, setEmailCopied] = useState(false);
  // Optional personalisation, only ever included when the user typed it —
  // the prompt is forbidden from inventing a connection to the recipient.
  const [recipientName, setRecipientName] = useState("");
  const [personalNote, setPersonalNote] = useState("");

  // Identity for the persisted workspace, and a flag so we never write back
  // before the restore has run (which would blank out saved work on mount).
  const [userId, setUserId] = useState<string | null>(null);
  const [omittedCount, setOmittedCount] = useState(0);
  const [workspaceReady, setWorkspaceReady] = useState(false);

  // Identity of the current tailoring run — minted when a run completes and
  // persisted with the workspace. The tracker keys "Applied" saves on it, so
  // clicking twice (even across a reload) can't create two rows.
  const [tailorSessionId, setTailorSessionId] = useState<string | null>(null);
  // The run whose unchecked letter the user has confirmed reading (its
  // session id): a new run, or a loaded result, starts unattested.
  const [attestedFor, setAttestedFor] = useState<string | null>(null);
  const [appliedState, setAppliedState] = useState<AppliedState>("idle");
  // The tracker row this result was saved as, for "Saved to tracker" (kept with the workspace).
  const [appliedId, setAppliedId] = useState<string | null>(null);
  // The result as saved, and whether the previews were edited since: the tracker keeps the
  // snapshot taken at the click, so a Fix it, a Swap or an edit after it is said out loud.
  // This session only (a reload cannot tell what changed before it).
  const [appliedResult, setAppliedResult] = useState<Result | null>(null);
  const [editedAfterSave, setEditedAfterSave] = useState(false);
  // "Send anyway?": the reasons the first Applied click found (a weak score,
  // a long-shot / skip eligibility read, a row the tracker already holds for
  // this company and role — lib/tracker sendConfirmReasons). The second click
  // saves regardless. Null = nothing to confirm or already confirmed.
  const [appliedConfirm, setAppliedConfirm] = useState<string[] | null>(null);
  const [appliedChecking, setAppliedChecking] = useState(false);
  const [appliedError, setAppliedError] = useState("");
  // Saved, but the API had something to tell us (e.g. no CV snapshot column yet).
  const [appliedNotice, setAppliedNotice] = useState("");

  // FT-2 / FT-6B: free letter is one tap. Company and role come from the job already read.
  const [freeLetterLoading, setFreeLetterLoading] = useState(false);
  const [freeLetterError, setFreeLetterError] = useState("");
  const [freePracticeQuestions, setFreePracticeQuestions] = useState<FreeQuestion[] | null>(null);

  // Free-tier position for the usage chip. Null (load failed, signed out,
  // column blocked) hides the chip — quota display must never break the page.
  const [usage, setUsage] = useState<Usage | null>(null);
  // Whether an OpenRouter key is saved (the hint row only — never the key).
  // Unknown until the read lands, so a keyed account is not sent to Smart Match on a guess.
  const [hasOpenRouter, setHasOpenRouter] = useState(false);
  const [openRouterKnown, setOpenRouterKnown] = useState(false);
  // The JD the current result was generated from, so editing the textarea can
  // flag the results below as stale. Null for results saved before this field.
  const [resultJd, setResultJd] = useState<string | null>(null);
  // Graduate-scheme layout (lib/graduateMode) applies per run; this holds the
  // run the user switched back to their standard order.
  const [standardOrderFor, setStandardOrderFor] = useState<string | null>(null);
  // A graduate / placement / early-careers posting is screened on the degree
  // first: Education moves under the summary for this run (lib/graduateMode),
  // unless the user's own order already has it there or they switched this
  // run back. The preview and the Applied snapshot read runSectionOrder.
  // Declared here, above the handlers that close over it: the React Compiler
  // will not memoise around a const declared after the function using it.
  const graduateRun = !!result && isGraduateScheme(roleTitleOf(result.analysis), resultJd ?? jobDescription);
  const graduateLayout = graduateRun && standardOrderFor !== (tailorSessionId ?? "run") ? graduateSectionOrder(sectionOrder) : null;
  const runSectionOrder: unknown = graduateLayout?.changed ? graduateLayout.order : sectionOrder;
  // The posting's technologies the master CV never shows (and those only a
  // project shows): the same rules the server's claims check used, so the
  // re-check of an edited preview and "Fix it" agree with it.
  const runGrafts = useMemo(
    () => (result?.analysis ? graftRules(buildEvidenceMap(result.analysis, masterCvText, projectsPool, claims)) : []),
    [result, masterCvText, projectsPool, claims]
  );
  // Which flow produced the result. Only "jd" runs arm the stale-JD banner;
  // an outreach run is tailored from a research brief, not the JD box.
  const [resultSource, setResultSource] = useState<"jd" | "outreach" | null>(null);
  // The JD box no longer holds the text this result was tailored from: the
  // downloads and Applied are held shut until the user restores that text or
  // clears the result — a CV must never go out under a different posting.
  const staleRun = !!result && resultJd !== null && resultSource !== "outreach" && jobDescription.trim() !== resultJd.trim();
  // The company whose research the in-flight run is using (null when none is
  // applied), for the progress list — the binding is visible during the run.
  const [runResearchCompany, setRunResearchCompany] = useState<string | null>(null);
  // Seconds since the full pipeline started — honest feedback during the wait.
  const [elapsed, setElapsed] = useState(0);
  // FT-9: Browser AI polish (WebGPU, desktop only — nothing leaves the laptop)
  const [webGpuCapable, setWebGpuCapable] = useState<boolean | null>(null);
  const [polishLoading, setPolishLoading] = useState(false);
  const [polishProgress, setPolishProgress] = useState<{ progress: number; text: string } | null>(null);
  const [polishResult, setPolishResult] = useState<PolishResult | null>(null);
  const [polishError, setPolishError] = useState("");
  const [polishUndone, setPolishUndone] = useState<Set<number>>(new Set());
  // The summary and experience the polish was written onto, so Undo can put
  // the original text back by exact match.
  // Reaches into CvPreview for the EDITED document when saving to the tracker.
  const previewRef = useRef<CvPreviewHandle>(null);
  const coverRef = useRef<CoverLetterPreviewHandle>(null);
  // "Back to my CV" in the popup scrolls here.
  const resultsRef = useRef<HTMLElement>(null);
  // The current page estimate, mirrored into a ref by an effect so the
  // Applied handler (a hoisted function) can read it without referencing the
  // quality memo declared below it — the React Compiler refuses to preserve a
  // memo that a function declared above it closes over.
  const pagesRef = useRef<number | null>(null);

  // FT-9: Detect WebGPU capability once on mount (dynamic import keeps engine.ts off the server).
  useEffect(() => {
    import("@/lib/browserAi/capabilities")
      .then(({ checkWebGpuCapable }) => checkWebGpuCapable().then(setWebGpuCapable))
      .catch(() => setWebGpuCapable(false));
  }, []);

  // On load: fetch CV + profile from Supabase.
  // If the DB has nothing but localStorage does, import it once then clear localStorage.
  useEffect(() => {
    let active = true;
    async function loadCv() {
      // Local session read (no network call) — only the user id is needed here;
      // the header shows the email itself.
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!active) return;

      // Restore the pasted JD and tailored result from the last visit, so a
      // refresh — or following a link out of the CV preview — doesn't discard
      // work. Keyed by user id: a different account on this browser must not
      // inherit the previous person's CV.
      const uid = session?.user?.id ?? null;
      setUserId(uid);
      if (uid) {
        if (new URLSearchParams(window.location.search).get("welcome") === "1") {
          const count = takeOmissions(uid);
          if (count) setOmittedCount(count);
        }
        const saved = initialWorkspace(window.location.search, () => loadWorkspace(uid));
        if (saved) {
          if (saved.jobDescription) setJobDescription(saved.jobDescription);
          if (saved.result) {
            const draft = saved.tailorSessionId ? loadWorkspace(uid+"/preview/"+saved.tailorSessionId) : null;
            setResult((draft?.resultJd === saved.resultJd && draft?.result ? draft.result : saved.result) as Result);
          }
          if (saved.ranProvider) setRanProvider(saved.ranProvider);
          if (saved.tailorSessionId) setTailorSessionId(saved.tailorSessionId);
          if (typeof saved.resultJd === "string") setResultJd(saved.resultJd);
          if (saved.resultSource === "jd" || saved.resultSource === "outreach") setResultSource(saved.resultSource);
          if (saved.research && typeof saved.research === "object") setResearch(saved.research as ResearchData);
          if (saved.researchUrl) setCompanyUrl(saved.researchUrl);
          // A result already saved to the tracker reloads as saved, with its link.
          if (saved.result && saved.appliedId) {
            setAppliedId(saved.appliedId);
            setAppliedState("saved");
          }
        }
      }
      // Only now may the save effect run — writing before this point would
      // persist the empty initial state over whatever was stored.
      setWorkspaceReady(true);

      // Gate the provider selector: RLS scopes this SELECT to the user's own
      // profiles row. On any error, warn (for diagnosis) and keep the selector hidden.
      supabase
        .from("profiles")
        .select("is_unlimited")
        .maybeSingle()
        .then(({ data: profRow, error: profErr }) => {
          if (profErr) {
            console.warn("Provider selector: couldn't read profiles.is_unlimited —", profErr.message);
          } else if (profRow?.is_unlimited === true) {
            setIsUnlimited(true);
          }
        });

      // The usage chip. Fire-and-forget: null just hides it.
      getUsage().then(setUsage);
      // Admin key hints only. A non-admin gets 404: Smart Match is then known
      // to be the path after the included AI CVs. A failed read leaves Smart
      // Match off, and /api/tailor still answers that case itself.
      fetch("/api/keys")
        .then(async (res) => {
          if (res.status === 404) {
            setHasOpenRouter(false);
            setOpenRouterKnown(true);
            return;
          }
          if (!res.ok) return;
          const payload = await res.json().catch(() => ({}));
          const rows = Array.isArray(payload.keys) ? payload.keys : [];
          setHasOpenRouter(rows.some((row: { provider?: string }) => row?.provider === "openrouter"));
          setOpenRouterKnown(true);
        })
        .catch(() => {});

      // Section order for rendering, resolved BEFORE the results are allowed
      // to render: a restored CV must not paint in the default order and then
      // re-lay out. Fail-soft: any problem leaves it null (the default order).
      const orderLoaded = fetch("/api/section-order")
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => { if (data?.order) setSectionOrder(data.order); })
        .catch(() => { /* default order */ });

      const cv = await readMasterCV();
      if (!active) return;
      let stored = cv.data;

      if (!stored && !cv.readFailed) {
        // First login, or user hasn't saved a CV yet.
        // Check localStorage for a one-time migration of any pre-auth CV.
        const imported = await importFromLocalStorageIfNeeded();
        if (imported) {
          stored = imported;
          // Profile was also imported inside importFromLocalStorageIfNeeded.
        }
      }

      // The local import can also save a profile, so read it afterwards.
      const [profileRead, settings] = await Promise.all([readProfile(), getUserSettings()]);
      if (!active) return;
      const route = setupRoute({
        hasCv: cv.readFailed ? null : !!stored?.text.trim(),
        detailsConfirmed: profileRead.readFailed ? null : !!profileRead.data?.detailsConfirmedAt,
      }, settings);
      if (route === "start") {
        rememberPendingJob(new URLSearchParams(window.location.search).get("job"));
        if (stored?.text.trim()) {
          router.replace("/start?setup=1");
          return;
        }
      }
      setSetupReadFailed(route === "unknown");
      if (stored) {
        setMasterCvText(stored.text);
        setMasterCvUpdatedAt(stored.updatedAt);
        setProjectsPool(stored.projectsPool ?? "");
        setProfile(profileRead.data);
        setEligibility(settings.eligibility);
        // An empty registry is never the resting state: seed it from the
        // CV's own skills section, with levels read from where the CV shows
        // each skill used, and keep it (best effort).
        let registry = normalizeClaims(settings.claims);
        if (route === "ready" && (!registry || registry.skills.length === 0) && stored.text.trim()) {
          const seeded = seedClaimsFromCv(stored.text);
          if (seeded.skills.length > 0) {
            registry = seeded;
            void saveClaims(seeded);
          }
        }
        setClaims(registry);
        setVariants(normalizeVariants(settings.variants));
        const savedPreferences = normalizePreferences(settings.preferences);
        setPreferences(savedPreferences);
        // A saved preview may predate changes to the never-say list.
        setResult(old => {
          if (!old || !savedPreferences.retiredClaims.length) return old;
          const clean = finishWording(old, savedPreferences.retiredClaims);
          return { ...old, ...clean };
        });
        // Confirmed cards are the pool, whatever text is stored beside them.
        if (savedPreferences.projectCards.length > 0) setProjectsPool(cardsToPoolText(savedPreferences.projectCards));
      }
      await orderLoaded;
      if (!active) return;
      // Only now may a restored result render — with the real profile and
      // order, not a "YOUR NAME" placeholder that re-flows a moment later.
      setCvLoading(false);
    }
    loadCv();
    return () => { active = false; };
  }, [router]);

  // Persist the JD and the tailored result whenever either changes. Guarded on
  // workspaceReady so the initial empty state never overwrites saved work.
  useEffect(() => {
    if (!workspaceReady || !userId) return;
    if (!jobDescription && !result && new URLSearchParams(window.location.search).get("welcome") === "1") return;
    saveWorkspace(userId, { jobDescription, result, ranProvider, tailorSessionId, resultJd, resultSource, research, researchUrl: companyUrl || null, appliedId });
  }, [workspaceReady, userId, jobDescription, result, ranProvider, tailorSessionId, resultJd, resultSource, research, companyUrl, appliedId]);

  // Tick once a second while the pipeline runs; resets to 0 on each new run.
  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [loading]);

  // Stage 3: research the pasted company URL. Costs one tailor credit (the
  // server refunds it if the model calls fail; a cache hit within 7 days is
  // free); all the web fetching happens before the credit is touched, so an
  // unreachable site costs nothing.
  async function handleResearch(force = false) {
    if (researchLoading || loading) return;
    if (!masterCvText.trim()) {
      setResearchError("Add your main CV on My CV first. Company research compares the company with it.");
      return;
    }
    const url = companyUrl.trim();
    if (!url) {
      setResearchError("Paste the company's website URL first.");
      return;
    }
    setResearchError("");
    setResearchLoading(true);
    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url,
          cvText: masterCvText,
          ...(isUnlimited ? { provider } : {}),
          ...(force ? { force: true } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResearchError(data.error || "Research failed. Try again.");
        return;
      }
      setResearch(data as ResearchData);
      setShowAllOpenings(false);
    } catch {
      setResearchError("Couldn't reach the server. Try again.");
    } finally {
      setResearchLoading(false);
      // A credit may have been spent (or refunded) — refresh the chip.
      getUsage().then(setUsage);
    }
  }

  async function copyColdEmail() {
    try {
      await navigator.clipboard.writeText(coldEmail);
      setEmailCopied(true);
      setTimeout(() => setEmailCopied(false), 2000);
    } catch {
      setColdEmailError("Couldn't copy — select the text and copy it manually.");
    }
  }

  // Cold outreach is a SEPARATE flow from the JD box: the research becomes an
  // internal target brief the pipeline tailors against — the job-description
  // textarea is never touched, and no keyword gate runs (there's no JD to
  // match against). Null when the research came back without company facts.
  function buildOutreachBrief(): string | null {
    const p = research?.profile;
    if (!p || (!p.company_name && !p.what_they_build)) return null;
    const stack =
      research?.stackKeywords?.length
        ? research.stackKeywords.map((k) => k.keyword).join(", ")
        : (p.engineering_stack || []).join(", ");
    const lines = [
      `Speculative application to ${p.company_name || "this company"} — no posted job. Target built from real research:`,
      "",
      p.what_they_build ? `What they build: ${p.what_they_build}` : "",
      p.target_audience ? `Audience: ${p.target_audience}` : "",
      stack ? `Engineering stack (from their live job ads): ${stack}` : "",
      p.pain_points?.length ? `Engineering problems they're visibly working on: ${p.pain_points.join("; ")}` : "",
      p.ai_footprint ? `AI footprint: ${p.ai_footprint}` : "",
      "",
      "Role target: software engineering roles matching the stack above.",
    ].filter((l) => l !== "");
    return lines.join("\n");
  }

  // A researched opening becomes the JD with one click — the aggregator made
  // useful. Same invalidation as typing in the JD box: the gate's analysis
  // belonged to the previous text.
  function applyOpening(o: ResearchOpening) {
    const jd = [o.title, o.location].filter(Boolean).join("\n") + (o.description ? `\n\n${o.description}` : "");
    setJobDescription(jd.trim());
    setPreCheck(null);
    setGateExtras(null);
    setGateAnalysis(null);
    setGateError("");
    const el = document.getElementById("jd");
    el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }

  // Research-powered extras: one model call each, built from the research +
  // master CV. "cold_email" additionally requires the owner account.
  // `analysisOverride` exists for the auto-email fired right after a company
  // tailor: the `result` state in this closure is still the PREVIOUS run's at
  // that moment, so the fresh analysis must be passed explicitly.
  async function handleExtra(
    kind: "pitch" | "talking_points" | "cold_email",
    analysisOverride?: Result["analysis"]
  ) {
    if (extrasLoading) return;
    const setError = kind === "cold_email" ? setColdEmailError : setExtrasError;
    setError("");
    setExtrasLoading(kind);
    // The tailored role only rides along when it is at the researched
    // company; otherwise the extra pitches speculatively rather than
    // stitching company A's research to company B's role.
    const analysis = analysisOverride ?? result?.analysis;
    const boundAnalysis =
      analysis && companyNamesMatch(realValue(analysis.company_name), research?.profile?.company_name) ? analysis : undefined;
    try {
      const res = await fetch("/api/extras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          cvText: masterCvText,
          companyResearch: research?.profile,
          analysis: boundAnalysis,
          ...(claims ? { claims } : {}),
          ...(kind === "cold_email" && recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
          ...(kind === "cold_email" && personalNote.trim() ? { personalNote: personalNote.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't generate that just now. Try again.");
        return;
      }
      if (kind === "pitch") setPitchScript(data.text || "");
      else if (kind === "talking_points") setTalkingPoints(data.text || "");
      else {
        setColdEmail(data.text || "");
        setColdEmailCheck(data.claimCheck ?? null);
        setEmailCopied(false);
      }
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setExtrasLoading("");
    }
  }

  // Step 1 of the click-through: run ONLY the JD analyzer + a local keyword
  // check against the raw CV, so the user sees a rough fit estimate before the
  // paid 8-step pipeline runs. Never blocks on a low score — just informs.
  const [dismissedSkills, setDismissedSkills] = useState<string[]>([]);
  const [gapError, setGapError] = useState("");
  const [savingGap, setSavingGap] = useState(false);
  const [skipQuestions, setSkipQuestions] = useState(false);
  const gaps = useMemo(() => {
    if (!gateAnalysis || skipQuestions) return [];
    const title = (gateAnalysis as Result["analysis"])?.role_title || importedJob?.title || "";
    const employer = (gateAnalysis as Result["analysis"])?.company_name || importedJob?.company || "";
    const terms = advertTools(jobDescription, title, jobTerms(gateAnalysis), employer);
    const notYet = notYetTools();
    const covered = supported(masterCvText,claims,terms);
    const open = terms.filter(t => !covered.includes(t) && !exampleLine(masterCvText, t) && !coveredByTool(masterCvText, t) && !dismissedSkills.includes(skillKey(t)) &&
      !notYet.includes(skillKey(t)) && !claims?.skills.some(s => s.confirmed && skillKey(s.name) === skillKey(t)));
    return toolQuestions(open.filter(t => !coveredOption(jobDescription,t,masterCvText,covered)), dismissedSkills.length);
  },[gateAnalysis,claims,masterCvText,dismissedSkills,jobDescription,importedJob,skipQuestions]);
  useEffect(() => { setDismissedSkills([]); setSkipQuestions(false); setGapError(""); }, [jobDescription]);

  async function answerGap(name: string, level: "production" | "project" | "familiar" | null) {
    setGapError("");
    if (level) {
      const next = confirmSkill(claims ?? seedClaimsFromCv(masterCvText), name, level);
      if (next.skills.length > 120) return setGapError("Your saved skills list is full.");
      setSavingGap(true);
      try {
        if (!(await saveClaims(next)).ok) return setGapError("Could not save this skill. Try again.");
        setClaims(next);
        setPreCheck(matchCoverage(masterCvText+"\n"+supported(masterCvText,next,jobTerms(gateAnalysis)).join("\n"),
          (gateAnalysis as Result["analysis"])?.top_15_ats_keywords));
      } catch {
        return setGapError("Could not save this skill. Try again.");
      } finally { setSavingGap(false); }
    }
    else rememberNotYet(name);
    setDismissedSkills(old => [...old,skillKey(name)]);
  }

  async function latestInputs() {
    const [cv,settings,details] = await Promise.all([readMasterCV(),getUserSettings(),readProfile()]);
    if (!cv.data?.text.trim() || cv.readFailed || settings.readFailed || details.readFailed) {
      setError("Could not load your latest CV and skills. Check My CV and try again.");
      return null;
    }
    const registry = normalizeClaims(settings.claims) ?? seedClaimsFromCv(cv.data.text);
    const preferences = normalizePreferences(settings.preferences);
    setPreferences(preferences);
    const cards = preferences.projectCards;
    const pool = cards.length ? cardsToPoolText(cards) : cv.data.projectsPool ?? "";
    setMasterCvText(cv.data.text);
    setMasterCvUpdatedAt(cv.data.updatedAt);
    setClaims(registry);
    setProjectsPool(pool);
    setProfile(details.data);
    return {masterCvText:cv.data.text,claims:registry,profile:details.data,projectsPool:pool,preferences,
      contactBlock:details.data ? contactBlockMessage(checkContact(details.data)) : ""};
  }

  async function handlePreCheck() {
    const latest = await latestInputs();
    if (!latest) return;
    const {masterCvText,claims,projectsPool,contactBlock} = latest;
    if (!masterCvText.trim()) {
      setError("Add your main CV on My CV first.");
      setErrorType(null);
      return;
    }
    // A CV whose email is "Gmail" is never generated (lib/contactCheck):
    // stopped here, before the pre-check and any credit.
    if (contactBlock) {
      setError(contactBlock);
      setErrorType("contact_invalid");
      return;
    }
    if (!jobDescription.trim()) {
      setError("Paste a job description to get started.");
      setErrorType(null);
      return;
    }
    if (jobDescription.length > MAX_JD_CHARS) {
      setError(JD_TOO_LONG);
      setErrorType(null);
      return;
    }
    setError("");
    setErrorType(null);
    setGateError("");
    setPreCheck(null);
    setGateAnalysis(null);
    setGateExtras(null);
    setGateLoading(true);
    try {
      // The tracker list is free and already ordered newest first; fetched
      // alongside the analysis so the same-company notice costs no extra wait.
      const rowsPromise: Promise<Record<string, unknown>[]> = fetch("/api/applications")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (Array.isArray(j?.applications) ? (j.applications as Record<string, unknown>[]) : []))
        .catch(() => []);
      // The company's own rules about applying again (free; none until the migration).
      const rulesPromise: Promise<CompanyRule[]> = fetch("/api/company-rules")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (Array.isArray(j?.rules) ? (j.rules as unknown[]).map(normalizeRule).filter((r): r is CompanyRule => r !== null) : []))
        .catch(() => []);
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobDescription,
          companyName: boardFor(jobDescription)?.company,
          companyFromAddress: boardFor(jobDescription)?.companyFromAddress,
          cvText: masterCvText,
          ...(eligibility ? { eligibility } : {}),
          ...(projectsPool ? { projectsPool } : {}),
          ...(claims ? { claims } : {}),
          ...(isUnlimited ? { provider } : {}),
        }),
      });
      // A body that is not JSON (a platform 504 page, an HTML error) is a
      // server failure, not "couldn't reach the server".
      const raw = await res.text();
      // JSON.parse keeps the loose type the old res.json() had.
      let data = {} as ReturnType<typeof JSON.parse>;
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = {};
      }
      const outcome = checkOutcome(res.status, data);
      if (outcome === "continue") return outcome;
      if (outcome === "stop") {
        setErrorStep("pre-check");
        setErrorType(typeof data?.errorType === "string" ? data.errorType : null);
        setError(typeof data?.error === "string" && data.error || "We could not check this job.");
      } else {
        const company = realValue(typeof data.result?.company_name === "string" ? data.result.company_name : "");
        const rows = company ? await rowsPromise : [];
        const fromServer = data.companyWindow && typeof data.companyWindow === "object" && typeof data.companyWindow.level === "string" ? (data.companyWindow as CompanyWindow) : null;
        const windowRows: LoggedRow[] = rows.map((r) => ({
          id: String(r.id ?? ""),
          company_name: String(r.company_name ?? ""),
          role: String(r.role ?? ""),
          status: String(r.status ?? ""),
          date_applied: typeof r.date_applied === "string" ? r.date_applied : null,
          created_at: typeof r.created_at === "string" ? r.created_at : null,
        }));
        const localWindow = company
          ? companyWindow(windowRows, { company_name: company, role: realValue(typeof data.result?.role_title === "string" ? data.result.role_title : "") || "Role", date_applied: dayKey(Date.now(), DEFAULT_TIMEZONE) }, dayKey(Date.now(), DEFAULT_TIMEZONE))
          : null;
        // Before any credit: a wait in force, a closed intake, the same role again.
        const companyHits = company
          ? checkCompanyRules({
              company,
              role: realValue(typeof data.result?.role_title === "string" ? data.result.role_title : ""),
              jdText: jobDescription,
              rules: await rulesPromise,
              rows,
              today: dayKey(Date.now(), DEFAULT_TIMEZONE),
            })
          : [];
        setGateAnalysis(data.result ?? null);
        setPreCheck(data.atsPreCheck ?? null);
        setGateExtras({
          required: data.requiredPreCheck ?? null,
          knockouts: data.knockouts ?? null,
          fallback: data.fallback ?? null,
          duplicateOf: Array.isArray(data.duplicateOf) && data.duplicateOf.length > 0 ? data.duplicateOf : null,
          sponsorNote: typeof data.sponsorNote === "string" ? data.sponsorNote : null,
          companyHits: { jd: jobDescription, hits: companyHits },
          companyWindow: fromServer ?? localWindow,
          relatedEmployer: data.relatedEmployer ?? null,
          seniority: data.seniority && typeof data.seniority === "object" && typeof data.seniority.reason === "string" ? (data.seniority as SeniorityFit) : null,
          evidence: data.evidence && typeof data.evidence === "object" && Array.isArray(data.evidence.items) ? (data.evidence as EvidenceMap) : null,
          gapCheck: normalizeGapCheck(data.gapCheck),
        });
        return true;
      }
    } catch {
      return "continue" as const;
    } finally {
      setGateLoading(false);
    }
  }

  // Step 1's read of the JD, surfaced on the gate card so a mis-pasted JD is
  // caught before the full run is spent on the wrong job. Declared ahead of
  // executeTailor, which reads it: a hoisted function referencing a memo
  // declared below it stops the React Compiler preserving the memo.
  const gateInfo = useMemo(() => {
    const a = gateAnalysis as { role_title?: unknown; company_name?: unknown } | null;
    const role = realValue(typeof a?.role_title === "string" ? a.role_title : "");
    const company = realValue(typeof a?.company_name === "string" ? a.company_name : "");
    return role || company ? { role, company } : null;
  }, [gateAnalysis]);

  // The eligibility read and its verdicts, hard fails first, "check these
  // yourself" last. Declared above executeTailor for the same reason.
  // A question on the application form that no true answer passes (lib/formCheck)
  // reads as a skip too. Only while the box still holds the imported job.
  const formCheck = useMemo(
    () => (importedJob?.questions && importedJob.description.trim() === jobDescription.trim() ? checkForm(importedJob.questions, eligibility, importedJob.location) : null),
    [importedJob, jobDescription, eligibility]
  );
  const formStop = formGates(formCheck).find((i) => i.state === "stop") ?? null;
  const gateRead: GateRead = formStop ? "skip" : gateExtras?.knockouts?.read.read ?? "apply";
  // The seniority read blocks like a skip read: the posting is written for a
  // level the user's years don't cover, so tailoring is a credit spent on a
  // long shot at best.
  // Unknown years never pass a mid or senior read either: 351 of the owner's
  // 448 applications went to mid-level titles with the years field empty and
  // one progressed (7 Oct) — the posting's level is the strongest signal the
  // tracker has, so an unchecked one blocks until the years are set.
  const seniorityBlocks =
    gateExtras?.seniority?.fits === false ||
    (gateExtras?.seniority?.fits === null && (gateExtras.seniority.level === "mid" || gateExtras.seniority.level === "senior"));
  // Two or more required skills with no evidence at all (lib/gapCheck): said
  // before a credit is spent, and the button asks "Tailor anyway" as for a skip read.
  const coreGaps = coreGapBanner(gateExtras?.gapCheck);
  const gapBlocks = !!coreGaps?.blocks;
  // The company's own rules (lib/companyRules) join the JD triage once the pre-check has
  // read which company this is, for the JD still in the box: the badge, the gate and the
  // "Tailor anyway?" question all say "Skip: reapply after 5 Jul 2027, from …".
  const companyHits = gateExtras?.companyHits && gateExtras.companyHits.jd === jobDescription ? gateExtras.companyHits.hits : [];
  const companyBlocks = companyHits.some((h) => h.level === "skip");
  const shownTriage = mergeCompanyHits(jdTriage, companyHits);
  const gateVerdicts = useMemo(
    () => [...(gateExtras?.knockouts?.verdicts ?? [])].sort((a, b) => VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict]),
    [gateExtras]
  );
  // Partial-posting warning: computed locally, so it shows on the skip card
  // too (the pre-check may have failed before it could say anything).
  const jdInfo = jdQuality(jobDescription);

  // The claim check in force: the live re-check of the edited preview when
  // there is one, else the server's check of the original output. Blocking
  // holds Download and Applied shut until an edit passes a re-check.
  const activeCheck: ClaimCheck | null = liveCheck ?? result?.claimCheck ?? null;
  const previewHeadline = editWording("Headline", result?.headline || profile?.tagline || "", preferences.retiredClaims).text;
  const retiredNow = liveRetired ?? (result
    ? {
        cv: findRetired(
          previewHeadline + "\n" + tailoredSectionsText(
            { summary: result.summary, skills: result.skills, experience: result.experience, projects: result.projects },
            STYLE_RULES[normalizeFormatStyle(result.formatStyle)].skills
          ),
          preferences.retiredClaims
        ),
        letter: findRetired(result.coverLetter ?? "", preferences.retiredClaims),
      }
    : { cv: [], letter: [] });
  const retiredCvReason = retiredNow.cv.length > 0 ? retiredBlockMessage(retiredNow.cv) : undefined;
  const retiredLetterReason = retiredNow.letter.length > 0 ? retiredBlockMessage(retiredNow.letter) : undefined;
  // The first thing holding the download shut, as the sentence and the rule
  // it breaks — shown beside the Download button, not only in the notice.
  // The letter's fact check did not run (the call failed or ran out of time,
  // or this result predates the check running on free models): its download
  // is held until the user confirms they have read every sentence, once per
  // run. The CV's downloads are not held for this — the CV's own text is
  // selected from the master bullets and checked by the claims check.
  const claimsHeld = claimsDownloadHeld(activeCheck, !!result?.claimsCheckFailed);
  const letterUnchecked = !!result?.coverLetter && !!result.supportCheck?.skipped;
  const letterAttested = attestedFor === (tailorSessionId ?? "run");

  // What the fact guard changed or found (lib/factGuard), said above
  // "Download CV" until each item is OK'd. A flag, never a lock.
  const factGuardRun = tailorSessionId ?? "run";
  const factGuardList = factGuardNotices(
    normalizeFactGuard(result?.factGuard),
    new Set(factGuardOk.filter((k) => k.startsWith(`${factGuardRun}|`)).map((k) => k.slice(factGuardRun.length + 1)))
  );

  // The positioning variant for this run: the override, else the one whose
  // role types include the posting's role_type. Declared above executeTailor
  // for the same reason as gateInfo.
  const variantPick = pickVariant(variants, (gateAnalysis as { role_type?: unknown } | null)?.role_type, variantOverride);

  // Whether the saved research applies to the job in the JD box, for the
  // gate card and the outreach hint. "unknown" = the gate couldn't read a
  // company off the JD (agency postings often hide it) — no research is
  // applied then, deliberately.
  const researchBinding = useMemo(() => {
    const company = research?.profile?.company_name?.trim() || "";
    if (!company) return null;
    if (!gateInfo?.company) return { company, jobCompany: "", status: "unknown" as const };
    return {
      company,
      jobCompany: gateInfo.company,
      status: companyNamesMatch(gateInfo.company, company) ? ("match" as const) : ("mismatch" as const),
    };
  }, [research, gateInfo]);

  // Step 2: the full 8-step pipeline. If gateAnalysis is set (the user came
  // through the pre-check), it's sent along so /api/tailor skips re-running
  // Step 1 — otherwise the server runs Step 1 fresh, exactly as before this
  // feature existed.
  // Core pipeline call, shared by both flows: "jd" tailors what's in the
  // job-description box (gate analysis reused, stale-JD banner armed);
  // "outreach" tailors an internal research brief (no gate, no banner — the
  // JD box is a separate concern by design).
  // Returns the fresh result on success and null on every failure path, so a
  // caller that chains work (the outreach auto cold-email) can act on the new
  // run without reading this closure's stale `result` state.
  function orderProjects(run: Result, jd: string, source: Profile | null) {
    const selected = run.selectedProjects;
    const rows = selected ?? source?.projects ?? [];
    const order = projectOrder(rows.map((p, i) => ({
      name: p.name, tech: p.tech,
      bullets: run.projects?.[String(i)] ?? selected?.[i]?.bullets ?? source?.projects[i]?.originalBullets,
      pinned: run.projectsUsed?.[i]?.pinned ?? preferences.projectCards.some(c => c.pinned && projectKey(c.name) === projectKey(p.name ?? "")),
    })), jd);
    if (order.every((v,i) => v === i)) return;
    const bullets = run.projects ?? {};
    run.projects = Object.fromEntries(order.flatMap((old,i) => bullets[old] ? [[String(i), bullets[old]]] : []));
    if (selected) run.selectedProjects = order.map(i => selected[i]);
    else run.profileOrder = order;
    const used = run.projectsUsed;
    if (used) run.projectsUsed = order.map(i => used[i]);
  }

  async function executeTailor(jdText: string, source: "jd" | "outreach"): Promise<Result | null> {
    if (loading) return null;
    const latest = await latestInputs();
    if (!latest) return null;
    const {masterCvText,claims,profile,projectsPool,contactBlock,preferences} = latest;
    if (contactBlock) {
      setError(contactBlock);
      setErrorType("contact_invalid");
      return null;
    }
    if (jdText.length > MAX_JD_CHARS) {
      setError(JD_TOO_LONG);
      setErrorType(null);
      return null;
    }
    setError("");
    setErrorType(null);
    // Research is bound to a company. An outreach run IS that company's
    // brief, so it always applies; a JD run applies it only when the gate
    // read the same company off the JD. Otherwise company A's research would
    // shape company B's cover letter — the mislabelled-output bug.
    const researchToSend =
      source === "outreach"
        ? research?.profile ?? null
        : gateInfo?.company && companyNamesMatch(gateInfo.company, research?.profile?.company_name)
          ? research?.profile ?? null
          : null;
    setRunResearchCompany(researchToSend?.company_name || null);
    setLoading(true);
    // The progress card opens with the run. The game stays shut until the
    // user asks for it. "done" only when the real result arrives, the error
    // when it doesn't (never on a timer).
    const runId = Date.now();
    setGameRun({ id: runId, game: gameForTailorCount(nextTailorCount(userId)), startedAt: runId, status: "running", error: "", open: false });
    const endGame = (status: TailorGameStatus, message = "") =>
      setGameRun((g) => (g && g.id === runId ? { ...g, status, error: message } : g));
    // The previous result stays on screen (and in the persisted workspace)
    // until a new one actually arrives — a failed run must not destroy the
    // last good CV.
    try {
      const res = await fetch("/api/tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobDescription: jdText,
          companyName: source === "outreach" ? researchToSend?.company_name : boardFor(jdText)?.company,
          companyFromAddress: source === "jd" && boardFor(jdText)?.companyFromAddress,
          cvText: masterCvText,
          projectNames: (profile?.projects || []).map((p) => p.name),
          // Advanced customization: when a pool is saved, the pipeline selects
          // the 2 most relevant pool projects instead of the names above.
          ...(projectsPool ? { projectsPool } : {}),
          // Only meaningful for unlimited accounts; the server ignores it otherwise
          ...(isUnlimited ? { provider } : {}),
          // The gate's analysis belongs to the JD-box text only.
          ...(source === "jd" && gateAnalysis ? { analysis: gateAnalysis } : {}),
          // Real scraped research (Stage 3): the tailor route injects it into
          // the cover-letter context instead of synthesizing research from the
          // JD alone. Only sent when it is bound to this company (above).
          ...(researchToSend ? { companyResearch: researchToSend } : {}),
          // The claims registry: what each skill may be called, and the
          // basis for the server's claim check of the output.
          ...(claims ? { claims } : {}),
          // The positioning variant for this run (headline + lead skills).
          ...(variantPick.variant ? { variant: variantPick.variant } : {}),
          // Document switches: Right to Work off the CV (default) also keeps
          // visa / sponsorship sentences out of the generated text.
          preferences,
          ...(preferences.projectCards.length > 0 ? { projectPoolSettings: runPool ?? preferences.projectPoolSettings } : {}),
          // The format style for this run (the server honours it for the owner's
          // account only; every other account runs UKJI).
          formatStyle: runStyle,
          // The eligibility answers (years → the header line) and the document
          // profile (education, certifications… for the server's page fit).
          ...(eligibility ? { eligibility } : {}),
          ...(profile ? { profile: withProjectLinks(profileForDocument(profile, preferences, eligibility), preferences, [masterCvText, projectsPool]) } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      // The server refuses to wall a used-up account: it points at Smart Match
      // instead of a 402. Render that result here, with no error and no key prompt.
      if (res.ok && data && typeof data === "object" && (data as { mode?: unknown }).mode === "smart") {
        endGame("done");
        await applySmartMatch(jdText);
        return null;
      }
      if (!res.ok) {
        const message = data.error || "Something went wrong. Try again.";
        setError(message);
        setErrorType(data.errorType || null);
        endGame("error", message);
        return null;
      }
      // A fresh id per completed run: re-tailoring the same job is a new
      // session, and legitimately gets its own tracker row. Computed before
      // any state changes so a missing crypto API (non-secure origin) can't
      // throw after the result has already rendered.
      const sessionId = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      // A JD run keeps the pre-check's eligibility read with its result, so
      // the Applied row can record it after the gate state is cleared below.
      const gatesSummary =
        source === "jd" && gateExtras?.knockouts
          ? summarizeGates(gateExtras.knockouts.verdicts, gateRead)
          : undefined;
      const fresh: Result = {
        ...(data as Result),
        madeFrom: cvFingerprint(masterCvText),
        ...(gatesSummary ? { gatesSummary } : {}),
        ...(variantPick.variant ? { variantName: variantPick.variant.name, variantReason: variantPick.reason } : {}),
        ...(source === "jd" && gateExtras?.gapCheck ? { gapCheck: gateExtras.gapCheck } : {}),
      };
      if (importedJob?.description.trim() === jdText.trim()) fresh.workplace = importedJob.location;
      orderProjects(fresh, jdText, profile);
      setResult(fresh);
      clearPolish();
      // "For this run": the next posting goes back to the saved defaults.
      setRunPool(null);
      endGame("done");
      setLiveCheck(null);
    setLiveRetired(null);
      setLiveRetired(null);
      setLiveQuality(null);
      setLiveStyleCheck(null);
      setClaimFixReport(null);
      setClaimFixError("");
      setPreFixResult(null);
      setRanProvider(typeof data.provider === "string" ? data.provider : null);
      setTailorSessionId(sessionId);
      // The text this run was tailored from — the JD box for a JD run, the
      // research brief for outreach. The tracker saves it as the row's job
      // description, so an outreach row never inherits whatever happens to be
      // in the JD box. The stale banner keys on resultSource, not on this.
      setResultJd(jdText);
      setResultSource(source);
      setAppliedState("idle");
      setAppliedId(null);
      setAppliedResult(null);
      setEditedAfterSave(false);
      setAppliedError("");
      setAppliedNotice("");
      setAppliedConfirm(null);
      // The gate applied to this specific run; clear it so a re-tailor of the
      // same JD starts a fresh pre-check rather than silently reusing a stale
      // one. Only on success: a failed run keeps the paid-for analysis for the
      // retry instead of charging for it again.
      if (source === "jd") {
        setPreCheck(null);
        setGateAnalysis(null);
        setGateExtras(null);
      }
      return fresh;
    } catch {
      setError("Couldn't reach the server. Check it's running and try again.");
      setErrorType(null);
      endGame("error", "Couldn't reach the server. Check your connection and try again.");
      return null;
    } finally {
      setLoading(false);
      setRunResearchCompany(null);
      // Success or limit error, the counters may have moved — refresh the chip.
      getUsage().then(setUsage);
    }
  }

  // Free AI CVs used, no saved key: Smart Match, not the paid pipeline.
  const smartMode = openRouterKnown && describeRouting(usage, hasOpenRouter).next === "smart";

  // Every path that spends a credit on a JD comes through here: a posting the
  // triage reads as Skip asks first, with the phrases it was read from.
  // In Smart Match mode the same button builds the CV from the user's own lines.
  async function runFullTailor(confirmed = false) {
    if (smartMode) {
      await runSmartMatch();
      return null;
    }
    if (
      !confirmed && shownTriage?.verdict === "skip" &&
      !(await confirm({
        title: "Tailor anyway?",
        message: `This job may not suit you: ${shownTriage.reasons.join("; ")}. Tailor anyway?`,
        confirmLabel: "Tailor anyway",
        cancelLabel: "Don't tailor",
      }))
    ) {
      return null;
    }
    return executeTailor(jobDescription, "jd");
  }

  // Smart Match: deterministic reorder with no AI and no credit.
  // Calls /api/tailor/smart and renders the result through the same preview.
  async function applySmartMatch(jdText: string) {
    const latest = await latestInputs();
    if (!latest) return;
    const {masterCvText,claims,profile} = latest;
    try {
      const res = await fetch("/api/tailor/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cvText: masterCvText,
          jobDescription: jdText,
          companyName: boardFor(jdText)?.company,
          companyFromAddress: boardFor(jdText)?.companyFromAddress,
          detectedCompany: companyOf(gateAnalysis),
          projects: (profile?.projects ?? []).map((p) => ({
            name: p.name,
            tech: typeof p.tech === "string" ? p.tech.split(/,\s*/) : [],
            originalBullets: p.originalBullets ?? [],
            label: (p as { label?: string }).label,
          })),
          roleTitle: roleTitleOf(gateAnalysis) || (importedJob?.description.trim() === jdText.trim() ? importedJob.title : ""),
          claims, keywords: jobTerms(gateAnalysis),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Smart Match failed. Try again.");
        setErrorType(typeof data.errorType === "string" ? data.errorType : null);
        return;
      }
      const sessionId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const fresh: Result = { ...(data as Result), madeFrom: cvFingerprint(masterCvText) };
      if (importedJob?.description.trim() === jdText.trim()) fresh.workplace = importedJob.location;
      orderProjects(fresh, jdText, profile);
      setResult(fresh);
      clearPolish();
      setResultJd(jdText);
      setResultSource("jd");
      setTailorSessionId(sessionId);
      setAppliedState("idle");
      setAppliedId(null);
      setAppliedResult(null);
      setEditedAfterSave(false);
      setAppliedError("");
      setAppliedNotice("");
      setAppliedConfirm(null);
      setLiveCheck(null);
      setLiveRetired(null);
      setLiveQuality(null);
      setLiveStyleCheck(null);
      setClaimFixReport(null);
      setClaimFixError("");
      setPreFixResult(null);
      setRanProvider(null);
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
      setErrorType(null);
    }
  }

  async function runSmartMatch() {
    if (loading) return;
    if (!masterCvText?.trim()) {
      setError("Upload your main CV first.");
      setErrorType(null);
      return;
    }
    if (!jobDescription.trim()) {
      setError("Paste a job description first.");
      setErrorType(null);
      return;
    }
    setError("");
    setErrorType(null);
    setLoading(true);
    try {
      await applySmartMatch(jobDescription);
    } finally {
      setLoading(false);
    }
  }

  // The mini-game is opt-in. Only this click opens it, and only while the
  // run that owns the progress card is still going.
  function playGame() {
    setGameRun((g) => (g && g.status === "running" ? { ...g, open: true } : g));
  }

  // Close the waiting-room popup; "Back to my CV" also brings the result into view.
  function closeGame(viewResult: boolean) {
    setGameRun((g) => (g ? { ...g, open: false } : g));
    if (!viewResult) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }), 60);
  }

  // Cold-outreach tailoring: research → CV + cover letter, no JD involved.
  // For the owner account, a successful run also auto-drafts the UKJI cold
  // email (one extras call — a different burst bucket from "tailor", so the
  // pair can't rate-limit each other). The email is strictly best-effort:
  // handleExtra catches every failure into coldEmailError, so a failed email
  // can never damage the tailored result that just rendered.
  async function runColdOutreachTailor() {
    const brief = buildOutreachBrief();
    if (!brief) {
      setResearchError("This research came back without company details — use \"research again\" first.");
      return;
    }
    const fresh = await executeTailor(brief, "outreach");
    if (fresh && isUnlimited) await handleExtra("cold_email", fresh.analysis);
  }
  // Snapshot the finished run into the application tracker. Reads only what
  // the run already produced — the pipeline itself is untouched. The server
  // owns the duplicate rule (one row per session id) and reports a repeat
  // click back as alreadySaved, without touching the existing row.
  // Re-run the claim check on the preview AS EDITED — the same function the
  // server ran, on the same text assembly, against the same sources. Called
  // from the "Re-check now" button and when focus leaves either preview
  // (deferred a tick: collectPayload blurs the active element, and running it
  // inside the focusout itself would fight the focus change).
  async function recheckLatest() {
    const latest = await latestInputs();
    if (latest) recheckClaims(latest);
  }
  function recheckClaims(inputs?: {masterCvText:string;claims:ClaimsRegistry;projectsPool:string}) {
    if (!result) return;
    // Only a look: with the Tab key the focus goes from part to part of the preview, and must stay where it has come to.
    const payload = previewRef.current?.collectPayload(true);
    const letter = coverRef.current?.collectText(true);
    // The run's style (lib/formatStyles): how the skills block is read.
    const rules = STYLE_RULES[normalizeFormatStyle(result.formatStyle)];
    const cvText = payload
      ? tailoredSectionsText({ summary: payload.summary, skills: payload.skills, experience: payload.experience, projects: payload.projects }, rules.skills)
      : tailoredSectionsText({ summary: result.summary, skills: result.skills, experience: result.experience, projects: result.projects }, rules.skills);
    setLiveCheck(
      checkClaims(
        [
          { where: "cv", text: cvText, experience: payload ? payload.experience : result.experience, skills: payload ? payload.skills : result.skills, skillsShape: rules.skills },
          // The letter may quote the posting's facts about the company.
          { where: "coverLetter", text: letter ?? result.coverLetter ?? "", extraSources: [resultJd ?? jobDescription] },
        ],
        inputs?.claims ?? claims,
        [inputs?.masterCvText ?? masterCvText, inputs?.projectsPool ?? projectsPool],
        inputs && result.analysis ? graftRules(buildEvidenceMap(result.analysis,inputs.masterCvText,inputs.projectsPool,inputs.claims)) : runGrafts
      )
    );
    setLiveRetired({
      cv: findRetired([payload?.profile?.tagline ?? previewHeadline, cvText, ...(payload?.projectsMeta ?? []).map((p) => p.name)].join("\n"), preferences.retiredClaims),
      letter: findRetired(letter ?? result.coverLetter ?? "", preferences.retiredClaims),
    });
    if (payload) {
      const sections = { summary: payload.summary, skills: payload.skills, experience: payload.experience, projects: payload.projects };
      const profileLike = payload.profile ? { ...payload.profile, projects: payload.projectsMeta } : null;
      const q = qualityReport(sections, profileLike, letter ?? result.coverLetter ?? "", companyOf(result.analysis), payload.targetPages);
      setLiveQuality(q);
      // The style's own format check on the preview as edited (lib/styleCheck),
      // for a style that has one; the page count is the estimate's honest read.
      setLiveStyleCheck(
        rules.check
          ? checkStyle(rules, {
              sections,
              profile: profileLike,
              coverLetter: letter ?? result.coverLetter ?? "",
              pages: q.pages.overBudget ? Math.max(3, Math.round(q.pages.pages)) : Math.min(2, Math.max(1, Math.round(q.pages.pages))),
            })
          : null
      );
    }
  }

  // The claims check of a set of sections, exactly as recheckClaims() runs it
  // on the preview: the CV part and the letter (which may quote the posting).
  function claimCheckOf(sec: { summary: string; skills: string; experience: string; projects: unknown; coverLetter: string }): ClaimCheck {
    // The run's style decides how the skills block is read (lib/formatStyles).
    const shape = STYLE_RULES[normalizeFormatStyle(result?.formatStyle)].skills;
    return checkClaims(
      [
        { where: "cv", text: tailoredSectionsText(sec, shape), experience: sec.experience, skills: sec.skills, skillsShape: shape },
        { where: "coverLetter", text: sec.coverLetter, extraSources: [resultJd ?? jobDescription] },
      ],
      claims,
      [masterCvText, projectsPool],
      runGrafts
    );
  }

  // "Fix it": send the document AS EDITED to /api/fix-claims, which trims the
  // flagged words exactly, rewrites what is left in one model call with the
  // job's terms in view, and removes anything that still fails — so the
  // result always passes. No tailor credit is spent. The fixed text replaces
  // the run (and its saved workspace); Undo restores the text as it was.
  // The document as edited, in the pipeline's format, as the Applied snapshot
  // reads it: "Role | Company | Date" header lines, and the letter without the
  // date line the preview puts on top.
  function editedSections() {
    const payload = previewRef.current?.collectPayload() ?? null;
    const letter = coverRef.current?.collectText() ?? null;
    const experience = payload
      ? payload.experience
          .split("\n")
          .map((line) => {
            const m = /^@@JOB@@(.*)@@(.*)$/.exec(line);
            return m ? [m[1].trim(), m[2].trim()].filter(Boolean).join(" | ") : line;
          })
          .join("\n")
      : result?.experience ?? "";
    return {
      summary: payload ? payload.summary : result?.summary ?? "",
      skills: payload ? payload.skills : result?.skills ?? "",
      experience,
      projects: (payload ? payload.projects : result?.projects ?? {}) as Record<string, string[]>,
      coverLetter: letter !== null ? letter.replace(/^\s*\d{1,2} [A-Z][a-z]+ \d{4}\s*(?:\n|$)/, "") : result?.coverLetter ?? "",
    };
  }

  async function fixClaims() {
    if (!result || fixingClaims) return;
    const sections = editedSections();
    setFixingClaims(true);
    setClaimFixError("");
    try {
      const res = await fetch("/api/fix-claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sections,
          cvText: masterCvText,
          projectsPool: projectsPool || undefined,
          claims,
          jobDescription: resultJd ?? jobDescription,
          analysis: result.analysis,
          // The run's format style: the repair reads the skills block by it.
          formatStyle: normalizeFormatStyle(result.formatStyle),
          ...(isUnlimited ? { provider } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const fixed = data?.sections;
      if (!res.ok || !fixed || typeof fixed !== "object") {
        setClaimFixError(
          typeof data?.error === "string" ? data.error : "Couldn't fix the flagged claims just now. Edit the highlighted text instead — the re-check is free."
        );
        return;
      }
      const next = {
        summary: typeof fixed.summary === "string" ? fixed.summary : sections.summary,
        skills: typeof fixed.skills === "string" ? fixed.skills : sections.skills,
        experience: typeof fixed.experience === "string" ? fixed.experience : sections.experience,
        projects: fixed.projects && typeof fixed.projects === "object" ? (fixed.projects as Record<string, string[]>) : sections.projects,
        coverLetter: typeof fixed.coverLetter === "string" ? fixed.coverLetter : sections.coverLetter,
      };
      // The same check the page runs on every edit, on the fixed text.
      const check = claimCheckOf(next);
      setPreFixResult({ ...result, ...sections, coverLetter: result.coverLetter ? sections.coverLetter : result.coverLetter, claimCheck: claimCheckOf(sections) });
      setResult({ ...result, ...next, coverLetter: result.coverLetter ? next.coverLetter : result.coverLetter, claimCheck: check });
      setLiveCheck(null);
    setLiveRetired(null);
      setLiveRetired(null);
      setLiveQuality(null);
      setLiveStyleCheck(null);
      setPreviewKey((k) => k + 1);
      setClaimFixReport({
        changes: Array.isArray(data.changes) ? (data.changes as RepairChange[]) : [],
        model: data.model && typeof data.model === "object" ? data.model : null,
        passed: !check.blocking,
      });
    } catch {
      setClaimFixError("Couldn't reach the server to fix the claims. Edit the highlighted text instead — the re-check is free.");
    } finally {
      setFixingClaims(false);
    }
  }

  // "Swap" under the results: one other pool project written for this job, and only the
  // projects section changes. The rest of the document stays as edited.
  async function swapProject(index: number, cardId: string, onePage: boolean) {
    if (!result || swapBusy) return;
    setSwapBusy(true);
    setSwapError("");
    setSwapNote("");
    try {
      const res = await fetch("/api/swap-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId,
          cards: preferences.projectCards,
          cvText: masterCvText,
          analysis: result.analysis,
          claims,
          retiredClaims: preferences.retiredClaims,
          formatStyle: result.formatStyle,
          includeRightToWorkOnCv: preferences.includeRightToWorkOnCv,
          onePage,
          index,
          ...(isUnlimited ? { provider } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.project) {
        setSwapError(typeof data.error === "string" ? data.error : "Couldn't swap that project. Your CV is unchanged.");
        return;
      }
      const selected = [...(result.selectedProjects ?? [])];
      selected[index] = data.project;
      const used = [...(result.projectsUsed ?? [])];
      used[index] = data.used;
      const edited = editedSections();
      const next = { ...edited, projects: { ...edited.projects, [String(index)]: data.project.bullets as string[] } };
      // The search-visibility figure reads the new text; the model's notes on it stay.
      const terms = (result.analysis ?? {}) as { top_15_ats_keywords?: unknown; required_skills?: unknown };
      const text = tailoredSectionsText(next, SKILLS_SHAPE[normalizeFormatStyle(result.formatStyle)]);
      const coverage = matchCoverage(text, terms.top_15_ats_keywords);
      const required = matchCoverage(text, terms.required_skills);
      const atsScore = coverage.total > 0 ? reconcileAtsScore(result.atsScore, coverage, required.total > 0 ? required : null) : result.atsScore;
      setResult({ ...result, ...next, coverLetter: result.coverLetter ? next.coverLetter : result.coverLetter, selectedProjects: selected, projectsUsed: used, atsScore, claimCheck: claimCheckOf(next) });
      setLiveCheck(null);
      setLiveRetired(null);
      setLiveQuality(null);
      setLiveStyleCheck(null);
      setPreviewKey((k) => k + 1);
      const techLeftOut = Array.isArray(data.techLeftOut) && data.techLeftOut.length > 0 ? ` Left off its tech line, because your skill levels list marks them as learning: ${data.techLeftOut.join(", ")}.` : "";
      setSwapNote(`${typeof data.modelError === "string" ? `${data.modelError} ` : ""}Swapped in ${data.used.name}.${techLeftOut} Your edits to the summary, skills, experience, bullets and letter are kept; edits to your header or project titles go back. Your cover letter was not rewritten, so check what it says about your projects.`);
    } catch {
      setSwapError("Couldn't reach the server. Your CV is unchanged.");
    } finally {
      setSwapBusy(false);
    }
  }

  function undoClaimFix() {
    if (!preFixResult) return;
    setResult(preFixResult);
    setPreFixResult(null);
    setClaimFixReport(null);
    setLiveCheck(null);
    setLiveRetired(null);
    setLiveQuality(null);
    setPreviewKey((k) => k + 1);
  }

  // The preview's own "Fix it" button (beside the blocked Download) is
  // handled here, on the wrapper, so CvPreview gets no callback prop.
  function onPreviewClick(e: React.MouseEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement;
    if (t.closest("[data-applied]")) void handleApplied();
    else if (t.closest("[data-new-job]")) startNewJob();
  }
  // An edit in either preview after the save (the form-question box sits in the same wrapper,
  // so only an editable document counts).
  function onPreviewInput(e: React.FormEvent<HTMLDivElement>) {
    if (draft && (e.target as HTMLElement).isContentEditable) {
      const payload = previewRef.current?.collectPayload(true);
      const edited: Result = {...draft,coverLetter:coverRef.current?.collectText(true) ?? draft.coverLetter,
        ...(payload ? {summary:payload.summary,skills:payload.skills,
          headline:payload.profile?.tagline ?? draft.headline,
          experience:payload.experience.replace(/^@@JOB@@(.*?)@@(.*)$/gm,"$1 | $2"),projects:payload.projects,
          previewStudies:payload.profile ? {education:payload.profile.education,certifications:payload.profile.certifications} : undefined,
        } : {})};
      // Automatic polish and the restore buttons also dispatch input events.
      // Only actual typing/pasting can turn a new discrepancy into a warning.
      const previous = new Set(facts?.issues.map(i => i.key));
      const typed = e.nativeEvent.isTrusted && e.nativeEvent instanceof InputEvent;
      const current = factsFor({...edited,confirmedFacts:[]}).issues;
      edited.manualFacts = current.filter(i => i.manual || (typed && !previous.has(i.key))).map(i => i.key);
      edited.confirmedFacts = draft.confirmedFacts?.filter(k => current.some(i => i.key === k));
      rememberPreview(edited);
    }
    if (appliedState !== "saved" && appliedState !== "already") return;
    if ((e.target as HTMLElement).isContentEditable) setEditedAfterSave(true);
  }

  // Paint the flagged figures and skills onto the editable previews with the
  // CSS Custom Highlight API: nothing is injected into the contentEditable
  // DOM the downloads read from. Browsers without it just get the list.
  useEffect(() => {
    if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
    const registry = (CSS as unknown as { highlights: { set(n: string, h: unknown): void; delete(n: string): void } }).highlights;
    const HighlightCtor = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (!HighlightCtor) return;
    // The ::highlight() rule lives here, not in globals.css: Turbopack's CSS
    // parser rejects the pseudo-element, and only browsers with the API
    // ever reach this line.
    if (!document.getElementById("claimHighlightStyle")) {
      const style = document.createElement("style");
      style.id = "claimHighlightStyle";
      style.textContent = "::highlight(claimViolation){background-color:var(--danger-dim);color:var(--danger);text-decoration:underline wavy;}";
      document.head.appendChild(style);
    }
    const needles = [
      ...(activeCheck?.numberViolations.filter((n) => n.kind === "absent" || n.kind === "combined").map((n) => n.figure) ?? []),
      ...(activeCheck?.skillViolations.filter((s) => s.rule === "not_in_cv").map((s) => s.skill) ?? []),
    ]
      .map((s) => s.toLowerCase().trim())
      .filter((s) => s.length >= 2);
    if (needles.length === 0) {
      registry.delete("claimViolation");
      return;
    }
    const roots = [previewRef.current?.getRoot(), coverRef.current?.getRoot()].filter((r): r is HTMLDivElement => !!r);
    const ranges: Range[] = [];
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const text = (node.textContent || "").toLowerCase();
        for (const needle of needles) {
          let at = text.indexOf(needle);
          while (at >= 0) {
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + needle.length);
            ranges.push(range);
            at = text.indexOf(needle, at + needle.length);
          }
        }
      }
    }
    registry.set("claimViolation", new HighlightCtor(...ranges));
    return () => registry.delete("claimViolation");
  }, [activeCheck, result]);

  // Every change to the JD box goes through here, typed or imported. The
  // gate's analysis was computed for the PREVIOUS JD text — reusing it against
  // an edited JD would show a stale keyword match and let /api/tailor skip
  // Step 1 for the wrong job.
  function changeJobDescription(text: string) {
    setJobDescription(text);
    if (preCheck || gateAnalysis) {
      setPreCheck(null);
      setGateAnalysis(null);
      setGateExtras(null);
      setGateError("");
    }
    // If the JD changes significantly (paste of a new posting), clear the previous
    // result so the old job title and company never show alongside the new JD.
    // Small edits (typo corrections) do not clear the preview.
    if (result && resultJd !== null) {
      const trimmed = text.trim();
      const prevJd = resultJd.trim();
      const lengthChange = Math.abs(trimmed.length - prevJd.length);
      const prefixMatches = trimmed.slice(0, 60) === prevJd.slice(0, 60);
      if (lengthChange > 20 && !prefixMatches) {
        setResult(null);
        setResultJd(null);
        setResultSource(null);
        clearPolish();
      }
    }
  }

  // "Import": the link → /api/jd/fetch (read server side, never the clipboard) → the posting into the JD box. A
  // failure says so and leaves the box exactly as it was.
  async function handleImport(urlOverride?: string) {
    const url = (typeof urlOverride === "string" ? urlOverride : importUrl).trim();
    if (!url || importing) return;
    // The home form can also pass a pasted description through setup.
    if (typeof urlOverride === "string" && !isJobLink(url)) {
      if (jobDescription.trim() && jobDescription.trim() !== url && !(await confirm({
        title: "Replace the job description?",
        message: "Replace the current job description with the one you pasted?",
        confirmLabel: "Replace",
        cancelLabel: "Keep mine",
      }))) return;
      setImportError(null);
      setImportedJob(null);
      setImportUrl("");
      changeJobDescription(url.slice(0, MAX_JD_CHARS));
      return true;
    }
    if (typeof urlOverride === "string") setImportUrl(url);
    setImporting(true);
    setImportError(null);
    try {
      const res = await fetch("/api/jd/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      // A platform error page is HTML, not JSON — read it defensively.
      const data = (await res.json().catch(() => null)) as (Partial<ImportedJob> & { error?: string }) | null;
      if (!res.ok || !data || typeof data.description !== "string" || !data.description.trim()) {
        const detail = typeof data?.error === "string" ? data.error : "";
        setImportError(res.status === 429 && detail ? { message: detail, detail: "" } : { message: IMPORT_FAILED, detail });
        return;
      }
      const job: ImportedJob = {
        companyFromAddress: data.companyFromAddress === true,
        company: typeof data.company === "string" ? data.company : "",
        title: typeof data.title === "string" ? data.title : "",
        location: typeof data.location === "string" ? data.location : "",
        description: data.description.slice(0, MAX_JD_CHARS),
        applyUrl: typeof data.applyUrl === "string" ? data.applyUrl : "",
        source: typeof data.source === "string" && data.source in SOURCE_LABELS ? SOURCE_LABELS[data.source as JobSource] : "the link",
        questions: data.questions,
      };
      if (
        jobDescription.trim() && jobDescription.trim() !== url &&
        jobDescription.trim() !== job.description.trim() &&
        !(await confirm({
          title: "Replace the job description?",
          message: `The box already holds a job description. Replace it with the job description imported from ${job.source}?`,
          confirmLabel: "Replace",
          cancelLabel: "Keep mine",
        }))
      ) {
        return;
      }
      changeJobDescription(job.description);
      setImportedJob(job);
      return true;
    } catch {
      setImportError({ message: IMPORT_FAILED, detail: "" });
    } finally {
      setImporting(false);
    }
  }

  // FT-2: build a free cover letter from the smart-match evidence (no AI, no credit).
  async function runFreeLetter() {
    if (freeLetterLoading || !result) return;
    setFreeLetterLoading(true);
    setFreeLetterError("");
    try {
      const res = await fetch("/api/tailor/letter-smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cvText: masterCvText,
          jobDescription: resultJd ?? jobDescription,
          selected: result.selectedProjects?.map(project => project.name),
          evidenceIds: Array.isArray(result.evidenceIds) ? result.evidenceIds : [],
          roleTitle: realValue(result.analysis?.role_title) || "",
          companyName: realValue(result.analysis?.company_name) || "",
          boardCompany: boardFor(resultJd ?? jobDescription)?.company,
          companyFromAddress: boardFor(resultJd ?? jobDescription)?.companyFromAddress,
          profileName: displayProfile?.name || "",
          whyCompany: null,
          rtwStatement: result.rightToWork?.statement ?? null,
          template: "corporate",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFreeLetterError(data.error || "Could not write the letter. Try again.");
        return;
      }
      if (typeof data.letter === "string" && data.letter.trim()) {
        const letterReport = data.retiredClaims;
        const retiredClaims = letterReport ? {
          ...mergeReports(result.retiredClaims ?? {removed: [], replaced: []}, letterReport),
          remaining: letterReport.remaining,
          locations: [...(result.retiredClaims?.locations ?? []), ...letterReport.locations],
        } : result.retiredClaims;
        setResult({ ...result, coverLetter: result.whyCompany ? withReason(data.letter, result.whyCompany) : data.letter, retiredClaims });
      }
    } catch {
      setFreeLetterError("Could not reach the server. Check your connection.");
    } finally {
      setFreeLetterLoading(false);
    }
  }

  // The one thing no tool can write for the user: why this employer. Their words, unchanged.
  function addReason(line: string) {
    if (!result?.coverLetter) return;
    const letter = (coverRef.current?.collectText(true) ?? result.coverLetter).replace(/^\s*\d{1,2} [A-Z][a-z]+ \d{4}\s*(?:\n|$)/, "");
    const coverLetter = withReason(letter, line, result.whyCompany);
    setResult({ ...result, coverLetter, whyCompany: withReason("", line) });
    setPreviewKey((k) => k + 1);
  }

  function startFreePractice() {
    if (!result) return;
    const company = realValue(result.analysis?.company_name) || undefined;
    setFreePracticeQuestions(practiceQuestionsForResult({
      jobDescription: resultJd || jobDescription,
      experience: result.experience ?? "",
      projects: result.projects,
      company,
    }));
  }

  async function handleApplied(force = false) {
    if (!result) return;
    // First click: anything worth a second look stops here with the reasons;
    // "Save anyway" calls back with force. Nothing blocks, a duplicate lookup
    // is one free GET, and a lookup failure never stops the save.
    if (!force) {
      setAppliedChecking(true);
      let duplicate = null;
      try {
        const company = realValue(result.analysis?.company_name);
        const role = realValue(result.analysis?.role_title);
        if (company && role) {
          const listRes = await fetch("/api/applications");
          const list = listRes.ok ? await listRes.json().catch(() => ({})) : {};
          const rows = Array.isArray(list.applications) ? (list.applications as { id: string; company_name: string; role: string; date_applied?: string; status?: string }[]) : [];
          duplicate = findDuplicateApplication(rows, { company_name: company, role });
        }
      } catch {
        /* the save goes ahead without the duplicate check */
      }
      setAppliedChecking(false);
      const reasons = sendConfirmReasons({ band: result.atsScore?.band ?? null, read: result.gatesSummary?.read ?? null, duplicate });
      if (reasons.length) {
        setAppliedConfirm(reasons);
        return;
      }
    }
    setAppliedConfirm(null);
    // Workspaces saved before session ids existed restore without one; mint
    // it now so the save effect persists it and a second click still dedupes.
    const sid = tailorSessionId ?? crypto.randomUUID();
    if (sid !== tailorSessionId) setTailorSessionId(sid);
    const analysis = result.analysis;
    const today = new Date();
    // What the run was actually tailored from (the research brief for an
    // outreach run), not whatever is sitting in the JD box right now.
    const jdForRow = resultJd ?? jobDescription;
    // The import's company and title stand in only for the posting it read.
    const importedFor = importedJob && importedJob.description.trim() === jdForRow.trim() ? importedJob : null;

    const employer = advertEmployer(importedFor?.company, analysis?.company_name, jdForRow, analysis?.role_title, importedFor?.companyFromAddress) || "Unknown company";

    // Snapshot the document AS EDITED in the preview — the tracker should hold
    // the CV that was actually sent, not the raw pipeline output. The @@JOB@@
    // wire markers go back to plain "Role | Company | Date" lines, the format
    // every renderer of this snapshot expects.
    const edited = previewRef.current?.collectPayload() ?? null;
    const editedExperience = edited
      ? edited.experience
          .split("\n")
          .map((line) => {
            const m = /^@@JOB@@(.*)@@(.*)$/.exec(line);
            return m ? [m[1].trim(), m[2].trim()].filter(Boolean).join(" | ") : line;
          })
          .join("\n")
      : null;

    setAppliedState("saving");
    setAppliedError("");
    try {
      const res = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: employer,
          role: realValue(analysis?.role_title) || importedFor?.title || "Unknown role",
          cv_reference: buildFileBaseName(displayProfile, analysis, "CV"),
          tailor_session_id: sid,
          status: "applied",
          source: "tailored",
          logged_by: "you",
          ...(force ? { force: true, force_reason: "Confirmed on the Tailor page" } : {}),
          // The JD's literal figure with its unit ("£480 per day"),
          // "Voluntary (unpaid)", or an explicit "Not Specified".
          salary: salaryFromJd(jdForRow),
          date_applied: localIsoDate(today),
          followup_date: localIsoDate(addDays(today, 7)),
          // Generated talking points ride along into the tracker row for
          // interview prep. The API rejects (not truncates) over-long notes,
          // so the combined text is sliced to the cap client-side.
          notes: [buildAppliedNotes(result.atsScore), talkingPoints && `— Interview talking points —\n${talkingPoints}`]
            .filter(Boolean)
            .join("\n\n")
            .slice(0, MAX_APPLIED_NOTES_CHARS),
          job_description: jdForRow.slice(0, 15_000),
          // The CV as generated, with the profile and section order it was
          // rendered with, so the tracker shows this exact document later.
          tailored_cv: {
            summary: edited?.summary || result.summary || "",
            skills: edited?.skills || result.skills || "",
            experience: editedExperience || result.experience || "",
            projects: edited?.projects ?? result.projects ?? {},
            profile: edited?.profile
              ? { ...edited.profile, projects: edited.projectsMeta }
              // Preview not mounted: fall back to the profile the document
              // rendered with — in pool mode that carries the selected
              // projects, not the master CV's, and Right to Work only when
              // the switch is on.
              : displayProfile,
            sectionOrder: edited ? edited.sectionOrder : runSectionOrder,
            // Prompt 13: the page count this CV was sent at (the download's
            // own estimate) and how old the posting was, read off the JD.
            ...(pagesRef.current !== null ? { pages: Math.max(1, Math.round(pagesRef.current)) } : {}),
            ...((): { postingAgeDays?: number } => {
              const age = postingAgeDays(jdForRow, localIsoDate(today));
              return age === null ? {} : { postingAgeDays: age };
            })(),
            // The letter as it stands in the preview — edits included, date
            // line first — so the tracker holds it as sent. And the role's
            // terms: the server scores this exact snapshot against them, so
            // the stored figures are re-derivable from the stored document.
            coverLetter: coverRef.current?.collectText() ?? result.coverLetter ?? "",
            ats: {
              keywords: analysis?.top_15_ats_keywords ?? [],
              required: analysis?.required_skills ?? [],
            },
            // The eligibility read this run was made under, for the
            // tracker's "what's working" view.
            ...(result.gatesSummary ? { gates: result.gatesSummary } : {}),
            // The format style this run was made with, and its format check as
            // the page last ran it on the edited preview (lib/styleCheck).
            ...(result.formatStyle ? { formatStyle: normalizeFormatStyle(result.formatStyle) } : {}),
            ...((liveStyleCheck ?? result.styleCheck) ? { styleCheck: liveStyleCheck ?? result.styleCheck } : {}),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!force && (data.errorType === "duplicate" || data.errorType === "company_cap")) {
          setAppliedState("idle");
          setAppliedConfirm([typeof data.message === "string" ? data.message : "This company is already in your tracker."]);
          return;
        }
        setAppliedState("error");
        setAppliedError(data.message || data.error || "Couldn't save to Applications. Try again.");
        return;
      }
      setAppliedState(data.alreadySaved ? "already" : "saved");
      // Saved, but without the CV snapshot (database migration pending).
      const companyNote = data.companyWarning && typeof data.companyWarning.message === "string" ? data.companyWarning.message : "";
      setAppliedNotice([typeof data.warning === "string" ? data.warning : "", companyNote].filter(Boolean).join(" "));
      // The result stays: the user downloads the CV, copies the letter and the form
      // answers from it next (Chunk 24; the workspace used to empty here). "Saved to
      // tracker" links to the row, and the tracker opens on it (lib/justSaved).
      const savedId = typeof data.id === "string" ? data.id : null;
      setAppliedId(savedId);
      setAppliedResult(result);
      setEditedAfterSave(false);
      if (savedId) {
        writeJustSaved(userId, {
          id: savedId,
          company: employer,
          role: realValue(analysis?.role_title) || importedFor?.title || "Unknown role",
          status: "Applied",
          at: today.getTime(),
        });
      }
    } catch {
      setAppliedState("error");
      setAppliedError("Couldn't reach the server. Try again.");
    }
  }

  function clearPolish() {
    setPolishResult(null);
    setPolishUndone(new Set());
    setPolishError("");
    setPolishProgress(null);
  }

  // Empty the workspace: result, its JD, session, gate and quality state.
  function clearRun() {
    clearPolish();
    setResult(null);
    setResultJd(null);
    setResultSource(null);
    setTailorSessionId(null);
    setLiveQuality(null);
    setClaimFixReport(null);
    setClaimFixError("");
    setPreFixResult(null);
    setAppliedError("");
    setAppliedNotice("");
    setAppliedConfirm(null);
    setAppliedId(null);
    setAppliedResult(null);
    setEditedAfterSave(false);
    setPreCheck(null);
    setGateAnalysis(null);
    setGateExtras(null);
  }
  function clearResult() {
    setRunPool(null);
    clearRun();
    setAppliedState("idle");
  }
  // After a save: the CV, letter and posting are on the tracker, so the workspace empties for
  // the next posting and the job box takes the focus.
  function startNewJob() {
    clearResult();
    setJobDescription("");
    setImportedJob(null);
    requestAnimationFrame(() => {
      const box = document.getElementById("jd");
      box?.scrollIntoView({ block: "center" });
      (box as HTMLTextAreaElement | null)?.focus({ preventScroll: true });
    });
  }

  // Stable reference so React.memo on CvPreview can skip re-renders when only the JD
  // textarea or other unrelated state changes. Only rebuilds when result changes.
  const cvData = useMemo(() => ({
    summary: result?.summary,
    skills: result?.skills,
    experience: result?.experience,
    projects: result?.projects as any,
  }), [result]);

  // The score card's "Before tailoring" line (lib/scoreChange): the pre-check's figure,
  // the same matcher over the same terms read over the master CV, beside the result's.
  const beforeAfter = useMemo(() => {
    if (!result?.atsScore?.keyword_coverage || !result.analysis || !masterCvText) return null;
    const shown = /^(\d+)\s*\/\s*\d+$/.exec(result.atsScore.keyword_coverage.trim());
    const text = tailoredSectionsText(
      { summary: result.summary, skills: result.skills, experience: result.experience, projects: result.projects },
      SKILLS_SHAPE[normalizeFormatStyle(result.formatStyle)]
    );
    return scoreChange(masterCvText, text, result.analysis.top_15_ats_keywords, shown ? Number(shown[1]) : null);
  }, [result, masterCvText]);

  // Pool mode: the profile the document renders with. When the run selected
  // projects from the user's pool, those replace the master-CV projects —
  // CvPreview, both downloads (via collectPayload's projectsMeta) and the
  // Applied snapshot all read from this one derivation. MUST stay a useMemo
  // keyed on [profile, result]: CvPreview is React.memo-wrapped precisely so
  // parent re-renders (e.g. typing in the JD box) don't reset contentEditable
  // edits, and a fresh object per render would defeat that.
  const displayProfile = useMemo<Profile | null>(() => {
    // A card keeps its place even with no bullets: results stay keyed by index.
    const fromCards = Array.isArray(result?.projectsUsed);
    const sel = Array.isArray(result?.selectedProjects)
      ? result.selectedProjects.filter(
          (s) => s && typeof s.name === "string" && s.name.trim() && Array.isArray(s.bullets) && (fromCards || s.bullets.length > 0)
        )
      : [];
    // Right to Work is dropped here unless the Customize switch is on
    // (lib/preferences), so preview, downloads (via the preview's DOM read),
    // the page estimate and the Applied snapshot all see one document.
    // The run's header line (lib/headline) stands in for the extracted tagline.
    const headline = typeof result?.headline === "string" && result.headline.trim() ? result.headline.trim() : "";
    const withHeadline = <T extends Profile | null>(p: T): T => (p ? {
      ...p, ...result?.previewStudies, tagline: headline || p.tagline,
      location: documentLocation(p.location, result?.workplace || resultJd || "", eligibility?.location.relocateOk),
    } : p);
    // Each project's GitHub / live links (lib/projectLinks): what the user
    // saved on Customize, else the addresses the master CV or pool give.
    const linkSources = [masterCvText, projectsPool];
    // A project keeps the label its own CV gives it (lib/projectLabels), on every run.
    const labels = projectLabels(masterCvText, projectsPool);
    // ... and the user's list holds on what the preview cannot edit (lib/retiredClaims).
    const withLabels = <T extends Profile | null>(p: T): T => (p ? { ...applyRetiredToProfile(p, preferences.retiredClaims), projects: documentProjects(withProjectLabels(applyRetiredToProfile(p.projects, preferences.retiredClaims), labels), preferences.retiredClaims) } : p);
    if (sel.length === 0) {
      const read = profileForDocument(profile, preferences, eligibility);
      const linked = withProjectLinks(read && { ...read, projects: placeOriginals(masterCvText, read.projects) }, preferences, linkSources);
      const order = result?.profileOrder;
      return withLabels(withHeadline(linked && order && order.length === linked.projects.length
        ? { ...linked, projects: order.map(i => linked.projects[i]) } : linked));
    }
    // A pool can exist without an extracted profile; render the selection on
    // an empty-but-well-formed base rather than dropping it.
    const base = withHeadline(profileForDocument(profile ?? normalizeProfile({}), preferences, eligibility));
    const selectedNames = sel.map((s) => s.name!.trim());
    return withLabels({
      ...base,
      projects: sel.map((s) => ({
        // "Name | Date" is the stored project-name format splitTrailingDate
        // re-splits on render (date right-aligned, same as master projects).
        name: s.date?.trim() ? `${s.name!.trim()} | ${s.date.trim()}` : s.name!.trim(),
        // A card's label is printed as the user wrote it (lib/projectLabels).
        ...(fromCards ? { labelFixed: true } : {}),
        tech: s.tech?.trim() || "",
        links: (() => {
          const own = profile?.projects.find((p) => projectKey(p.name) === projectKey(s.name))?.links;
          const card = preferences.projectCards.find((c) => c.id === (s as { cardId?: string }).cardId);
          return card
            ? poolCardLinks(card, preferences.projectCards, own, preferences.projectLinks, linkSources, selectedNames)
            : linksForProject(s.name!.trim(), own, preferences.projectLinks, linkSources, selectedNames);
        })(),
        originalBullets: [],
      })),
    });
  }, [profile, result, resultJd, preferences, eligibility, masterCvText, projectsPool]);

  // Compare the document about to be downloaded, including restored edits.
  // Never write a preview correction back to the user's saved profile.
  const [liveDraft, setLiveDraft] = useState<{base: Result; edited: Result} | null>(null);
  const draft = result && liveDraft?.base === result ? liveDraft.edited : result;
  function factsFor(value: Result) {
    const recorded = value.bulletChanges?.experience?.roles;
    return checkDraft({ master: masterCvText, pool: projectsPool, evidence: value.madeFrom ? { edited: value.madeFrom !== cvFingerprint(masterCvText) } : Array.isArray(recorded) ? { then: recorded } : null,
      projectList: [...(profile?.projects ?? []), ...preferences.projectCards].map(p => p.name), projects: displayProfile?.projects ?? [],
      manual: value.manualFacts, confirmed: value.confirmedFacts, doc: {
      ...value, headline: value.headline ?? displayProfile?.tagline,
      education: value.previewStudies?.education ?? displayProfile?.education,
      certifications: value.previewStudies?.certifications ?? displayProfile?.certifications,
    } });
  }
  const facts = useMemo(() => draft ? factsFor(draft) : undefined, [draft, masterCvText, projectsPool, profile, displayProfile, preferences.projectCards]);
  const factsReason = facts?.held ? "Check the details above against your main CV before downloading." : undefined;
  function rememberPreview(edited: Result) {
    if (!result) return;
    setLiveDraft({base: result, edited});
    if (userId && tailorSessionId) {
      saveWorkspace(userId+"/preview/"+tailorSessionId,{jobDescription,result:edited,ranProvider,tailorSessionId,resultJd,resultSource,research,researchUrl:companyUrl||null,appliedId});
    }
  }
  function confirmFact(key:string) {
    if (!draft || !facts?.issues.some(i => i.confirm && i.key === key)) return;
    rememberPreview({...draft, confirmedFacts:[...(draft.confirmedFacts ?? []),key]});
  }
  const letterBlocked = claimsHeld || !!factsReason || staleRun || !!retiredLetterReason || (letterUnchecked && !letterAttested);
  const letterReason: string | undefined =
    (claimsHeld ? CLAIMS_CHECK_FAILED : undefined) ?? factsReason ?? (staleRun ? STALE_REASON : undefined) ?? retiredLetterReason ?? (letterUnchecked && !letterAttested ? "The fact check did not run on this letter — read every sentence and tick the box to confirm it is true." : undefined);

  // Deterministic quality read (lib/quality) of what is on screen: the page
  // estimate the download layout implies, content repeated across sections,
  // bullets with no evidence, filler words. Never blocks; it says what to fix.
  // 2 by default, 1 when the user chose a one-page CV (Customize) — the page
  // target the estimate, the preview and the downloads all use.
  // The user's choice, else one page early in a career (the stated years,
  // or a graduate scheme) — the same resolution the tailor route made.
  const onePageTarget: 1 | 2 = pageTargetFor(preferences, { yearsExperience: eligibility?.yearsExperience ?? null, graduate: graduateRun });
  const quality: QualityReport | null = useMemo(() => {
    if (liveQuality) return liveQuality;
    if (!result) return null;
    return qualityReport(
      { summary: result.summary, skills: result.skills, experience: result.experience, projects: result.projects },
      displayProfile,
      result.coverLetter,
      companyOf(result.analysis),
      onePageTarget
    );
  }, [liveQuality, result, displayProfile, onePageTarget]);
  useEffect(() => {
    pagesRef.current = quality ? quality.pages.pages : null;
  }, [quality]);
  // The style's format check to show: the preview's re-run, else the run's own.
  const styleCheck: StyleCheckItem[] | null = result ? (liveStyleCheck ?? result.styleCheck ?? null) : null;
  const styleLabel = result ? FORMAT_STYLE_LABELS[normalizeFormatStyle(result.formatStyle)] : FORMAT_STYLE_LABELS.ukji;
  // The user chose one page and the edited document runs over it.
  const overOnePage = !!quality && onePageTarget === 1 && quality.pages.pages > 1;
  // "Projects: Auto (2) · Most relevant", with a way to change one run (lib/projectPool).
  const poolRunSettings = runPool ?? preferences.projectPoolSettings;
  const poolRunCount = resolveCount(poolRunSettings, { pageTarget: onePageTarget, roles: parseMasterExperience(masterCvText).length }, preferences.projectCards.length);
  const poolRunLine = preferences.projectCards.length === 0 ? null : (
    <PoolRunLine settings={poolRunSettings} count={poolRunCount} onChange={setRunPool} />
  );
  const qualityIssues = quality
    ? (quality.pages.overBudget ? 1 : 0) +
      (overOnePage && !quality.pages.overBudget ? 1 : 0) +
      quality.duplicates.length +
      (quality.weakBullets.length > 0 ? 1 : 0) +
      (quality.inflation.length > 0 ? 1 : 0) +
      (quality.boltOns.length > 0 ? 1 : 0) +
      (quality.placeholders.length > 0 ? 1 : 0) +
      (quality.longBullets.length > 0 ? 1 : 0) +
      (quality.repeats.length > 0 ? 1 : 0)
    : 0;

  // Focus leaving a preview re-reads both notices when either has something
  // to say. Declared after the memos it reads (React Compiler rule).
  function onPreviewBlur() {
    if (!result) return;
    setTimeout(recheckClaims, 0);
  }

  // Same placeholder-scrubbed view of the finished run's analysis, for the
  // results context row.
  const resultInfo = useMemo(() => {
    const role = realValue(result?.analysis?.role_title);
    const company = realValue(result?.analysis?.company_name);
    return role || company ? { role, company } : null;
  }, [result]);

  // Steps that quietly failed this run — named honestly instead of rendering
  // as blank sections the user might not notice until after they've applied.
  const partialIssues = useMemo(() => {
    if (!result) return [];
    const empty: string[] = [];
    if (!result.summary?.trim()) empty.push("summary");
    if (!result.skills?.trim()) empty.push("skills");
    if (!result.experience?.trim()) empty.push("experience");
    if (!result.coverLetter?.trim()) empty.push("cover letter");
    const issues: string[] = [];
    if (empty.length > 0) {
      issues.push(`The ${empty.join(", ")} ${empty.length > 1 ? "sections" : "section"} came back empty this time.`);
    }
    if (!result.atsScore?.keyword_coverage) issues.push("Search-visibility scoring didn't complete.");
    // The server includes selectedProjects (possibly empty) whenever a pool
    // was sent — an empty array means the selection step failed and the
    // master-CV projects rendered instead.
    if (Array.isArray(result.selectedProjects) && result.selectedProjects.length === 0) {
      issues.push("We could not choose projects from your project list this time. Your main CV's projects are shown instead.");
    }
    return issues;
  }, [result]);

  // The search-visibility band, re-derived from the same "X/N" the score card
  // shows, so the verdict line and the edits heading can never disagree with
  // the number — including for a result saved before the server sent a band.
  const visibilityBand: VisibilityBand | undefined = (() => {
    if (!result?.atsScore) return undefined;
    const cov = parseCoverage(result.atsScore.keyword_coverage);
    return cov ? bandFor(cov.matched, cov.total) : result.atsScore.band;
  })();
  // One verdict on one screen: when the research panel scored this same
  // company, its Fit Score is authoritative and can only lower the band
  // (lib/visibilityVerdict combineWithFit). The line names the research verdict.
  const verdict: CombinedVerdict | undefined = (() => {
    if (!visibilityBand) return undefined;
    const fit = research?.fitScore;
    const total = typeof fit?.total === "number" ? fit.total : null;
    const sameCompany =
      total !== null && !!result?.analysis && companyNamesMatch(realValue(result.analysis.company_name), research?.profile?.company_name);
    return combineWithFit(visibilityBand, sameCompany && total !== null ? { total, tier: fit?.tier ?? "low" } : null);
  })();

  // The card's sentence and its lists (lib/scoreChange, Chunk 28): "Improved from
  // 7/15 to 9/15" when tailoring raised the count, and the Missing list split so
  // it never shows a term the free check did not list as missing.
  const edits = Array.isArray(result?.atsScore?.recommendations) ? result.atsScore.recommendations : [];
  const cardCopy = verdict ? scoreCardCopy(verdict.band, verdict.label, beforeAfter, edits.length > 0) : null;
  const missSplit = splitMisses(Array.isArray(result?.atsScore?.misses) ? result.atsScore.misses : [], beforeAfter);

  return {
    setError,
    setGateError,
    startNewJob,
    omittedCount,
    cvLoading,
    setupReadFailed,
    result,
    handleImport,
    importUrl,
    setImportUrl,
    importError,
    setImportError,
    loading,
    importing,
    importedJob,
    jobDescription,
    changeJobDescription,
    setImportedJob,
    shownTriage,
    usage,
    preCheck,
    handlePreCheck,
    gateLoading,
    poolRunLine,
    isUnlimited,
    provider,
    setProvider,
    runStyle,
    setStyleOverride,
    error,
    errorType,
    gateError,
    jdInfo,
    research,
    runFullTailor,
    gaps,
    savingGap,
    gapError,
    answerGap,
    answeredGaps: dismissedSkills.length,
    skipGaps: () => setSkipQuestions(true),
    gateInfo,
    researchBinding,
    gateExtras,
    seniorityBlocks,
    gateRead,
    formCheck,
    formStop,
    gateVerdicts,
    companyHits,
    companyBlocks,
    smartMode,
    coreGaps,
    gapBlocks,
    variants,
    variantPick,
    variantOverride,
    setVariantOverride,
    ranProvider,
    contactBlock,
    errorStep,
    runSmartMatch,
    runResearchCompany,
    gameRun,
    elapsed,
    playGame,
    resultInfo,
    staleRun,
    setJobDescription,
    resultJd,
    previewCv: downloadEvidence(draft, displayProfile),
    previewLetter: draft?.coverLetter ?? "",
    clearResult,
    partialIssues,
    quality,
    qualityIssues,
    overOnePage,
    recheckLatest,
    handleExtra,
    extrasLoading,
    pitchScript,
    talkingPoints,
    extrasError,
    appliedError,
    appliedConfirm,
    appliedState,
    handleApplied,
    setAppliedConfirm,
    appliedNotice,
    factGuardList,
    setFactGuardOk,
    factGuardRun,
    previewRef,
    editedAfterSave,
    appliedResult,
    claimsHeld,
    facts, factsReason, confirmFact,
    resultSource,
    runColdOutreachTailor,
    appliedChecking,
    appliedId,
    previewKey,
    cvData,
    displayProfile,
    onePageTarget,
    retiredCvReason,
    runSectionOrder,
    preferences,
    swapBusy,
    swapError,
    swapNote,
    swapProject,
    webGpuCapable,
    polishResult,
    polishLoading,
    polishProgress,
    setPolishLoading,
    setPolishError,
    setPolishProgress,
    masterCvText,
    masterCvUpdatedAt,
    editedSections,
    claims,
    projectsPool,
    runGrafts,
    setPolishResult,
    setPolishUndone,
    polishError,
    polishUndone,
    freeLetterError,
    runFreeLetter,
    addReason,
    letterIsComplete: (text?: string | null) => letterIsComplete(text, result?.whyCompany),
    freeLetterLoading,
    startFreePractice,
    freePracticeQuestions,
    setFreePracticeQuestions,
    coverRef,
    letterBlocked,
    letterReason,
    letterUnchecked,
    letterAttested,
    setAttestedFor,
    tailorSessionId,
    styleLabel,
    graduateLayout,
    setStandardOrderFor,
    styleCheck,
    beforeAfter,
    verdict,
    cardCopy,
    missSplit,
    companyUrl,
    setCompanyUrl,
    handleResearch,
    researchLoading,
    researchError,
    showAllOpenings,
    applyOpening,
    setShowAllOpenings,
    recipientName,
    setRecipientName,
    personalNote,
    setPersonalNote,
    coldEmail,
    coldEmailError,
    coldEmailCheck,
    copyColdEmail,
    emailCopied,
    workspaceReady,
    resultsRef,
    onPreviewBlur,
    onPreviewClick,
    onPreviewInput,
    eligibility,
    closeGame,
    confirmDialog
  };
}

export type TailorView = ReturnType<typeof useTailor>;
export { type TailorProvider, hasOwnNotice, formatDay, READ_LABEL, EVIDENCE_LABEL, PROVIDER_LABELS, supportSkippedText, clip, STALE_REASON, buildFileBaseName, realValue, skillLinesNotice, fastCheckText, MainCvText, FIT_COMPONENT_META, JobQueryPrefill };
