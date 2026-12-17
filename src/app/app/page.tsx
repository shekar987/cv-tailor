"use client";
import { Suspense, useState, useEffect, useMemo, useRef } from "react";
import { readMasterCV, readProfile, getUserSettings, importFromLocalStorageIfNeeded, saveClaims, type Profile } from "@/lib/cvStore";
import {
  jdQuality,
  summarizeGates,
  CATEGORY_LABEL,
  type Eligibility,
  type GateVerdict,
  type GateRead,
  type GatesSummary,
} from "@/lib/knockouts";
import { jobForPrefill, rememberPendingJob, setupRoute } from "@/lib/startRouting";
import { normalizeProfile } from "@/lib/profile";
import { companyNamesMatch } from "@/lib/companyMatch";
import { findDuplicateApplication, sendConfirmReasons, statusLabel } from "@/lib/tracker";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import CvPreview, { type CvPreviewHandle } from "../CvPreview";
import FormAnswers from "../FormAnswers";
import LocalTailorPanel from "../LocalTailorPanel";
import TriageBadge from "../TriageBadge";
import { triageJd, buildTriageProfile } from "@/lib/triage/jdTriage";
import CoverLetterPreview, { type CoverLetterPreviewHandle } from "../CoverLetterPreview";
import TailorGamePopup, { type TailorGameStatus } from "../TailorGamePopup";
import TailorProgressCard, { ChecksPassed, ResearchDisclosure } from "./CalmTailor";
import { gameForTailorCount, nextTailorCount } from "@/lib/games/pick";
import type { GameKind } from "@/lib/games/core";
import { matchAtsKeywords, tailoredSectionsText, type AtsMatchResult } from "@/lib/atsMatch";
import { checkContact, contactBlockMessage } from "@/lib/contactCheck";
import { factGuardNotices, factGuardItemKey, normalizeFactGuard, type FactGuardReport } from "@/lib/factGuard";
import { normalizeClaims, checkClaims, seedClaimsFromCv, SKILL_RULE_TEXT, type ClaimsRegistry, type ClaimCheck, type ClaimWhere } from "@/lib/claims";
import { qualityReport, type QualityReport } from "@/lib/quality";
import { REPAIR_SECTION_LABEL, type RepairChange } from "@/lib/claimRepair";
import { buildEvidenceMap, graftRules, type EvidenceMap, type EvidenceItem } from "@/lib/evidenceMap";
import { coreGapBanner, gapFor, normalizeGapCheck, type GapCheck } from "@/lib/gapCheck";
import { checkCompanyRules, mergeCompanyHits, normalizeRule, type CompanyRule } from "@/lib/companyRules";
import { companyWindow, type CompanyWindow, type LoggedRow } from "@/lib/applicationLog";
import type { TriageHit } from "@/lib/triage/jdTriage";
import { DEFAULT_TIMEZONE, dayKey } from "@/lib/planTime";
import type { SupportReport } from "@/lib/supportCheck";
import type { RightToWorkReport } from "@/lib/rightToWorkText";
import type { HeaderLock, ChronologyReport } from "@/lib/bulletIds";
import { normalizeVariants, pickVariant, leadSkillsNotice, type VariantsConfig, type LeadSkillDrop } from "@/lib/variants";
import { normalizePreferences, profileForDocument, rightToWorkForForms, pageTargetFor, DEFAULT_PREFERENCES, type Preferences } from "@/lib/preferences";
import { normalizeFormatStyle, SKILLS_SHAPE, STYLE_RULES, FORMAT_STYLE_LABELS, type FormatStyleId } from "@/lib/formatStyles/ids";
import { checkStyle, summarizeStyleCheck, type StyleCheckItem } from "@/lib/styleCheck";
import type { MasterCvNote } from "@/lib/stylePass";
import { attachProjectLinks, linksForProject, projectKey } from "@/lib/projectLinks";
import { projectLabels, withProjectLabels } from "@/lib/projectLabels";
import PoolRunLine from "./PoolRunLine";
import { cardsToPoolText, poolCardLinks, resolveCount, type PoolSettings } from "@/lib/projectPool";
import { parseMasterExperience } from "@/lib/bulletIds";
import ProjectsUsed, { type ProjectUsed } from "./ProjectsUsed";
import { applyRetiredToProfile, findRetired, retiredBlockMessage, neverSayNotice, normalizeRetiredLocations, type RetiredReport, type RetiredLocation } from "@/lib/retiredClaims";
import type { SkillLinesFix } from "@/lib/formatRules";
import type { SeniorityFit } from "@/lib/seniority";
import { isGraduateScheme, graduateSectionOrder } from "@/lib/graduateMode";
import type { BulletChanges, RoleChanges } from "@/lib/bulletIds";
import { fallbackNotice } from "@/lib/fallbackRoute";
import { practiceQuestionsForResult, type FreeQuestion } from "@/lib/freePractice";
import FreePractice from "../applications/[id]/interview/FreePractice";
import { postingAgeDays } from "@/lib/postingAge";
import { loadWorkspace, saveWorkspace } from "@/lib/workspace";
import { writeJustSaved } from "@/lib/justSaved";
import { scoreChange, scoreChangeLine, scoreCardCopy, splitMisses } from "@/lib/scoreChange";
import { describeRouting, researchButtonLabel } from "@/lib/routingText";
import { salaryFromJd, buildAppliedNotes, localIsoDate, addDays } from "@/lib/applicationSnapshot";
import { bandFor, parseCoverage, combineWithFit, reconcileAtsScore, type VisibilityBand, type CombinedVerdict } from "@/lib/visibilityVerdict";
import { MAX_JD_CHARS, JD_TOO_LONG, MAX_APPLIED_NOTES_CHARS, JD_PARTIAL_NOTICE } from "@/lib/limits";
import { SOURCE_LABELS, type JobSource } from "@/lib/importJob/parse";
import { getUsage, type Usage } from "@/lib/usage";
import AppHeader from "@/components/ui/AppHeader";
import { takeOmissions } from "@/lib/startNotice";
import { useConfirm } from "@/components/ConfirmDialog";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Skeleton from "@/components/ui/Skeleton";
import Textarea from "@/components/ui/Textarea";
import Input from "@/components/ui/Input";
import FormField from "@/components/ui/FormField";
import StatusText from "@/components/ui/StatusText";
import Badge from "@/components/ui/Badge";
import { formatDate } from "@/lib/formatDate";
import { applyPolishedLines } from "@/lib/browserAi/polish";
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
  provider?: string; // echoed back for unlimited accounts only
  summary?: string;
  skills?: string;
  experience?: string;
  projects?: any;
  coverLetter?: string;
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
const FREE_FIX = "Press Fix it and we correct it for you. This is free. Or edit that sentence in the CV preview and click outside the text. The check runs again in your browser and unlocks the download.";

const WHERE_LABEL: Record<ClaimWhere, string> = { cv: "CV", coverLetter: "cover letter", email: "email", extra: "text" };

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
  required: AtsMatchResult | null;
  knockouts: { profileSet: boolean; verdicts: GateVerdict[]; read: { read: GateRead; reason: string } } | null;
  duplicateOf: { id: string; company_name: string; role: string; date_applied: string }[] | null;
  // Live applications to this company in the last 90 days, matched on the whole
  // name (Wise is not Wise Owl Consulting). Warns at one, and the tracker
  // refuses a third. same_role is the same company and role inside 90 days.
  companyWindow: CompanyWindow | null;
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
  apply: "Apply",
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

const FIT_TIER_META = {
  low: { emoji: "⚠️", label: "Low match" },
  medium: { emoji: "⚡", label: "Potential match" },
  high: { emoji: "🔥", label: "Highly positive fit" },
} as const;

const FIT_COMPONENT_META: { key: string; label: string; weight: number }[] = [
  { key: "hard_skills", label: "Hard skills", weight: 40 },
  { key: "domain", label: "Domain experience", weight: 30 },
  { key: "scale", label: "Complexity & scale", weight: 20 },
  { key: "product", label: "Product empathy", weight: 10 },
];

// Step 1 sometimes answers a missing company or role with a placeholder
// phrase ("Not specified", "Unknown", "N/A") instead of an empty string.
// Treat those as absent everywhere — a filename, the gate card, or a tracker
// row must never carry "Not_specified" as if it were a company.
const PLACEHOLDER_RE = /^(not\s+(specified|mentioned|provided|stated|available|found|given|applicable)|unspecified|unknown( company| role)?|n\/?a|none|null|undefined|nan|-+)$/i;
function realValue(text: string | undefined): string {
  const t = (text || "").trim();
  return PLACEHOLDER_RE.test(t) ? "" : t;
}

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
type ImportedJob = { company: string; title: string; location: string; description: string; applyUrl: string; source: string };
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

export default function Home() {
  const [jobDescription, setJobDescription] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<{ message: string; detail: string } | null>(null);
  const [importedJob, setImportedJob] = useState<ImportedJob | null>(null);
  // The in-page confirm (components/ConfirmDialog) — never window.confirm.
  const [confirm, confirmDialog] = useConfirm();
  const router = useRouter();
  // Read directly from window.location rather than useSearchParams() so this
  // page can stay statically prerendered (same pattern as auth/login/page.tsx).
  const [showWelcome, setShowWelcome] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("welcome") === "1"
  );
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
  const jdTriage = useMemo(() => (jobDescription.trim() ? triageJd(jobDescription, triageProfile) : null), [jobDescription, triageProfile]);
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
  const [polishBase, setPolishBase] = useState<{ summary: string; experience: string } | null>(null);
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
        const saved = loadWorkspace(uid);
        if (saved) {
          if (saved.jobDescription) setJobDescription(saved.jobDescription);
          if (saved.result) setResult(saved.result as Result);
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
        router.replace("/start");
        return;
      }
      setSetupReadFailed(route === "unknown");
      if (stored) {
        setMasterCvText(stored.text);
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
      setResearchError("Add your main CV on My CV first. The Fit Score compares the company with it.");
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
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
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
  async function handlePreCheck() {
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
      if (!res.ok) {
        const type = typeof data.errorType === "string" ? data.errorType : "";
        const message = typeof data.error === "string" ? data.error : "";
        // The provider's own conditions get their dedicated notices, and
        // "you can still tailor without it" is never said when the tailor
        // would fail the same way.
        if (type === "provider_credit" || type === "provider_limit" || type === "user_key_limit" || type === "needs_openrouter_key" || type === "needs_keys" || type === "user_limit") {
          setErrorStep("pre-check");
          setErrorType(type);
          setError(message);
        } else if (res.status >= 500) {
          setGateError(message || `The free check failed on the server (HTTP ${res.status}). Try again; you can also tailor without it.`);
        } else {
          setGateError(message || "Couldn't check keyword match. You can still tailor without it.");
        }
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
          companyHits: { jd: jobDescription, hits: companyHits },
          companyWindow: fromServer ?? localWindow,
          seniority: data.seniority && typeof data.seniority === "object" && typeof data.seniority.reason === "string" ? (data.seniority as SeniorityFit) : null,
          evidence: data.evidence && typeof data.evidence === "object" && Array.isArray(data.evidence.items) ? (data.evidence as EvidenceMap) : null,
          gapCheck: normalizeGapCheck(data.gapCheck),
        });
      }
    } catch {
      setGateError("Couldn't reach the server for the keyword check. You can still tailor without it.");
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
  const gateRead: GateRead = gateExtras?.knockouts?.read.read ?? "apply";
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
  const claimIssues = activeCheck ? activeCheck.skillViolations.length + activeCheck.numberViolations.length : 0;
  const blocked = !!activeCheck?.blocking;
  const retiredNow = liveRetired ?? (result
    ? {
        cv: findRetired(
          tailoredSectionsText(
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
  const downloadReason: string | undefined = (() => {
    if (!blocked || !activeCheck) return undefined;
    const s = activeCheck.skillViolations[0];
    if (s) return `${s.skill}: ${s.claim || `appears in the ${WHERE_LABEL[s.where]}`} — ${SKILL_RULE_TEXT[s.rule]}. ${FREE_FIX}`;
    const n = activeCheck.numberViolations.find((x) => x.kind === "absent");
    if (n) return `${n.figure} isn't on your main CV: "${n.sentence.length > 100 ? `${n.sentence.slice(0, 99)}…` : n.sentence}". ${FREE_FIX}`;
    return undefined;
  })();

  // The letter's fact check did not run (the call failed or ran out of time,
  // or this result predates the check running on free models): its download
  // is held until the user confirms they have read every sentence, once per
  // run. The CV's downloads are not held for this — the CV's own text is
  // selected from the master bullets and checked by the claims check.
  const letterUnchecked = !!result?.coverLetter && !!result.supportCheck?.skipped;
  const letterAttested = attestedFor === (tailorSessionId ?? "run");
  const letterBlocked = blocked || staleRun || !!retiredLetterReason || (letterUnchecked && !letterAttested);
  const letterReason: string | undefined =
    downloadReason ?? (staleRun ? STALE_REASON : undefined) ?? retiredLetterReason ?? (letterUnchecked && !letterAttested ? "The fact check did not run on this letter — read every sentence and tick the box to confirm it is true." : undefined);

  // Something "Fix it" can act on: a skill claimed above its level, or a
  // figure absent from the master CV (context warnings never block).
  const fixable = !!activeCheck && (activeCheck.skillViolations.length > 0 || activeCheck.numberViolations.some((n) => n.kind === "absent"));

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
  async function executeTailor(jdText: string, source: "jd" | "outreach"): Promise<Result | null> {
    if (loading) return null;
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
          ? summarizeGates(gateExtras.knockouts.verdicts, gateExtras.knockouts.read.read)
          : undefined;
      const fresh: Result = {
        ...(data as Result),
        ...(gatesSummary ? { gatesSummary } : {}),
        ...(variantPick.variant ? { variantName: variantPick.variant.name, variantReason: variantPick.reason } : {}),
        ...(source === "jd" && gateExtras?.gapCheck ? { gapCheck: gateExtras.gapCheck } : {}),
      };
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
  async function runFullTailor() {
    if (smartMode) {
      await runSmartMatch();
      return null;
    }
    if (
      shownTriage?.verdict === "skip" &&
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
    try {
      const res = await fetch("/api/tailor/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cvText: masterCvText,
          jobDescription: jdText,
          projects: (profile?.projects ?? []).map((p) => ({
            name: p.name,
            tech: typeof p.tech === "string" ? p.tech.split(/,\s*/) : [],
            originalBullets: p.originalBullets ?? [],
            label: (p as { label?: string }).label,
          })),
          keywords: (gateAnalysis as { top_15_ats_keywords?: string[] } | null)?.top_15_ats_keywords ?? [],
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
      const fresh: Result = { ...(data as Result) };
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
  function recheckClaims() {
    if (!result) return;
    const payload = previewRef.current?.collectPayload();
    const letter = coverRef.current?.collectText();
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
        claims,
        [masterCvText, projectsPool],
        runGrafts
      )
    );
    setLiveRetired({
      cv: findRetired([cvText, ...(payload?.projectsMeta ?? []).map((p) => p.name)].join("\n"), preferences.retiredClaims),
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
      const coverage = matchAtsKeywords(text, terms.top_15_ats_keywords);
      const required = matchAtsKeywords(text, terms.required_skills);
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
    if (t.closest("[data-fix-claims]")) fixClaims();
    else if (t.closest("[data-applied]")) void handleApplied();
    else if (t.closest("[data-new-job]")) startNewJob();
  }
  // An edit in either preview after the save (the form-question box sits in the same wrapper,
  // so only an editable document counts).
  function onPreviewInput(e: React.FormEvent<HTMLDivElement>) {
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
      ...(activeCheck?.numberViolations.map((n) => n.figure) ?? []),
      ...(activeCheck?.skillViolations.map((s) => s.skill) ?? []),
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
        company: typeof data.company === "string" ? data.company : "",
        title: typeof data.title === "string" ? data.title : "",
        location: typeof data.location === "string" ? data.location : "",
        description: data.description.slice(0, MAX_JD_CHARS),
        applyUrl: typeof data.applyUrl === "string" ? data.applyUrl : "",
        source: typeof data.source === "string" && data.source in SOURCE_LABELS ? SOURCE_LABELS[data.source as JobSource] : "the link",
      };
      if (
        jobDescription.trim() &&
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
          evidenceIds: Array.isArray(result.evidenceIds) ? result.evidenceIds.slice(0, 3) : [],
          roleTitle: realValue(result.analysis?.role_title) || "",
          companyName: realValue(result.analysis?.company_name) || "",
          profileName: displayProfile?.name || "",
          whyCompany: null,
          rtwStatement: null,
          template: "corporate",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFreeLetterError(data.error || "Could not write the letter. Try again.");
        return;
      }
      if (typeof data.letter === "string" && data.letter.trim()) {
        setResult({ ...result, coverLetter: data.letter });
      }
    } catch {
      setFreeLetterError("Could not reach the server. Check your connection.");
    } finally {
      setFreeLetterLoading(false);
    }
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
    if (blocked) return;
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
          company_name: realValue(analysis?.company_name) || importedFor?.company || "Unknown company",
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
          company: realValue(analysis?.company_name) || importedFor?.company || "Unknown company",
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
    setPolishBase(null);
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
    const withHeadline = <T extends Profile | null>(p: T): T => (p && headline ? { ...p, tagline: headline } : p);
    // Each project's GitHub / live links (lib/projectLinks): what the user
    // saved on Customize, else the addresses the master CV or pool give.
    const linkSources = [masterCvText, projectsPool];
    // A project keeps the label its own CV gives it (lib/projectLabels), on every run.
    const labels = projectLabels(masterCvText, projectsPool);
    // ... and the user's list holds on what the preview cannot edit (lib/retiredClaims).
    const withLabels = <T extends Profile | null>(p: T): T => (p ? { ...applyRetiredToProfile(p, preferences.retiredClaims), projects: withProjectLabels(applyRetiredToProfile(p.projects, preferences.retiredClaims), labels) } : p);
    if (sel.length === 0) return withLabels(withHeadline(withProjectLinks(profileForDocument(profile, preferences, eligibility), preferences, linkSources)));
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
  }, [profile, result, preferences, eligibility, masterCvText, projectsPool]);

  // The CV's Right to Work wording for the copy block beside the downloads —
  // the Eligibility statement (lib/rightToWorkText), never the CV's wording,
  // offered even when off the document; empty until the answer is given.
  const rtwForForms = useMemo(() => rightToWorkForForms(eligibility), [eligibility]);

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
    if (!result || (claimIssues === 0 && qualityIssues === 0)) return;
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
  // (lib/visibilityVerdict combineWithFit). The line names the research figure.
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

  return (
    <main className="page">
      <div className="container container--ruled">
        <Suspense fallback={null}>
          <JobQueryPrefill ready={workspaceReady && !cvLoading && !setupReadFailed} onJob={(url) => { void handleImport(url); }} />
        </Suspense>
        <AppHeader
          title="Tailor your CV"
          tagline="Paste a job description and get a CV written for that job. Everything in it comes from your main CV. Nothing is invented."
        />

        {omittedCount > 0 && (
          <p className="limitNotice" role="status">
            We left out {omittedCount} {omittedCount === 1 ? "thing" : "things"} you didn&apos;t check. Add {omittedCount === 1 ? "it" : "them"} any time on <a href="/customize">My CV</a>.
          </p>
        )}

        {/* Master CV status — uploading/editing/replacing it lives on /customize now */}
        {cvLoading && (
          <Card>
            <div className="label">Main CV</div>
            <Skeleton lines={2} label="Loading your CV" />
          </Card>
        )}

        {setupReadFailed && (
          <p className="limitNotice" role="status">
            We couldn&apos;t check your saved details. <button type="button" className="inlineLink" onClick={() => window.location.reload()}>Reload to try again</button>
          </p>
        )}

        {/* Welcome banner — shown on ?welcome=1 until dismissed or the user tailors their first CV */}
        {showWelcome && !result && !cvLoading && !setupReadFailed && (
          <div className="limitNotice" role="status" data-welcome-banner>
            <div className="limitNotice__title">Step 3 of 3: Tailor for a real job</div>
            <div className="limitNotice__body">
              Paste a job description below and tailor your CV for it. This is what Jobhuntz does — your CV, matched to a real role, with nothing invented.
            </div>
            <div className="actions">
              <button type="button" className="inlineLink" onClick={() => setShowWelcome(false)}>
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* JD card — the job comes first; research is the optional step after it */}
        {!cvLoading && (
          <Card>
            <div className="importJob">
              <FormField
                label="Paste a job link"
                htmlFor="importUrl"
                help="Lever, Ashby, Greenhouse, Workable, SmartRecruiters, BambooHR or LinkedIn. We read the job description into the box below; check it before you tailor."
              >
                <form
                  className="researchRow"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleImport();
                  }}
                >
                  <Input
                    id="importUrl"
                    type="text"
                    inputMode="url"
                    value={importUrl}
                    onChange={(e) => {
                      setImportUrl(e.target.value);
                      if (importError) setImportError(null);
                    }}
                    placeholder="e.g. https://jobs.lever.co/company/…"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {/* Busy, not disabled, while importing: a disabled button drops
                      focus to the page, and the replace dialog then has nowhere
                      to hand it back (handleImport ignores a second press). */}
                  <Button type="submit" variant="secondary" disabled={loading || !importUrl.trim()} aria-disabled={importing || undefined} aria-busy={importing || undefined}>
                    {importing ? "Importing…" : "Import"}
                  </Button>
                </form>
              </FormField>
              {importError && (
                <StatusText role="alert" data-import-error className="importJob__note">
                  {importError.message}
                  {importError.detail && importError.detail !== importError.message ? ` ${importError.detail}` : ""}
                </StatusText>
              )}
              {importedJob && !importError && importedJob.description === jobDescription && (
                <p className="importJob__note importJob__note--done" role="status" data-import-done>
                  Imported from {importedJob.source}
                  {importedJob.title ? `: ${importedJob.title}` : ""}
                  {importedJob.company ? ` at ${importedJob.company}` : ""}.
                </p>
              )}
            </div>
            <FormField label="Job description" htmlFor="jd">
              <Textarea
                id="jd"
                value={jobDescription}
                onChange={(e) => changeJobDescription(e.target.value)}
                placeholder="Paste the job description for the role you're applying to…"
                rows={8}
              />
              <p className={"charCount" + (jobDescription.length > MAX_JD_CHARS ? " over" : "")} aria-live="polite">
                {jobDescription.length.toLocaleString()} / {MAX_JD_CHARS.toLocaleString()}
              </p>
            </FormField>
            <TriageBadge triage={shownTriage} />
            {usage && !usage.unlimited && (
              <p className="usageRow">
                <span data-usage-free>
                  Free tailored CVs:{" "}
                  <strong>{Math.max(usage.claudeLimit - usage.claudeUsed, 0)} of {usage.claudeLimit}</strong> left
                </span>
                <span aria-hidden="true">·</span>
                <span data-usage-today>
                  Today:{" "}
                  <strong>{Math.max(usage.dailyLimit - usage.dailyUsed, 0)} of {usage.dailyLimit}</strong> left
                </span>
              </p>
            )}
            {/* Step 1: cheap pre-check (JD analysis only) — shown until a gate
                result exists. An unlimited account picks the provider here,
                before anything runs: the pre-check and the tailor both honour
                it (the picker used to sit only on the gate card, so when the
                pre-check itself failed there was no way to switch provider). */}
            {!preCheck && (
              <div className="actions">
                {/* Once a result exists the primary action is its download, so this steps back to an outline. */}
                <Button variant={result ? "secondary" : "primary"} onClick={handlePreCheck} disabled={gateLoading || loading}>
                  {gateLoading ? "Checking this job…" : "Check this job (free)"}
                </Button>
                {poolRunLine}
                {isUnlimited && (
                  <span className="providerPick" data-provider-pick="pre">
                    <label htmlFor="providerSelectPre">Provider</label>
                    <select
                      id="providerSelectPre"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value as TailorProvider)}
                      disabled={gateLoading || loading}
                    >
                      <option value="anthropic">Claude</option>
                      <option value="openrouter">OpenRouter</option>
                    </select>
                  </span>
                )}
                {/* The format style for the next run (lib/formatStyles) — the owner's
                    account only, while the two styles are compared. */}
                {isUnlimited && (
                  <span className="providerPick" data-style-pick={runStyle}>
                    <label htmlFor="styleSelect">Style</label>
                    <select id="styleSelect" value={runStyle} onChange={(e) => setStyleOverride(normalizeFormatStyle(e.target.value))} disabled={gateLoading || loading}>
                      <option value="ukji">{FORMAT_STYLE_LABELS.ukji}</option>
                      <option value="careerset">{FORMAT_STYLE_LABELS.careerset}</option>
                    </select>
                  </span>
                )}
                {error && !hasOwnNotice(errorType) && (
                  <StatusText as="span" role="alert">{error}</StatusText>
                )}
              </div>
            )}

            {/* The pre-check call itself failed — don't block on it, just let
                them proceed straight to the full run (which re-runs Step 1 fresh). */}
            {gateError && !preCheck && (
              <Card variant="dashed">
                <p className="gateNote" style={{ marginBottom: 'var(--space-3)' }}>{gateError}</p>
                {jdInfo.partial && (
                  <p className="gateNote" style={{ marginBottom: 'var(--space-3)' }}>{JD_PARTIAL_NOTICE}</p>
                )}
                {research?.profile?.company_name && (
                  <p className="gateNote" style={{ marginBottom: 'var(--space-3)' }}>
                    Without the check we can&apos;t confirm this job is at{" "}
                    <strong>{research.profile.company_name}</strong>, so your research won&apos;t be applied to this CV.
                  </p>
                )}
                <div className="gateActions">
                  <Button variant="secondary" onClick={runFullTailor} disabled={loading}>
                    {loading ? "Tailoring…" : "Tailor without the check →"}
                  </Button>
                </div>
              </Card>
            )}

            {/* Step 2: the gate result. Never blocks below 10/15 — just informs. */}
            {preCheck && (
              <Card variant="dashed">
                {gateInfo && (
                  <p className="gateRole">
                    Looks like: <strong>{gateInfo.role || "this role"}</strong>
                    {gateInfo.company && <> at <strong>{gateInfo.company}</strong></>}
                    . If that is not the job you meant, fix the job description above before you continue.
                  </p>
                )}
                {researchBinding && (
                  <p className="gateNote" data-research-binding={researchBinding.status}>
                    {researchBinding.status === "match" && (
                      <>Company research for <strong>{researchBinding.company}</strong> will be used in this CV.</>
                    )}
                    {researchBinding.status === "mismatch" && (
                      <>
                        Your research is for <strong>{researchBinding.company}</strong>; this job looks like{" "}
                        <strong>{researchBinding.jobCompany}</strong>. The research will not be applied to this CV.
                      </>
                    )}
                    {researchBinding.status === "unknown" && (
                      <>
                        Couldn&apos;t tell which company this job is at, so your research for{" "}
                        <strong>{researchBinding.company}</strong> won&apos;t be applied to this CV.
                      </>
                    )}
                  </p>
                )}
                {gateExtras?.duplicateOf && (
                  <div className="limitNotice" role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-duplicate>
                    You already saved this exact job description:{" "}
                    {gateExtras.duplicateOf.map((d, i) => (
                      <span key={d.id}>
                        {i > 0 ? "; " : ""}
                        <strong>{d.company_name} — {d.role}</strong>, {d.date_applied ? `applied ${formatDay(d.date_applied)}` : "not sent yet"}
                      </span>
                    ))}
                    . Continue only if this is a genuinely new application.
                  </div>
                )}
                {gateExtras?.companyWindow && gateExtras.companyWindow.level !== "ok" && (
                  <div className="limitNotice" role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-company-window={gateExtras.companyWindow.level}>
                    {gateExtras.companyWindow.message}
                    {gateExtras.companyWindow.matches.length > 0 && (
                      <ul>
                        {gateExtras.companyWindow.matches.map((m) => (
                          <li key={m.id}>
                            <strong>{m.company_name} — {m.role}</strong>
                            {m.date_applied ? `, applied ${formatDay(m.date_applied)}` : ""} ({statusLabel(m.status) || m.status})
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {jdInfo.partial && (
                  <div className="limitNotice" role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-partial>
                    {JD_PARTIAL_NOTICE}
                  </div>
                )}
                {gateExtras?.fallback && (
                  <p className="gateNote" data-fallback-notice>
                    {fallbackNotice(gateExtras.fallback)}
                  </p>
                )}
                {gateExtras?.seniority && gateExtras.seniority.level !== "unknown" && (
                  <div
                    className={seniorityBlocks ? "limitNotice" : "gateNote"}
                    role="status"
                    style={{ marginBottom: 'var(--space-4)' }}
                    data-gate-seniority={gateExtras.seniority.level}
                    data-gate-seniority-fits={String(gateExtras.seniority.fits)}
                  >
                    {gateExtras.seniority.reason}
                    {gateExtras.seniority.signals.length > 0 && (
                      <>
                        {" "}Read from: {gateExtras.seniority.signals.map((s) => `${s.kind === "title" ? "title" : s.kind === "years" ? "years" : s.kind === "salary" ? "salary" : s.kind === "label" ? "the job description's level" : "ownership"} (${s.text})`).join(", ")}.
                      </>
                    )}
                  </div>
                )}
                {gateExtras?.knockouts && (
                  <>
                    <div className="gateLabel">Our advice for this job</div>
                    <Badge variant="value" tone={gateRead === "apply" ? "success" : "neutral"} data-gate-read={gateRead}>
                      {READ_LABEL[gateRead]}
                    </Badge>
                    <p className="gateNote">
                      {gateExtras.knockouts.read.reason}
                      {!gateExtras.knockouts.profileSet && (
                        <>
                          {" "}Answer the Eligibility questions on{" "}
                          <Link href="/customize" className="customizeLink">My CV</Link> (about 2 minutes). This check then tells you if you meet each job&apos;s requirements, before you use a tailored CV.
                        </>
                      )}
                    </p>
                    {gateVerdicts.length > 0 && (
                      <div className="atsGroup">
                        <div className={"atsGroupLabel " + (gateExtras.knockouts.verdicts.some((x) => x.verdict === "hard") ? "misses" : "recs")}>
                          Requirements in this job ({gateVerdicts.length})
                        </div>
                        <ul className="atsList" data-gate-list>
                          {gateVerdicts.map((x, i) => (
                            <li key={i} data-gate-verdict={x.verdict}>
                              <Badge variant="dot" tone={x.verdict === "hard" ? "miss" : x.verdict === "pass" ? "hit" : "rec"}>
                                {x.verdict === "hard" ? "✕" : x.verdict === "pass" ? "✓" : x.verdict === "soft" ? "→" : "?"}
                              </Badge>
                              <span>
                                <strong>{CATEGORY_LABEL[x.gate.category]}:</strong> &ldquo;{x.gate.requirement}&rdquo; — {x.reason}
                                {x.wording && <span className="fitEvidence" style={{ display: "block" }}>Say: {x.wording}</span>}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
                <div className="gateLabel" style={gateExtras?.knockouts ? { marginTop: 'var(--space-5)' } : undefined}>
                  Rough keyword match, before tailoring
                </div>
                <Badge variant="value" tone={preCheck.matched >= 10 ? "success" : "neutral"}>
                  {preCheck.matched}/{preCheck.total}
                </Badge>
                <p className="gateNote">
                  {preCheck.matched >= 10
                    ? "Good overlap with this role's top keywords, from your CV as it stands today."
                    : "Your CV has fewer than 10 of this job's key words. Tailoring can help by showing related skills you really have. A gap this big can also mean the job is not a good match."}
                  {" "}The same {preCheck.total} terms. We count them the same way as the score after tailoring, but here we count them in your main CV. After tailoring, the score card shows both numbers.
                </p>
                {preCheck.missedKeywords.length > 0 && (
                  <p className="gateNote" data-precheck-missing>
                    Not in your main CV by name: {preCheck.missedKeywords.join(", ")}.
                  </p>
                )}
                {gateExtras?.required && gateExtras.required.total > 0 && (
                  <>
                    <div className="gateLabel">Required skills in your CV</div>
                    <Badge variant="value" tone={gateExtras.required.matched / gateExtras.required.total >= 0.5 ? "success" : "neutral"}>
                      {gateExtras.required.matched}/{gateExtras.required.total}
                    </Badge>
                    {!gateExtras.evidence && (
                      <p className="gateNote">
                        {gateExtras.required.missedKeywords.length > 0
                          ? `Not in your CV as it stands: ${gateExtras.required.missedKeywords.join(", ")}.`
                          : "Every required skill the job description names is in your CV."}
                      </p>
                    )}
                  </>
                )}
                {gateExtras?.evidence && gateExtras.evidence.items.length > 0 && (
                  <div className="atsGroup" data-evidence-map>
                    <div className="atsGroupLabel recs">What the job description asks for, and where your CV shows it</div>
                    <ul className="atsList">
                      {gateExtras.evidence.items
                        .filter((i) => i.importance !== "keyword" || i.status !== "gap" || i.kind !== "soft")
                        .slice(0, 16)
                        .map((i, n) => {
                          const gap = i.status === "gap" ? gapFor(gateExtras.gapCheck, i.term) : null;
                          return (
                          <li key={n} data-evidence-status={i.status} data-evidence-importance={i.importance} data-gap-class={gap?.class}>
                            <Badge variant="dot" tone={i.status === "experience" ? "hit" : i.status === "gap" || i.status === "learning" ? "miss" : "rec"}>
                              {i.status === "experience" ? "✓" : i.status === "gap" || i.status === "learning" ? "✕" : "◐"}
                            </Badge>
                            <span>
                              <strong>{i.term}</strong>
                              {i.importance === "required" ? " (required)" : i.importance === "preferred" ? " (preferred)" : ""} — {gap?.class === "rename" ? "not named in your CV" : EVIDENCE_LABEL[i.status]}
                              {i.where ? `: ${i.where}` : ""}
                              {gap?.class === "rename" && gap.line ? (
                                <>
                                  . Your CV may show it as &ldquo;{gap.line}&rdquo;{gap.where ? ` (${gap.where})` : ""}. If that is the same work, you can name it that way in your main CV.
                                </>
                              ) : null}
                              {gap?.class !== "rename" && i.status === "gap" && i.kind === "soft" ? ". Your CV never says it in words; show it with a real example if you have one." : ""}
                              {gap?.class !== "rename" && i.status === "gap" && i.kind !== "soft" ? ". Your CV does not show this at all. The tailored CV will not claim it. The letter may name your closest real experience instead." : ""}
                            </span>
                          </li>
                          );
                        })}
                    </ul>
                  </div>
                )}
                {companyHits.length > 0 && (
                  <div className={companyBlocks ? "limitNotice" : "gateNote"} role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-company-rules={companyBlocks ? "skip" : "review"}>
                    {companyBlocks ? "Skip" : "Review"}: {companyHits.map((h) => h.phrase).join("; ")}.
                    {companyBlocks ? (smartMode ? " The company said it will not accept this application." : " The company said it will not accept this application. Tailoring anyway still uses 1 tailored CV.") : ""}
                  </div>
                )}
                {coreGaps && (
                  <div className={coreGaps.blocks ? "limitNotice" : "gateNote"} role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-core-gaps={coreGaps.terms.length}>
                    {coreGaps.text}
                    {coreGaps.blocks && !smartMode ? " Tailoring anyway uses 1 tailored CV." : ""}
                  </div>
                )}
                <div className="gateActions">
                  <Button variant={gateRead === "skip" || seniorityBlocks || gapBlocks || companyBlocks ? "secondary" : "primary"} onClick={runFullTailor} disabled={loading}>
                    {loading ? (smartMode ? "Matching…" : "Tailoring…") : smartMode || !(gateRead === "skip" || seniorityBlocks || gapBlocks || companyBlocks) ? "Tailor my CV →" : "Tailor anyway (uses 1 tailored CV) →"}
                  </Button>
                  {variants && variants.variants.length > 0 && (
                    <span className="providerPick" data-variant-pick={variantPick.variant?.id ?? "none"}>
                      <label htmlFor="variantSelect">Headline</label>
                      <select
                        id="variantSelect"
                        value={variantOverride ?? "auto"}
                        onChange={(e) => setVariantOverride(e.target.value === "auto" ? null : e.target.value)}
                        disabled={loading}
                        title={variantPick.reason}
                      >
                        <option value="auto">Auto{variantOverride ? "" : variantPick.variant ? ` — ${variantPick.variant.name}` : " — none"}</option>
                        {variants.variants.map((v) => (
                          <option key={v.id} value={v.id}>{v.name}</option>
                        ))}
                        <option value="none">None</option>
                      </select>
                    </span>
                  )}
                  {poolRunLine}
                  {isUnlimited && (
                    <span className="providerPick">
                      <label htmlFor="providerSelect">Provider</label>
                      <select
                        id="providerSelect"
                        value={provider}
                        onChange={(e) => setProvider(e.target.value as TailorProvider)}
                        disabled={loading}
                      >
                        <option value="anthropic">Claude</option>
                        <option value="openrouter">OpenRouter</option>
                      </select>
                      {ranProvider && ranProvider in PROVIDER_LABELS && (
                        <span className="providerRan">ran on {PROVIDER_LABELS[ranProvider as TailorProvider]}</span>
                      )}
                    </span>
                  )}
                </div>
                {error && !hasOwnNotice(errorType) && (
                  <StatusText style={{ marginTop: 'var(--space-3)' }} role="alert">{error}</StatusText>
                )}
              </Card>
            )}

            {/* The shared AI service is down, or the free AI CVs are used.
                Smart Match still tailors from the CV itself. */}
            {/* ── A contact detail that is not an address ("Gmail" printed as
                the email on every CV, 17–22 Oct 2026): shown as soon as the
                profile loads, and what a refused click points at. */}
            {(contactBlock || errorType === "contact_invalid") && (
              <div className="limitNotice" role="alert" data-contact-block>
                <div className="limitNotice__title">Fix your contact details before tailoring.</div>
                <div className="limitNotice__body">
                  {contactBlock || error} Every CV and download is held until it is fixed.
                </div>
                <Button href="/customize" className="limitNotice__cta">
                  Open Your details →
                </Button>
              </div>
            )}

            {errorType === "provider_credit" && (
              <div className="limitNotice" role="alert" data-provider-credit>
                <div className="limitNotice__title">{errorStep === "pre-check" ? "The free check" : "Tailoring"} is temporarily unavailable.</div>
                <div className="limitNotice__body">
                  Our free AI service is not available right now. This is not a problem with your account, and it did not use one of your tailored CVs. Smart Match can still tailor this CV for free.
                </div>
                <div style={{ marginTop: "var(--space-3)" }}>
                  <Button variant="secondary" onClick={runSmartMatch} disabled={loading}>
                    {loading ? "Matching…" : "Tailor free (Smart Match)"}
                  </Button>
                  <div className="limitNotice__sub">Reorders your own CV for this job. Nothing is added or invented.</div>
                </div>
              </div>
            )}

            {errorType === "key_decrypt_failed" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">That could not be read.</div>
                <div className="limitNotice__body">
                  Smart Match can still tailor this CV for free.
                </div>
              </div>
            )}

            {errorType === "needs_keys" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">Your free AI CVs are used.</div>
                <div className="limitNotice__body">
                  Every CV from now on is free with Smart Match.
                </div>
                <div style={{ marginTop: "var(--space-3)" }}>
                  <Button variant="secondary" onClick={runSmartMatch} disabled={loading}>
                    {loading ? "Matching…" : "Tailor free (Smart Match)"}
                  </Button>
                  <div className="limitNotice__sub">Reorders your own CV for this job. Nothing is added or invented.</div>
                </div>
              </div>
            )}

            {/* ── Has a Gemini key, but Gemini can't complete a run ── */}
            {errorType === "needs_openrouter_key" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">This CV can be tailored free.</div>
                <div className="limitNotice__body">
                  Smart Match reorders your own CV for this job. Nothing is added or invented.
                </div>
              </div>
            )}

            {errorType === "user_key_limit" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">That&apos;s today&apos;s limit.</div>
                <div className="limitNotice__body">
                  Smart Match CVs are still free.
                </div>
              </div>
            )}

            {/* ── Other limit states (daily cap, provider quota) ── */}
            {error && (errorType === "user_limit" || errorType === "provider_limit" || errorType === "claude_limit_reached") && (
              <div className="limitNotice" role="alert">{error}</div>
            )}
          </Card>
        )}

        {loading && (
          <TailorProgressCard
            researchCompany={runResearchCompany}
            startedAt={gameRun?.status === "running" ? gameRun.startedAt : Date.now()}
            elapsed={elapsed}
            onPlayGame={gameRun?.status === "running" ? playGame : undefined}
          />
        )}

        {!cvLoading && result && (
          <section className="results riseIn" ref={resultsRef}>
            <div className="resultsMain">
            <p className="folio folio--text" aria-hidden="true">Tailored result</p>
            {result.isFreeMatch && (
              <p className="fitEvidence" data-free-match>Free match: built from your own CV lines.</p>
            )}
            {resultInfo && (
              <div className="resultsContext">
                <span>
                  Tailored for <strong>{resultInfo.role || "this role"}</strong>
                  {resultInfo.company && <> at <strong>{resultInfo.company}</strong></>}
                  {result.variantName && (
                    <span data-variant-used={result.variantName}>
                      {" "}· headline: <strong>{result.variantName}</strong>
                      {result.variantReason && <span className="fitEvidence" style={{ display: "block" }}>{result.variantReason}</span>}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="inlineLink"
                  onClick={() => {
                    const jd = document.getElementById("jd");
                    jd?.scrollIntoView({ behavior: "smooth", block: "center" });
                    (jd as HTMLTextAreaElement | null)?.focus({ preventScroll: true });
                  }}
                >
                  Back to the job description ↑
                </button>
              </div>
            )}
            {staleRun && (
              <div className="limitNotice" role="alert" data-stale-jd>
                <div className="limitNotice__title">The job description changed since this CV was tailored</div>
                <div className="limitNotice__body">
                  You cannot download until the text above matches the job description this CV was tailored for. (Applied still saves it with the job description it was tailored from.) Restore that text, or clear this result and tailor for the new job.
                </div>
                <div className="limitNotice__cta" style={{ gap: "var(--space-2)" }}>
                  <Button type="button" variant="secondary" onClick={() => setJobDescription(resultJd ?? "")}>
                    Restore that job description
                  </Button>
                  <Button type="button" variant="ghost" onClick={clearResult}>
                    Clear this result
                  </Button>
                </div>
              </div>
            )}
            {partialIssues.length > 0 && (
              <div className="limitNotice" role="status">
                {partialIssues.join(" ")} Tailoring the same job description again retries those steps. It counts as a new tailored CV.
              </div>
            )}
            {activeCheck && claimIssues > 0 && (
              <div className="limitNotice" role={blocked ? "alert" : "status"} data-claim-check={blocked ? "blocking" : "warn"}>
                <div className="limitNotice__title">
                  {blocked
                    ? `Claims check: ${claimIssues === 1 ? "1 thing" : `${claimIssues} things`} to fix before you can download`
                    : `Claims check: ${claimIssues === 1 ? "1 thing" : `${claimIssues} things`} to look at`}
                </div>
                <div className="limitNotice__body">
                  <ul className="atsList">
                    {activeCheck.skillViolations.map((s, i) => (
                      <li key={`s${i}`}>
                        <Badge variant="dot" tone={activeCheck.mode === "enforce" ? "miss" : "rec"}>
                          {activeCheck.mode === "enforce" ? "✕" : "?"}
                        </Badge>
                        <span>
                          {s.level === "absent" ? (
                            <>
                              <strong>{s.skill}</strong>: the job description asks for it, but your main CV never shows it. The text says: {s.claim}. Remove it, or add it to your main CV first if you have really done it.
                            </>
                          ) : s.level === "learning" ? (
                            <>
                              <strong>{s.skill}</strong> is marked <em>learning</em> in your skill levels list, and it appears in the {WHERE_LABEL[s.where]}
                              {s.claim ? <>: &ldquo;{s.claim}&rdquo;</> : null}.
                            </>
                          ) : (
                            <>
                              <strong>{s.skill}</strong> is registered as <em>project-only</em>, but the {WHERE_LABEL[s.where]} claims more — {s.claim}.
                              Rule: {SKILL_RULE_TEXT[s.rule]}. Raise its level on My CV only if you have used it at work.
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                    {activeCheck.numberViolations.map((n, i) => (
                      <li key={`n${i}`}>
                        <Badge variant="dot" tone={activeCheck.mode === "enforce" && n.kind !== "context_mismatch" ? "miss" : "rec"}>
                          {n.kind !== "context_mismatch" ? "✕" : "?"}
                        </Badge>
                        <span>
                          <strong>{n.figure}</strong>{" "}
                          {n.kind === "absent"
                            ? "isn't on your main CV"
                            : n.kind === "combined"
                              ? "joins two separate figures into a range your main CV never states"
                              : "is on your CV in a different context"}{" "}
                          — in the{" "}
                          {WHERE_LABEL[n.where]}: &ldquo;{n.sentence.length > 140 ? `${n.sentence.slice(0, 139)}…` : n.sentence}&rdquo;
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="fitEvidence">
                    {blocked
                      ? "Press Fix it and we correct the marked words for you. This is free. Or edit the highlighted text in the preview below, then click outside it or press Check again. Download and Applied unlock when the check passes."
                      : activeCheck.mode === "enforce"
                        ? "Warnings don't block downloads; a figure missing from your CV or a skill claimed above its level would."
                        : "Save your main CV on My CV. Its skills are then checked on every tailored CV."}
                  </p>
                  {claimFixError && <StatusText role="alert">{claimFixError}</StatusText>}
                </div>
                <div className="limitNotice__cta">
                  {fixable && (
                    <Button onClick={fixClaims} disabled={fixingClaims} aria-busy={fixingClaims || undefined} data-fix-claims-notice>
                      {fixingClaims ? "Fixing…" : "Fix it"}
                    </Button>
                  )}
                  <Button variant="secondary" onClick={recheckClaims}>Check again</Button>
                </div>
              </div>
            )}
            {claimFixReport && (
              <div className="limitNotice" role="status" data-claim-fix={claimFixReport.passed ? "passed" : "partial"}>
                <div className="limitNotice__title">
                  {claimFixReport.passed ? "Fixed — the claims check passes" : "Partly fixed — see the claims check above"}
                </div>
                <div className="limitNotice__body">
                  {claimFixReport.changes.length === 0 ? (
                    <p className="fitEvidence">Nothing needed changing.</p>
                  ) : (
                    <ul className="atsList">
                      {claimFixReport.changes.map((c, i) => (
                        <li key={i} data-fix-how={c.how}>
                          <Badge variant="dot" tone={c.how === "removed" ? "miss" : "rec"}>{c.how === "removed" ? "−" : "→"}</Badge>
                          <span>
                            <strong>{REPAIR_SECTION_LABEL[c.section] ?? c.section}</strong> —{" "}
                            {c.how === "trimmed" && Array.isArray(c.removed) && c.removed.length > 0 ? (
                              // The sentence is clipped for display; the words taken out are the change.
                              <>
                                took out &ldquo;{c.removed.join(" ")}&rdquo;: &ldquo;{clip(c.after)}&rdquo;
                              </>
                            ) : (
                              FIX_HOW_LABEL[c.how] ?? c.how
                            )}
                            {c.how === "trimmed" && Array.isArray(c.removed) && c.removed.length > 0 ? null : c.how === "reordered" ? (
                              <>: {c.after}.</>
                            ) : c.how === "removed" ? (
                              <>: &ldquo;{clip(c.before)}&rdquo;</>
                            ) : (
                              <>
                                : &ldquo;{clip(c.after)}&rdquo;
                                <span className="changesView__diff"> (was &ldquo;{clip(c.before)}&rdquo;)</span>
                              </>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="fitEvidence">
                    {claimFixReport.model?.error
                      ? "The AI rewrite wasn't available just now, so the sentences it would have reworded were removed instead. Undo to get them back and edit them by hand."
                      : claimFixReport.model?.rejected
                        ? `${claimFixReport.model.rejected === 1 ? "One AI rewrite" : `${claimFixReport.model.rejected} AI rewrites`} still broke a rule, so ${claimFixReport.model.rejected === 1 ? "that sentence was" : "those sentences were"} removed instead.`
                        : "Only the flagged words were changed; everything else is as it was."}{" "}
                    This was free. Read the changes, then download.
                  </p>
                </div>
                {preFixResult && (
                  <div className="limitNotice__cta">
                    <Button variant="secondary" onClick={undoClaimFix} data-undo-claim-fix>Undo fix</Button>
                  </div>
                )}
              </div>
            )}
            {result.supportCheck?.skipped && (
              <div className="limitNotice" role="status" data-support-check data-support-skipped={result.supportCheck.skipped}>
                <div className="limitNotice__title">The fact check did not run</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    {supportSkippedText(result.supportCheck)} The automatic checks still ran
                    {result.supportCheck.changed.length > 0 ? " and changed the sentences below" : ""}. The cover letter&apos;s download is held until you confirm you have read it; the
                    unchecked sentences are listed beside the letter.
                  </p>
                  {result.supportCheck.changed.length > 0 && (
                    <ul className="atsList">
                      {result.supportCheck.changed.map((c, i) => (
                        <li key={i} data-support-change={c.action}>
                          <Badge variant="dot" tone={c.action === "removed" ? "miss" : "rec"}>{c.action === "removed" ? "−" : "→"}</Badge>
                          <span>
                            <strong>{c.section === "summary" ? "Summary" : "Cover letter"}</strong> — {c.action}: &ldquo;{clip(c.sentence)}&rdquo;
                            {c.replacement && <span className="changesView__diff"> (now &ldquo;{clip(c.replacement)}&rdquo;)</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
            {quality && qualityIssues > 0 && (
              <div className="limitNotice" role="status" data-quality-check>
                <div className="limitNotice__title">Before you send</div>
                <div className="limitNotice__body">
                  <ul className="atsList">
                    {quality.placeholders.length > 0 && (
                      <li data-quality-placeholders={quality.placeholders.length}>
                        <Badge variant="dot" tone="miss">✕</Badge>
                        <span>
                          Template text left in the document:{" "}
                          <strong>{quality.placeholders.slice(0, 4).join(", ")}</strong>
                          {quality.placeholders.length > 4 ? " and more" : ""}. Write the real figure from your CV, or reword the
                          line without one, before you send it.
                        </span>
                      </li>
                    )}
                    {quality.pages.overBudget && (
                      <li>
                        <Badge variant="dot" tone="miss">✕</Badge>
                        <span>
                          About <strong>{quality.pages.pages} pages</strong> — over the two-page limit even at the tightest
                          spacing. Cut the least relevant bullets in the preview below.
                        </span>
                      </li>
                    )}
                    {overOnePage && !quality.pages.overBudget && (
                      <li data-quality-one-page={quality.pages.fitsOnePage ? "stretched" : "over"}>
                        <Badge variant="dot" tone="miss">✕</Badge>
                        <span>
                          About <strong>{quality.pages.pages} pages</strong>. That is over the one page you chose on My CV.{" "}
                          Cut the least relevant bullets and projects in the preview below, or switch the CV length back to two pages.
                        </span>
                      </li>
                    )}
                    {quality.longBullets.length > 0 && (
                      <li data-quality-long={quality.longBullets.length}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.longBullets.length === 1 ? "One bullet runs" : `${quality.longBullets.length} bullets run`} past two printed lines:{" "}
                          <strong>{clip(quality.longBullets[0], 90)}</strong>
                          {quality.longBullets.length > 1 ? " and more" : ""}. Cut words, never facts.
                        </span>
                      </li>
                    )}
                    {quality.repeats.length > 0 && (
                      <li data-quality-repeats={quality.repeats.length}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.repeats.length === 1 ? "One bullet repeats" : `${quality.repeats.length} bullets repeat`} a word:{" "}
                          <strong>{quality.repeats[0].word}</strong> in &ldquo;{clip(quality.repeats[0].bullet, 80)}&rdquo;
                          {quality.repeats.length > 1 ? " and more" : ""}. Say it once.
                        </span>
                      </li>
                    )}
                    {quality.duplicates.map((d, i) => (
                      <li key={`d${i}`}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          <strong>{d.text}</strong>{" "}
                          {d.kind === "project_in_experience"
                            ? "is a project and also appears under Experience — keep it in one place."
                            : d.kind === "project_in_education"
                              ? "is a project and also appears under Education — keep it in one place."
                              : "appears twice."}
                        </span>
                      </li>
                    ))}
                    {quality.weakBullets.length > 0 && (
                      <li>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.weakBullets.length === 1 ? "One bullet carries" : `${quality.weakBullets.length} bullets carry`}{" "}
                          no number,
                          scale or named system: &ldquo;{quality.weakBullets[0].slice(0, 90)}
                          {quality.weakBullets[0].length > 90 ? "…" : ""}&rdquo;
                          {quality.weakBullets.length > 1 ? " and more" : ""}. Add the evidence from your CV, or cut it.
                        </span>
                      </li>
                    )}
                    {quality.inflation.length > 0 && (
                      <li>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          Empty words that recruiters skip:{" "}
                          {quality.inflation.map((h) => `${h.word}${h.count > 1 ? ` ×${h.count}` : ""}`).join(", ")}. Cut or replace with what you did.
                        </span>
                      </li>
                    )}
                    {quality.boltOns.length > 0 && (
                      <li data-quality-boltons={quality.boltOns.length}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.boltOns.length === 1 ? "One bullet ends" : `${quality.boltOns.length} bullets end`}{" "}
                          by explaining why it matters to
                          the employer: &ldquo;…{quality.boltOns[0].slice(-80)}&rdquo;
                          {quality.boltOns.length > 1 ? " and more" : ""}. This kind of ending looks machine-written. Cut it and end the bullet on the result.
                        </span>
                      </li>
                    )}
                  </ul>
                  <p className="fitEvidence">Edit the preview below; this read updates when you click away or re-check.</p>
                </div>
                <div className="limitNotice__cta">
                  <Button variant="secondary" onClick={recheckClaims} data-quality-recheck>Check again</Button>
                </div>
              </div>
            )}
          
            
            {/* High-fit extras — only when the research scored this company
                80+ AND a tailored result exists. Secondary buttons: amber on
                this view still belongs to Download. */}
            {research?.fitScore?.tier === "high" && research?.profile && (
              <Card>
                <div className="label">
                  🔥 High-fit extras for {research.profile.company_name || "this company"}
                </div>
                <p className="cvHelp">
                  This company scored {research.fitScore.total}/100 against your real CV, so it is worth doing more than the CV. Both are built only from your main CV and the research. Nothing is invented.
                </p>
                <div className="actions" style={{ marginTop: 0 }}>
                  <Button
                    variant="secondary"
                    onClick={() => handleExtra("pitch")}
                    disabled={extrasLoading !== ""}
                  >
                    {extrasLoading === "pitch" ? "Writing…" : pitchScript ? "Rewrite pitch script" : "60-second pitch script"}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => handleExtra("talking_points")}
                    disabled={extrasLoading !== ""}
                  >
                    {extrasLoading === "talking_points" ? "Preparing…" : talkingPoints ? "Redo talking points" : "Interview talking points"}
                  </Button>
                  {extrasError && <StatusText as="span" role="alert">{extrasError}</StatusText>}
                </div>
                {pitchScript && (
                  <div className="extraBlock">
                    <div className="gateLabel">Pitch script — 60-90 seconds, spoken</div>
                    <p className="extraText">{pitchScript}</p>
                  </div>
                )}
                {talkingPoints && (
                  <div className="extraBlock">
                    <div className="gateLabel">Interview talking points</div>
                    <p className="extraText">{talkingPoints}</p>
                    <p className="fitEvidence">Saved in the application&apos;s notes when you click Applied below.</p>
                  </div>
                )}
              </Card>
            )}

            {/* The Applied button itself sits in the preview's toolbar beside
                Download (plain props; its click is delegated on the wrapper
                below, like Fix it). This row carries only its messages. */}
            {(appliedError || (blocked && appliedState === "idle")) && (
              <div className="actions appliedRow">
                {appliedError && (
                  <StatusText as="span" role="alert">{appliedError}</StatusText>
                )}
                {blocked && appliedState === "idle" && (
                  <StatusText as="span" role="status">Fix the marked claims above first. Press Fix it, or edit the preview. This is free.</StatusText>
                )}
              </div>
            )}
            {appliedConfirm && appliedState !== "saving" && appliedState !== "saved" && (
              <div className="limitNotice" role="status" data-send-confirm>
                <p><strong>Send anyway?</strong> Before you save this as applied:</p>
                <ul className="atsList">
                  {appliedConfirm.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                <div className="actions">
                  <Button variant="secondary" onClick={() => void handleApplied(true)} data-send-anyway>
                    Save anyway
                  </Button>
                  <button type="button" className="inlineLink" onClick={() => setAppliedConfirm(null)}>
                    Not yet
                  </button>
                </div>
              </div>
            )}
            {appliedNotice && (
              <div className="limitNotice" role="status">{appliedNotice}</div>
            )}
            {!!result?.retiredClaims && (result.retiredClaims.replaced.length > 0 || result.retiredClaims.removed.length > 0) && (
              <div className="limitNotice" role="status" data-retired-notice>
                {(() => {
                  // The located line names where each item went ("OpenAI API (Skills)"), JH-4;
                  // a run from before carries no locations, so fall back to the plain line.
                  const located = normalizeRetiredLocations(result.retiredClaims.locations);
                  const removedLine = neverSayNotice(located) || (result.retiredClaims.removed.length > 0 ? `Removed because you asked us never to say it: ${result.retiredClaims.removed.join("; ")}.` : "");
                  const replacedLine = result.retiredClaims.replaced.length > 0 ? `From your list on My CV: ${result.retiredClaims.replaced.map((r) => `"${r.from}" now reads "${r.to}"`).join("; ")}.` : "";
                  return [removedLine, replacedLine].filter(Boolean).join(" ");
                })()}
              </div>
            )}
            {factGuardList.length > 0 && (
              <div className="limitNotice factGuardNotice" role="status" data-fact-guard>
                <div className="limitNotice__title">Check these before you download</div>
                {factGuardList.map((notice) => (
                  <div key={notice.kind} className="factGuardNotice__group" data-fact-guard-kind={notice.kind}>
                    <p className="limitNotice__body">{notice.label}</p>
                    <ul className="factGuardNotice__list">
                      {notice.items.map((item) => (
                        <li key={item}>
                          <span>{notice.kind === "liftedPhrases" ? `“${item}”` : item}</span>
                          <button
                            type="button"
                            className="inlineLink"
                            onClick={() => setFactGuardOk((ok) => [...ok, `${factGuardRun}|${factGuardItemKey(notice.kind, item)}`])}
                            aria-label={`OK: ${item}`}
                            data-fact-guard-ok
                          >
                            OK
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {/* Focus leaving either editable preview re-runs the claim check
                on the edited text (focusout bubbles; the previews stay memo'd
                and untouched). */}
            {(appliedState === "saved" || appliedState === "already") && (editedAfterSave || (appliedResult !== null && result !== appliedResult)) && (
              <div className="limitNotice" role="status" data-changed-since-saved>
                Changed since you saved it. Applications keeps the CV and letter as they were when you clicked Applied. The downloads here give this version.
              </div>
            )}
            <div onBlur={onPreviewBlur} onClick={onPreviewClick} onInput={onPreviewInput}>
              <CvPreview
                appliedLabel={
                  appliedChecking
                    ? "Checking…"
                    : appliedState === "saving"
                      ? "Saving…"
                      : appliedState === "saved"
                        ? "Saved to Applications ✓"
                        : appliedState === "already"
                          ? "Already in Applications"
                          : "I applied. Save to Applications"
                }
                appliedDisabled={blocked || appliedChecking || appliedState === "saving" || appliedState === "saved" || appliedState === "already"}
                appliedTitle={blocked ? "Fix the flagged claims first" : undefined}
                trackerHref={
                  appliedState === "saved" || appliedState === "already"
                    ? appliedId ? `/applications?saved=${encodeURIComponent(appliedId)}` : "/applications"
                    : undefined
                }
                newJobLabel={appliedState === "saved" || appliedState === "already" ? "Start a new job" : undefined}
                pagesNote={
                  quality
                    ? `About ${quality.pages.pages} ${quality.pages.pages === 1 ? "page" : "pages"} at the download's spacing${
                        quality.pages.overBudget ? " — over the two-page limit" : overOnePage ? " — over the one page you chose" : ""
                      }`
                    : undefined
                }
                pagesWarn={!!quality && (overOnePage || quality.pages.overBudget)}
                key={previewKey}
                ref={previewRef}
                data={cvData}
                profile={displayProfile}
                formatStyle={normalizeFormatStyle(result.formatStyle)}
                rightToWorkForForms={rtwForForms}
                rightToWorkUnset={!!eligibility && !rtwForForms}
                targetPages={onePageTarget}
                downloadsDisabledReason={contactBlock || downloadReason || retiredCvReason || (staleRun ? STALE_REASON : undefined)}
                sectionOrder={runSectionOrder}
                fileBaseName={buildFileBaseName(displayProfile, result.analysis, "CV")}
                downloadsDisabled={blocked || staleRun || !!contactBlock || !!retiredCvReason}
                fixClaimsAvailable={blocked && fixable}
                fixingClaims={fixingClaims}
              />
              {/* The answer bank for the application form (lib/answerBank), from the Eligibility answers. */}
              <FormAnswers facts={eligibility} />
              {(result.poolFit?.message || result.poolFit?.pinWarning || (result.poolFit?.techLeftOut?.length ?? 0) > 0) && (
                <div className="limitNotice" role="status" data-pool-fit>
                  {[
                    result.poolFit?.message,
                    result.poolFit?.pinWarning,
                    (result.poolFit?.techLeftOut?.length ?? 0) > 0 ? `Left off the tech lines, because your skill levels list marks them as learning: ${result.poolFit!.techLeftOut!.join(", ")}.` : "",
                  ].filter(Boolean).join(" ")}
                </div>
              )}
              {result.projectsUsed && result.projectsUsed.length > 0 && (
                <ProjectsUsed used={result.projectsUsed} cards={preferences.projectCards} busy={swapBusy} error={swapError} note={swapNote} onSwap={(i, id) => void swapProject(i, id, onePageTarget === 1)} />
              )}
              {result.bulletChanges && (result.bulletChanges.experience || result.bulletChanges.projects.length > 0) && (
                <details className="changesView" data-bullet-changes>
                  <summary>
                    Changes from your main CV
                    {result.bulletChanges.experience && (
                      <span className="changesView__counts">
                        {" "}— {result.bulletChanges.experience.kept} kept, {result.bulletChanges.experience.edited} edited,{" "}
                        {result.bulletChanges.experience.dropped} left out
                        {result.bulletChanges.experience.added > 0 ? `, ${result.bulletChanges.experience.added} not in the main CV` : ""}
                      </span>
                    )}
                  </summary>
                  <p className="fitEvidence">
                    Every experience bullet is one from your main CV, chosen and reordered for this job, with at most two words changed. {result.bulletChanges.protocol ? "Each bullet was matched to your main CV by its number." : "The bullets came back without numbers, so the comparison below is by closest match."}{" "}
                    Roles run newest first{result.bulletChanges.chronology?.moved ? " (reordered by date)" : ""}. Role titles, employers and dates are the main CV&apos;s, verbatim
                    {result.bulletChanges.headers && (result.bulletChanges.headers.locked.length > 0 || result.bulletChanges.headers.droppedEmpty.length > 0)
                      ? ` (${[
                          result.bulletChanges.headers.locked.length > 0 ? `${result.bulletChanges.headers.locked.length} restored` : "",
                          result.bulletChanges.headers.droppedEmpty.length > 0 ? `${result.bulletChanges.headers.droppedEmpty.length} invented role${result.bulletChanges.headers.droppedEmpty.length === 1 ? "" : "s"} removed` : "",
                        ]
                          .filter(Boolean)
                          .join(", ")})`
                      : ""}
                    .
                  </p>
                  {result.bulletChanges.headers && result.bulletChanges.headers.locked.length > 0 && (
                    <ul className="atsList" data-header-lock>
                      {result.bulletChanges.headers.locked.map((h, i) => (
                        <li key={i}>
                          <span className="changesView__diff">&ldquo;{h.output}&rdquo;</span> → {h.master}
                        </li>
                      ))}
                    </ul>
                  )}
                  {[...(result.bulletChanges.experience?.roles ?? []), ...result.bulletChanges.projects].map((r, ri) => (
                    <div key={ri} className="changesView__role">
                      <div className="changesView__title">
                        {r.role}
                        {r.reordered && <span className="changesView__tag">reordered</span>}
                      </div>
                      <ul className="atsList">
                        {r.bullets.map((b, bi) => (
                          <li key={bi} data-status={b.status}>
                            <span className="changesView__status">{b.status === "kept" ? "kept" : b.status === "edited" ? "edited" : b.status === "reverted" ? "reverted to your main CV" : "not in your main CV"}</span>
                            <span>
                              {b.output}
                              {b.status === "edited" && (b.from.length > 0 || b.to.length > 0) && (
                                <span className="changesView__diff">
                                  {" "}({b.from.length > 0 ? b.from.join(" ") : "—"} → {b.to.length > 0 ? b.to.join(" ") : "—"})
                                </span>
                              )}
                            </span>
                          </li>
                        ))}
                        {r.dropped.map((d, di) => (
                          <li key={`d${di}`} data-status="dropped">
                            <span className="changesView__status">left out</span>
                            <span>{d.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </details>
              )}
              {result.isFreeMatch && (result.coveredBy || result.gaps) && (
                <div className="inputCard" style={{ marginTop: "var(--space-6)" }} data-tl4-coverage>
                  <h2 className="clHeading">Requirement coverage</h2>
                  {result.coveredBy && Object.keys(result.coveredBy).length > 0 && (
                    <ul className="atsList" style={{ marginBottom: "var(--space-3)" }}>
                      {Object.entries(result.coveredBy).map(([req, excerpt]) => (
                        <li key={req} data-status="pass">
                          <span className="changesView__status">covered</span>
                          <span>
                            <strong>{req}</strong>
                            {" — "}
                            <span style={{ color: "var(--text-subtle)" }}>{excerpt}{excerpt.length >= 60 ? "…" : ""}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {result.gaps && result.gaps.length > 0 && (
                    <ul className="atsList">
                      {result.gaps.map((gap) => (
                        <li key={gap} data-status="missing">
                          <span className="changesView__status">gap</span>
                          <span>{gap}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {result.gaps && result.gaps.length === 0 && (
                    <p className="cardNote">All requirements are covered.</p>
                  )}
                </div>
              )}
              {result.isFreeMatch && webGpuCapable && preferences.useLaptopAi !== false && (
                <div className="inputCard" style={{ marginTop: "var(--space-6)" }}>
                  <h2 className="clHeading">Polish on this laptop</h2>
                  <p className="cardNote" style={{ marginBottom: "var(--space-4)" }}>
                    Rewrites up to 3 bullets and your summary toward the job keywords — using a local AI model on your laptop. Nothing leaves your computer.
                  </p>
                  {!polishResult && (
                    <div>
                      {polishLoading ? (
                        <div>
                          <p className="cardNote" style={{ marginBottom: "var(--space-2)" }}>
                            {polishProgress
                              ? polishProgress.text || `Loading… ${Math.round(polishProgress.progress * 100)}%`
                              : "Starting up local AI…"}
                          </p>
                          {polishProgress && (
                            <div
                              role="progressbar"
                              aria-valuenow={Math.round(polishProgress.progress * 100)}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              style={{ height: "4px", background: "var(--border)", borderRadius: "2px", overflow: "hidden", marginBottom: "var(--space-2)" }}
                            >
                              <div style={{ height: "100%", width: `${Math.round(polishProgress.progress * 100)}%`, background: "var(--amber)", transition: "width 0.3s ease" }} />
                            </div>
                          )}
                        </div>
                      ) : (
                        <Button
                          onClick={async () => {
                            setPolishLoading(true);
                            setPolishError("");
                            try {
                              const [{ getOrLoadEngine }, { polishSmartMatch }] = await Promise.all([
                                import("@/lib/browserAi/engine"),
                                import("@/lib/browserAi/polish"),
                              ]);
                              const engine = await getOrLoadEngine((report) => setPolishProgress(report));
                              const smResult = {
                                sections: {
                                  summary: result.summary ?? "",
                                  skills: result.skills ?? "",
                                  experience: result.experience ?? "",
                                  projects: {},
                                },
                                coverage: 0,
                                gaps: result.gaps ?? [],
                                evidenceIds: result.evidenceIds ?? [],
                                isFreeMatch: true as const,
                                coveredBy: result.coveredBy ?? {},
                              };
                              const base = { summary: result.summary ?? "", experience: result.experience ?? "" };
                              const pr = await polishSmartMatch({
                                engine,
                                result: smResult,
                                jdText: jobDescription,
                                cvText: masterCvText,
                                retiredClaims: preferences.retiredClaims ?? [],
                              });
                              const applied = applyPolishedLines(base.summary, base.experience, pr.lines, new Set(), {
                                registry: claims,
                                sources: [masterCvText, projectsPool],
                                grafts: runGrafts,
                                skills: result.skills ?? "",
                                projects: result.projects,
                                coverLetter: result.coverLetter ?? "",
                                extraSources: [resultJd ?? jobDescription],
                                skillsShape: STYLE_RULES[normalizeFormatStyle(result.formatStyle)].skills,
                              });
                              setPolishBase(base);
                              setPolishResult({ ...pr, lines: applied.lines, keptCount: applied.lines.filter((line) => line.kept).length });
                              setPolishUndone(new Set());
                              setResult((current) => (current ? { ...current, summary: applied.summary, experience: applied.experience } : current));
                              setPreviewKey((k) => k + 1);
                            } catch (err) {
                              setPolishError(err instanceof Error ? err.message : "Local AI failed to start. Try again.");
                            } finally {
                              setPolishLoading(false);
                              setPolishProgress(null);
                            }
                          }}
                        >
                          Polish on this laptop (free, private){" "}
                          <span style={{ color: "var(--text-subtle)", fontWeight: 400, fontSize: "0.9em" }}>~640 MB first use</span>
                        </Button>
                      )}
                      {polishError && (
                        <p className="cardNote" style={{ color: "var(--danger)", marginTop: "var(--space-2)" }}>{polishError}</p>
                      )}
                    </div>
                  )}
                  {polishResult && (
                    <div>
                      <p className="cardNote" style={{ marginBottom: "var(--space-3)" }}>
                        {polishResult.keptCount === 0
                          ? "No improvements found — the original text already matches the keywords."
                          : `Kept ${polishResult.keptCount} of ${polishResult.lines.length} line${polishResult.lines.length === 1 ? "" : "s"}.`}
                      </p>
                      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
                        {polishResult.lines.map((line, i) => {
                          const undone = polishUndone.has(i);
                          return (
                            <li key={i} style={{ background: "var(--surface-2)", borderRadius: "var(--r-sm)", padding: "var(--space-3)" }}>
                              <p style={{ margin: 0, fontSize: "var(--fs-sm)", color: "var(--text-subtle)", marginBottom: "var(--space-1)" }}>
                                {line.kept && !undone ? "✓ improved" : "original"}
                              </p>
                              <p style={{ margin: 0 }}>{undone ? line.original : line.polished}</p>
                              {line.kept && (
                                <button
                                  className="linkBtn"
                                  style={{ marginTop: "var(--space-2)" }}
                                  onClick={() => {
                                    if (!polishBase || !polishResult) return;
                                    const next = new Set(polishUndone);
                                    if (next.has(i)) next.delete(i);
                                    else next.add(i);
                                    setPolishUndone(next);
                                    const applied = applyPolishedLines(polishBase.summary, polishBase.experience, polishResult.lines, next, {
                                      registry: claims,
                                      sources: [masterCvText, projectsPool],
                                      grafts: runGrafts,
                                      skills: result.skills ?? "",
                                      projects: result.projects,
                                      coverLetter: result.coverLetter ?? "",
                                      extraSources: [resultJd ?? jobDescription],
                                      skillsShape: STYLE_RULES[normalizeFormatStyle(result.formatStyle)].skills,
                                    });
                                    setResult((current) => (current ? { ...current, summary: applied.summary, experience: applied.experience } : current));
                                    setPreviewKey((k) => k + 1);
                                  }}
                                >
                                  {undone ? "Restore improvement" : "Undo"}
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      <div style={{ display: "flex", gap: "var(--space-3)", marginTop: "var(--space-4)" }}>
                        <Button onClick={() => { setPolishResult(null); setPolishUndone(new Set()); setPolishError(""); }}>
                          Polish again
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {result.isFreeMatch && !result.coverLetter && (
                <div className="inputCard" style={{ marginTop: "var(--space-6)" }}>
                  <h2 className="clHeading">Cover Letter</h2>
                  <p className="cardNote" style={{ marginBottom: "var(--space-4)" }}>
                    Built only from your CV. Nothing invented.
                  </p>
                  {freeLetterError && (
                    <StatusText tone="error">{freeLetterError}</StatusText>
                  )}
                  <div className="actions">
                    <Button onClick={runFreeLetter} disabled={freeLetterLoading} data-letter-smart>
                      {freeLetterLoading ? "Writing…" : "Write letter free"}
                    </Button>
                    <Button variant="secondary" onClick={startFreePractice} data-free-practice>
                      Practice interview free
                    </Button>
                  </div>
                </div>
              )}
              {freePracticeQuestions && (
                <FreePractice
                  questions={freePracticeQuestions}
                  company={realValue(result.analysis?.company_name) || undefined}
                  onDone={() => setFreePracticeQuestions(null)}
                  startImmediately
                />
              )}
              {result.coverLetter && (
                <>
                  <div className="actions">
                    <Button variant="secondary" onClick={startFreePractice} data-free-practice>
                      Practice interview free
                    </Button>
                  </div>
                  <h2 className="clHeading">Cover Letter</h2>
                  <CoverLetterPreview
                    key={previewKey}
                    ref={coverRef}
                    coverLetter={result.coverLetter}
                    fileBaseName={buildFileBaseName(displayProfile, result.analysis, "CoverLetter")}
                    downloadsDisabled={letterBlocked}
                    downloadsDisabledReason={letterReason}
                    attestation={
                      letterUnchecked && result.supportCheck
                        ? {
                            checked: letterAttested,
                            onChange: (v) => setAttestedFor(v ? (tailorSessionId ?? "run") : null),
                            unverified: result.supportCheck.unverified,
                            note: supportSkippedText(result.supportCheck),
                          }
                        : null
                    }
                  />
                </>
              )}
            </div>
            <LocalTailorPanel jobDescription={jobDescription} paidSummary={result.summary ?? ""} />
            <ChecksPassed>
            {result.supportCheck && !result.supportCheck.skipped && (result.supportCheck.changed.length > 0 || result.supportCheck.unverified.length > 0) && (
              <div className="limitNotice" role="status" data-support-check>
                <div className="limitNotice__title">Checked against your main CV</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    Every sentence about your past in the summary and the letter was checked against your main CV.{" "}
                    {result.supportCheck.changed.length === 0 ? "" : result.supportCheck.changed.length === 1 ? "One said" : `${result.supportCheck.changed.length} said`}
                    {result.supportCheck.changed.length > 0 ? " something it doesn't show:" : ""}
                  </p>
                  {result.supportCheck.unverified.length > 0 && (
                    <p className="fitEvidence" data-support-unverified>
                      {result.supportCheck.unverified.length === 1 ? "One sentence" : `${result.supportCheck.unverified.length} sentences`}
                      {" "}the check could not trace to a line of your CV — read {result.supportCheck.unverified.length === 1 ? "it" : "them"} yourself before sending:{" "}
                      {result.supportCheck.unverified.map((s, i) => (
                        <span key={i} className="changesView__diff">
                          &ldquo;{clip(s)}&rdquo;{i < result.supportCheck!.unverified.length - 1 ? " · " : ""}
                        </span>
                      ))}
                    </p>
                  )}
                  {result.supportCheck.changed.length > 0 && (
                  <ul className="atsList">
                    {result.supportCheck.changed.map((c, i) => (
                      <li key={i} data-support-change={c.action}>
                        <Badge variant="dot" tone={c.action === "removed" ? "miss" : "rec"}>{c.action === "removed" ? "−" : "→"}</Badge>
                        <span>
                          <strong>{c.section === "summary" ? "Summary" : "Cover letter"}</strong> — {c.action}: &ldquo;{clip(c.sentence)}&rdquo;
                          {c.replacement && <span className="changesView__diff"> (now &ldquo;{clip(c.replacement)}&rdquo;)</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                  )}
                </div>
              </div>
            )}
            {(result.formatFixes?.appliedFor?.length || result.formatFixes?.tools || result.formatFixes?.summary || result.formatFixes?.unsupportedTools || result.formatFixes?.competencies || result.formatFixes?.restoredTools || result.formatFixes?.leadTools || result.formatFixes?.skillLines || result.formatFixes?.duplicateLines || result.formatFixes?.strayLines || result.formatFixes?.spelling || result.formatFixes?.pageOverflow || (isUnlimited && result.formatFixes?.style && (result.formatFixes.style.debolded + result.formatFixes.style.highlightsStripped + result.formatFixes.style.fullStopsStripped + result.formatFixes.style.swapped.length > 0))) && (
              <div className="limitNotice" role="status" data-format-fixes>
                <div className="limitNotice__title">Formatting rules applied</div>
                <div className="limitNotice__body">
                  <ul className="atsList">
                    {result.formatFixes.tools && (
                      <li data-format-fix="tools">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          Technical Tools ran to {result.formatFixes.tools.kept.length + result.formatFixes.tools.dropped.length}; kept the{" "}
                          {result.formatFixes.tools.kept.length} most relevant to this role and dropped:{" "}
                          {result.formatFixes.tools.dropped.join(", ")}. Add one back in the preview if it matters more than a term shown.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.summary && (
                      <li data-format-fix="summary">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          {result.formatFixes.summary.words
                            ? `The summary came back at ${result.formatFixes.summary.words} words; kept the first ${result.formatFixes.summary.kept} sentences so it reads in seconds.`
                            : `The summary came back as ${result.formatFixes.summary.sentences} sentences; kept the first ${result.formatFixes.summary.kept}, one per line.`}{" "}
                          Check they still carry the role title and your strongest figure.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.unsupportedTools && result.formatFixes.unsupportedTools.length > 0 && (
                      <li data-format-fix="unsupported-tools">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          Dropped from Technical Tools because your main CV never names them: {result.formatFixes.unsupportedTools.join(", ")}.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.competencies && result.formatFixes.competencies.length > 0 && (
                      <li data-format-fix="competencies">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          Dropped from Functional Competencies because your main CV shows no such work: {result.formatFixes.competencies.join("; ")}.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.restoredTools && result.formatFixes.restoredTools.length > 0 && (
                      <li data-format-fix="restored-tools">
                        <Badge variant="dot" tone="hit">+</Badge>
                        <span>
                          Put back on Technical Tools because the job description asks for them and your main CV lists them: {result.formatFixes.restoredTools.join(", ")}.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.leadTools && result.formatFixes.leadTools.moved.length + result.formatFixes.leadTools.dropped.length > 0 && (
                      <li data-format-fix="lead-tools">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          {result.formatFixes.leadTools.moved.length > 0 && <>Moved out of the first 8 Technical Tools: {result.formatFixes.leadTools.moved.join(", ")}. </>}
                          {result.formatFixes.leadTools.dropped.length > 0 && <>Left off Technical Tools, which is too short to hold it after the first 8: {result.formatFixes.leadTools.dropped.join(", ")}.</>}
                        </span>
                      </li>
                    )}
                    {result.formatFixes.skillLines && (
                      <li data-format-fix="skill-lines">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>{skillLinesNotice(result.formatFixes.skillLines)}</span>
                      </li>
                    )}
                    {result.formatFixes.pageOverflow && (
                      <li data-format-fix="page-overflow" data-page-fits={result.formatFixes.pageOverflow.fits ? "yes" : "no"}>
                        <Badge variant="dot" tone={result.formatFixes.pageOverflow.fits ? "rec" : "miss"}>{result.formatFixes.pageOverflow.fits ? "→" : "✕"}</Badge>
                        <span>
                          The PDF ran to {result.formatFixes.pageOverflow.pagesBefore} pages against the {result.formatFixes.pageOverflow.target}-page limit
                          {result.formatFixes.pageOverflow.dropped.length > 0
                            ? `, so the ${result.formatFixes.pageOverflow.dropped.length === 1 ? "least relevant bullet was" : `${result.formatFixes.pageOverflow.dropped.length} least relevant bullets were`} left out: ${result.formatFixes.pageOverflow.dropped
                                .slice(0, 3)
                                .map((d) => `“${clip(d.bullet, 70)}” (${d.owner})`)
                                .join("; ")}${result.formatFixes.pageOverflow.dropped.length > 3 ? " and more" : ""}`
                            : ""}
                          {result.formatFixes.pageOverflow.fits ? `. It now fits on ${result.formatFixes.pageOverflow.pagesAfter}.` : `. It still runs to ${result.formatFixes.pageOverflow.pagesAfter} — cut more in the preview.`}
                        </span>
                      </li>
                    )}
                    {(result.formatFixes.appliedFor?.length ?? 0) > 0 && (
                      <li data-format-fix="applied-for">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>The summary no longer names the job you are applying for (&ldquo;…, applying for the … role&rdquo;): the clause came out of {result.formatFixes.appliedFor!.length === 1 ? "one sentence" : `${result.formatFixes.appliedFor!.length} sentences`}.</span>
                      </li>
                    )}
                    {result.formatFixes.spelling && result.formatFixes.spelling.count > 0 && (
                      <li data-format-fix="spelling">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          British spelling throughout: {result.formatFixes.spelling.count === 1 ? "one word" : `${result.formatFixes.spelling.count} words`} changed
                          {result.formatFixes.spelling.examples.length > 0 ? ` (${result.formatFixes.spelling.examples.join(", ")})` : ""}. Recruiter searches match either spelling.
                        </span>
                      </li>
                    )}
                    {/* The style pass (lib/stylePass): what the style's bullet rules changed. */}
                    {isUnlimited && result.formatFixes.style && (result.formatFixes.style.debolded + result.formatFixes.style.highlightsStripped + result.formatFixes.style.fullStopsStripped + result.formatFixes.style.swapped.length > 0) && (
                      <li data-format-fix="style">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          {styleLabel} style:{" "}
                          {[
                            result.formatFixes.style.debolded > 0 ? `bold removed from ${result.formatFixes.style.debolded} bullet${result.formatFixes.style.debolded === 1 ? "" : "s"}` : "",
                            result.formatFixes.style.highlightsStripped > 0 ? `${result.formatFixes.style.highlightsStripped} “Highlight:” prefix${result.formatFixes.style.highlightsStripped === 1 ? "" : "es"} dropped` : "",
                            result.formatFixes.style.fullStopsStripped > 0 ? `the full stop taken off ${result.formatFixes.style.fullStopsStripped} bullet${result.formatFixes.style.fullStopsStripped === 1 ? "" : "s"}` : "",
                            result.formatFixes.style.swapped.length > 0 ? `${result.formatFixes.style.swapped.map((s) => `“${s.from}” → “${s.to || "(dropped)"}”`).join(", ")}` : "",
                          ]
                            .filter(Boolean)
                            .join("; ")}
                          .{result.formatFixes.style.swapped.length > 0 ? " Every swap stays within the two words that a main CV bullet may change." : ""}
                        </span>
                      </li>
                    )}
                    {result.formatFixes.strayLines && result.formatFixes.strayLines.length > 0 && (
                      <li data-format-fix="stray-lines">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          {result.formatFixes.strayLines.length === 1 ? "A line" : `${result.formatFixes.strayLines.length} lines`} under the skills labels{" "}
                          {result.formatFixes.strayLines.length === 1 ? "was" : "were"} not skills and {result.formatFixes.strayLines.length === 1 ? "was" : "were"} dropped:{" "}
                          {result.formatFixes.strayLines.slice(0, 3).map((l) => `“${clip(l, 80)}”`).join(" · ")}
                          {result.formatFixes.strayLines.length > 3 ? ` and ${result.formatFixes.strayLines.length - 3} more` : ""}
                        </span>
                      </li>
                    )}
                    {result.formatFixes.duplicateLines && result.formatFixes.duplicateLines.length > 0 && (
                      <li data-format-fix="duplicate-lines">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          A skills line was written twice; the later copy was dropped:{" "}
                          {result.formatFixes.duplicateLines.map((l) => `“${clip(l, 80)}”`).join(" · ")}
                        </span>
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            )}
            {result.variantLeadSkills && result.variantLeadSkills.dropped.length > 0 && (
              <div className="limitNotice" role="status" data-lead-skills-skipped>
                <div className="limitNotice__title">Skills not shown first</div>
                <div className="limitNotice__body">
                  {leadSkillsNotice(result.variantLeadSkills.dropped)} Change the level on My CV if it is production work, or remove it from the headline&apos;s skills.
                </div>
              </div>
            )}
            {result.fallback && (
              <div className="limitNotice" role="status" data-fallback-notice>
                <div className="limitNotice__title">Ran on OpenRouter</div>
                <div className="limitNotice__body">{fallbackNotice(result.fallback)}</div>
              </div>
            )}
            {result.fastMode && (
              <div className="limitNotice" role="status" data-fast-mode-notice>
                <div className="limitNotice__title">What ran on the free model</div>
                <div className="limitNotice__body">
                  Free models are slow, so four second attempts were skipped: the job title in the summary, weak bullets, the claims rewrite, and names in the letter (a sentence naming a place or product that your sources do not name was removed instead). Every automatic check still ran.{" "}
                  {fastCheckText(result.supportCheck)}
                </div>
              </div>
            )}
            {graduateLayout?.changed && (
              <div className="limitNotice" role="status" data-graduate-layout>
                <div className="limitNotice__title">Graduate-scheme layout</div>
                <div className="limitNotice__body">
                  This job is screened on the degree first, so Education sits under the summary for this CV. Your saved section order is unchanged.
                </div>
                <div className="limitNotice__cta">
                  <Button type="button" variant="secondary" onClick={() => setStandardOrderFor(tailorSessionId ?? "run")}>
                    Use my standard order for this CV
                  </Button>
                </div>
              </div>
            )}
            {result.pageFit &&
              (() => {
                const fit = result.pageFit;
                const leftOutTotal = fit.leftOut.experience.length + fit.leftOut.projects.length + fit.leftOut.summary.length + fit.leftOut.tools.length;
                // Two pages with nothing to report: the CV fitted as written.
                if (fit.target === 2 && fit.fits && leftOutTotal === 0 && fit.restored.length === 0) return null;
                const title =
                  fit.target === 1
                    ? fit.fits ? "Fitted to one page" : "Could not fit one page"
                    : !fit.fits ? "Could not fit two pages" : fit.restored.length > 0 ? "Filled to two pages from your main CV" : "Fitted to two pages";
                return (
                  <div className="limitNotice" role="status" data-page-fit={`${fit.target}-${fit.fits ? "fits" : "over"}`}>
                    <div className="limitNotice__title">{title}</div>
                    <div className="limitNotice__body">
                      {fit.target === 1
                        ? "You chose a one-page CV on My CV, so the download is laid out to one."
                        : "The download is laid out to two pages."}
                      {fit.restored.length > 0 && " These bullets from your main CV were put back to fill the second page:"}
                      {leftOutTotal > 0 && " Left out for length — paste one back into the preview if it matters more than what stayed:"}
                      {fit.target === 1 && leftOutTotal === 0 && " Nothing had to be left out."}
                      {!fit.fits && " Even at the tightest spacing it still runs over: shorten the remaining bullets in the preview."}
                      <ul className="atsList">
                        {fit.restored.map((r, i) => (
                          <li key={`r${i}`}>{r.section ? `${r.section}: ` : ""}{r.bullet}</li>
                        ))}
                        {fit.leftOut.summary.map((s, i) => (
                          <li key={`s${i}`}>Summary: {s}</li>
                        ))}
                        {fit.leftOut.tools.length > 0 && <li>Technical Tools: {fit.leftOut.tools.join(", ")}</li>}
                        {fit.leftOut.experience.map((e, i) => (
                          <li key={`e${i}`}>{e.role ? `${e.role}: ` : ""}{e.bullet}</li>
                        ))}
                        {fit.leftOut.projects.map((p, i) => (
                          <li key={`p${i}`}>{p.project}: {p.bullet}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })()}
            {result.rtwStripped && (result.rtwStripped.cv.length > 0 || result.rtwStripped.letter.length > 0) && (
              <div className="limitNotice" role="status" data-rtw-stripped>
                <div className="limitNotice__title">Right to Work kept off the document</div>
                <div className="limitNotice__body">
                  Your setting keeps immigration status off the CV, so these sentences were removed
                  {result.rtwStripped.cv.length > 0 && result.rtwStripped.letter.length > 0
                    ? " from the CV and the cover letter"
                    : result.rtwStripped.cv.length > 0
                      ? " from the CV"
                      : " from the cover letter"}
                  . The wording is still in the copy block below for application forms.
                  <ul className="atsList">
                    {[...result.rtwStripped.cv, ...result.rtwStripped.letter].map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {result.letterCheck &&
              ((result.letterCheck.lint?.secondPerson.length ?? 0) > 0 ||
                (result.letterCheck.lint?.restatedJd.length ?? 0) > 0 ||
                (result.letterCheck.pageFit?.removed.length ?? 0) > 0 ||
                result.letterCheck.pageFit?.fits === false ||
                (result.letterCheck.honestGap?.expected && !result.letterCheck.honestGap.stated)) && (
                <div className="limitNotice" role="status" data-letter-lint>
                  <div className="limitNotice__title">Cover letter shape</div>
                  <div className="limitNotice__body">
                    <ul className="atsList">
                      {(result.letterCheck.lint?.restatedJd ?? []).map((s, i) => (
                        <li key={`r${i}`} data-letter-restated>
                          <Badge variant="dot" tone="miss">−</Badge>
                          <span>Removed. It told the reader their own job description back: &ldquo;{clip(s)}&rdquo;</span>
                        </li>
                      ))}
                      {(result.letterCheck.lint?.secondPerson ?? []).map((s, i) => (
                        <li key={`s${i}`} data-letter-second-person>
                          <Badge variant="dot" tone="miss">−</Badge>
                          <span>Removed — it narrated what the reader gets instead of stating a fact: &ldquo;{clip(s)}&rdquo;</span>
                        </li>
                      ))}
                      {result.letterCheck.pageFit && result.letterCheck.pageFit.removed.length > 0 && (
                        <li data-letter-page-fit>
                          <Badge variant="dot" tone="miss">−</Badge>
                          <span>
                            Fitted to one page: {result.letterCheck.pageFit.removed.length} sentence{result.letterCheck.pageFit.removed.length === 1 ? "" : "s"} removed from the
                            longest paragraph{result.letterCheck.pageFit.fits ? "" : " — it still runs over; shorten it in the preview"} (&ldquo;{clip(result.letterCheck.pageFit.removed[0])}&rdquo;
                            {result.letterCheck.pageFit.removed.length > 1 ? " and more" : ""}).
                          </span>
                        </li>
                      )}
                      {result.letterCheck.honestGap?.expected && !result.letterCheck.honestGap.stated && (
                        <li data-letter-gap>
                          <Badge variant="dot" tone="rec">?</Badge>
                          <span>
                            The job description asks for {result.letterCheck.honestGap.gaps.slice(0, 3).join(", ")}
                            {result.letterCheck.honestGap.gaps.length > 3 ? " and more" : ""}, which your main CV never shows, and the letter does not say so. One plain sentence that names the gap and your nearest real experience reads better than silence. Add it in the preview if you agree.
                          </span>
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              )}
            {result.rightToWork &&
              (result.rightToWork.asked.length > 0 || result.rightToWork.inserted || result.rightToWork.availability.replaced.length > 0 || result.rightToWork.availability.removed.length > 0 || !!result.rightToWork.appended) && (
                <div className="limitNotice" role="status" data-rtw-reconciled>
                  <div className="limitNotice__title">Right to work and availability come from your Eligibility answers</div>
                  <div className="limitNotice__body">
                    {result.rightToWork.appended && (
                      <p className="fitEvidence" data-rtw-appended>
                        The summary ends with your availability, written from your Eligibility answers: &ldquo;{result.rightToWork.appended}&rdquo;
                      </p>
                    )}
                    {result.rightToWork.inserted && (
                      <p className="fitEvidence" data-rtw-inserted>
                        The letter closes with your right-to-work statement: &ldquo;{result.rightToWork.statement}&rdquo;
                      </p>
                    )}
                    {result.rightToWork.availability.replaced.map((r, i) => (
                      <p key={i} className="fitEvidence" data-rtw-availability-replaced>
                        &ldquo;{clip(r.from)}&rdquo; became your own answer: &ldquo;{r.to}&rdquo;
                      </p>
                    ))}
                    {result.rightToWork.availability.removed.length > 0 && (
                      <p className="fitEvidence" data-rtw-availability-removed>
                        Removed, because it is not an answer you gave on My CV:{" "}
                        {result.rightToWork.availability.removed.map((s) => `“${clip(s)}”`).join(" · ")}
                      </p>
                    )}
                    {result.rightToWork.asked.length > 0 && (
                      <p className="fitEvidence" data-rtw-asked>
                        Answer{" "}
                        {result.rightToWork.asked.includes("status") && result.rightToWork.asked.includes("availability")
                          ? "your right to work and your availability"
                          : result.rightToWork.asked.includes("status")
                            ? "your right to work"
                            : "your availability"}{" "}
                        under Eligibility on <Link href="/customize">My CV</Link>, so the letter can state it in your words.
                      </p>
                    )}
                  </div>
                </div>
              )}
            {isUnlimited && result && styleCheck && STYLE_RULES[normalizeFormatStyle(result.formatStyle)].check && (
              <div className="limitNotice" role="status" data-style-check={summarizeStyleCheck(styleCheck).fail}>
                <div className="limitNotice__title">{styleLabel} format check</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    Our own check of the {styleLabel}{" "}style&apos;s rules on the document as it stands — not a score from anywhere, and it never
                    holds a download.
                  </p>
                  <ul className="atsList">
                    {styleCheck.map((item) => (
                      <li key={item.key} data-style-item={item.key} data-style-status={item.status}>
                        <Badge variant="dot" tone={item.status === "fail" ? "miss" : item.status === "pass" ? "hit" : "rec"}>
                          {item.status === "fail" ? "✕" : item.status === "pass" ? "✓" : "–"}
                        </Badge>
                        <span>
                          <strong>{item.label}</strong> — {item.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="fitEvidence">Edit the preview below; this read updates when you click away or re-check.</p>
                </div>
                <div className="limitNotice__cta">
                  <Button variant="secondary" onClick={recheckClaims} data-style-recheck>Check again</Button>
                </div>
              </div>
            )}
            {isUnlimited && result?.masterCvNotes && result.masterCvNotes.length > 0 && (
              <div className="limitNotice" role="status" data-master-cv-notes={result.masterCvNotes.length}>
                <div className="limitNotice__title">Your main CV</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    These bullets break a rule of the {styleLabel} style that the tailoring may not fix for you. It never changes a main CV bullet by more than two words. Edit them on <Link href="/customize">My CV</Link>.
                  </p>
                  <ul className="atsList">
                    {result.masterCvNotes.map((n, i) => (
                      <li key={i} data-master-note={n.where}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          <strong>{clip(n.bullet, 90)}</strong> ({n.owner}) — {n.problem}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            </ChecksPassed>
            </div>
            <aside className="resultsRail" aria-label="Your recruiter search visibility">
              {result.atsScore?.keyword_coverage && (
                <div className="scoreCard">
                  <div className="scoreLabel">
                    Recruiter search visibility, after tailoring
                  </div>
                  <div className="scoreValue">{result.atsScore.keyword_coverage}</div>
                  {beforeAfter && (
                    <p className="scoreBefore" data-score-before={`${beforeAfter.before.matched}/${beforeAfter.before.total}`}>
                      <MainCvText text={scoreChangeLine(beforeAfter)} />
                    </p>
                  )}
                  {verdict && (
                    <div className="scoreVerdict" data-band={verdict.band} data-visibility-verdict data-improved={cardCopy?.improved ? "" : undefined}>
                      {cardCopy?.headline ?? verdict.label}
                    </div>
                  )}
                  {verdict?.fitNote && (
                    <div className="scoreSub" data-fit-reference>
                      {verdict.fitNote}
                    </div>
                  )}
                  {result.atsScore.required_skill_coverage && (
                    <div className="scoreSub">
                      Required skills in the tailored CV: {result.atsScore.required_skill_coverage}
                      {(result.atsScore.required_misses?.length ?? 0) > 0
                        ? ` — not present: ${result.atsScore.required_misses!.join(", ")}`
                        : ""}
                    </div>
                  )}
                  <p className="scoreNote">
                    Recruiters search their list of applicants by key words. This score counts how many of this job&apos;s key words are in your tailored CV. More matches make your CV more likely to appear in their search.
                  </p>

                  {Array.isArray(result.atsScore.hits) && result.atsScore.hits.length > 0 && (
                    <div className="atsGroup">
                      <div className="atsGroupLabel hits">Matched ({result.atsScore.hits.length})</div>
                      <ul className="atsList">
                        {result.atsScore.hits.map((h, i) => (
                          <li key={i}><Badge variant="dot" tone="hit">✓</Badge>{h}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {missSplit.missing.length > 0 && (
                    <div className="atsGroup" data-score-missing>
                      <div className="atsGroupLabel misses">Missing ({missSplit.missing.length})</div>
                      <ul className="atsList">
                        {missSplit.missing.map((m, i) => {
                          const gap = gapFor(normalizeGapCheck(result.gapCheck), m, masterCvText);
                          return (
                            <li key={i} data-miss-class={gap?.class}>
                              <Badge variant="dot" tone="miss">✕</Badge>
                              <span>
                                {m}
                                {gap?.class === "rename" && gap.line && (
                                  <span className="fitEvidence" style={{ display: "block" }}>Your CV may show this as &ldquo;{gap.line}&rdquo;. If it is the same work, you can name it that way in your <Link href="/customize" className="inlineLink" data-main-cv-link>main CV</Link>.</span>
                                )}
                                {gap?.class === "core" && (
                                  <span className="fitEvidence" style={{ display: "block" }}>{gap.learning ? "Being learnt: never claimed." : <MainCvText text="Not in your main CV at all." />}</span>
                                )}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {missSplit.leftOut.length > 0 && (
                    <div className="atsGroup" data-score-left-out>
                      <div className="atsGroupLabel recs">In your main CV, but not in this tailored CV ({missSplit.leftOut.length})</div>
                      <ul className="atsList">
                        {missSplit.leftOut.map((t, i) => (
                          <li key={i}><Badge variant="dot" tone="rec">→</Badge>{t}</li>
                        ))}
                      </ul>
                      <p className="scoreNote">
                        The free check found {missSplit.leftOut.length === 1 ? "this term" : "these terms"} in your <Link href="/customize" className="inlineLink" data-main-cv-link>main CV</Link>. This score reads only the tailored summary, skills, experience and projects. {missSplit.leftOut.length === 1 ? "The term is" : "The terms are"} in another section (for example Education), or in a line this CV left out. You can add {missSplit.leftOut.length === 1 ? "it" : "them"} in the preview. The number above does not change when you edit the preview.
                      </p>
                    </div>
                  )}

                  {Array.isArray(result.atsScore.recommendations) && result.atsScore.recommendations.length > 0 && (
                    <div className="atsGroup" data-score-edits>
                      <div className="atsGroupLabel recs">
                        {cardCopy?.editsHeading ?? (verdict?.band === "weak" ? "Fix first" : verdict?.band === "borderline" ? "Fix before sending" : "Optional edits")}
                      </div>
                      <ul className="atsList">
                        {result.atsScore.recommendations.map((r, i) => (
                          <li key={i}><Badge variant="dot" tone="rec">→</Badge><span><MainCvText text={r} /></span></li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {Array.isArray(result.atsScore.needs_evidence) && result.atsScore.needs_evidence.length > 0 && (
                    <div className="atsGroup" data-needs-evidence>
                      <div className="atsGroupLabel misses">We could not confirm these from your CV ({result.atsScore.needs_evidence.length})</div>
                      <ul className="atsList">
                        {result.atsScore.needs_evidence.map((n, i) => (
                          <li key={i}><Badge variant="dot" tone="miss">?</Badge><span><MainCvText text={n.note} /></span></li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </aside>
          </section>
        )}
        {masterCvText && (
          <Card>
            <ResearchDisclosure>
            <FormField
              label="Company website"
              htmlFor="companyUrl"
              help="Paste the company's website. We read the site and its job adverts, then score how well your CV fits the company. This counts as 1 tailored CV: it uses one of your free ones, and one of today's 3. Looking up the same company again is free for 7 days."
            >
              <div className="researchRow">
                <Input
                  id="companyUrl"
                  value={companyUrl}
                  onChange={(e) => setCompanyUrl(e.target.value)}
                  placeholder="e.g. deliveroo.co.uk"
                  autoComplete="off"
                  spellCheck={false}
                />
                <Button variant="secondary" onClick={() => handleResearch()} disabled={researchLoading || loading}>
                  {researchLoading ? "Researching…" : researchButtonLabel(usage)}
                </Button>
              </div>
            </FormField>
            {researchError && (
              <StatusText style={{ marginTop: "var(--space-3)" }} role="alert">{researchError}</StatusText>
            )}

            {research && !researchLoading && (
              <Card variant="dashed">
                <div className="researchHead">
                  <div>
                    <div className="gateLabel">Company profile</div>
                    <div className="researchName">{research.profile?.company_name || companyUrl}</div>
                    {research.domain && <div className="fitEvidence">{research.domain}</div>}
                  </div>
                  <button type="button" className="inlineLink researchRefresh" onClick={() => handleResearch(true)}>
                    {research.cached ? "Saved result — research again" : "Research again"}
                  </button>
                </div>
                {research.profile?.what_they_build && (
                  <p className="gateNote">
                    {research.profile.what_they_build}
                    {research.profile.target_audience && <> Audience: {research.profile.target_audience}.</>}
                    {research.profile.ai_footprint && <> {research.profile.ai_footprint}</>}
                  </p>
                )}

                {research.fitScore && typeof research.fitScore.total === "number" && (
                  <div className="fitBlock">
                    <div className="fitHeader">
                      <span className={`fitTierBadge ${research.fitScore.tier ?? "low"}`}>
                        {FIT_TIER_META[research.fitScore.tier ?? "low"].emoji}{" "}
                        {FIT_TIER_META[research.fitScore.tier ?? "low"].label}
                      </span>
                      <span className="fitTotal">
                        {research.fitScore.total}
                        <span className="fitOutOf">/100</span>
                      </span>
                    </div>
                    {research.fitScore.headline && <p className="gateNote">{research.fitScore.headline}</p>}
                    <div className="fitBars">
                      {FIT_COMPONENT_META.map(({ key, label, weight }) => {
                        const c = research.fitScore?.components?.[key];
                        if (!c || typeof c.score !== "number") return null;
                        return (
                          <div className="fitBar" key={key}>
                            <div className="fitBarTop">
                              <span>{label} · weighs {weight}%</span>
                              <span>{c.score}</span>
                            </div>
                            <div className="fitBarTrack" role="img" aria-label={`${label}: ${c.score} out of 100`}>
                              <div className="fitBarFill" style={{ width: `${c.score}%` }} />
                            </div>
                            {c.evidence && <p className="fitEvidence">{c.evidence}</p>}
                          </div>
                        );
                      })}
                    </div>
                    {research.fitScore.honest_gaps && (
                      <p className="fitGaps">
                        <strong>Honest gaps:</strong> {research.fitScore.honest_gaps}
                      </p>
                    )}
                  </div>
                )}

                {Array.isArray(research.stackKeywords) && research.stackKeywords.length > 0 && (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">
                      Engineering stack — from {research.jobBoard?.count ?? research.openings?.length ?? 0} live job ads
                    </div>
                    <div className="stackChips">
                      {research.stackKeywords.map((k) => {
                        const matched = research.fitScore?.matched_stack?.some(
                          (m) => m.toLowerCase() === k.keyword.toLowerCase()
                        );
                        return (
                          <span key={k.keyword} className={"stackChip" + (matched ? " matched" : "")}>
                            {matched ? "✓ " : ""}{k.keyword}
                          </span>
                        );
                      })}
                    </div>
                    <p className="fitEvidence">✓ = already evidenced in your main CV.</p>
                  </div>
                )}

                {Array.isArray(research.websiteStack) && research.websiteStack.length > 0 && (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">Their website runs on</div>
                    <div className="stackChips">
                      {research.websiteStack.map((s) => (
                        <span key={s} className="stackChip muted">{s}</span>
                      ))}
                    </div>
                    <p className="fitEvidence">
                      Website tech ≠ engineering stack — the job ads above are the real hiring signal.
                    </p>
                  </div>
                )}

                {Array.isArray(research.openings) && research.openings.length > 0 && (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">
                      Open roles ({research.openings.length})
                      {research.jobBoard?.provider && <> — via {research.jobBoard.provider}</>}
                    </div>
                    <ul className="openingsList">
                      {(showAllOpenings ? research.openings : research.openings.slice(0, 6)).map((o, i) => (
                        <li key={i}>
                          <button
                            type="button"
                            className="openingBtn"
                            onClick={() => applyOpening(o)}
                            disabled={loading}
                            title="Use this job ad as the job description below"
                          >
                            <span className="openingTitle">{o.title}</span>
                            {o.location && <span className="openingLoc">{o.location}</span>}
                            <span className="openingUse">Use this job ↓</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {research.openings.length > 6 && (
                      <button
                        type="button"
                        className="inlineLink"
                        onClick={() => setShowAllOpenings((v) => !v)}
                      >
                        {showAllOpenings ? "Show fewer" : `Show all ${research.openings.length} roles`}
                      </button>
                    )}
                  </div>
                )}

                {/* Cold outreach — a SEPARATE flow from the JD box: tailor
                    CV + cover letter straight from the research (no posted
                    job, no keyword gate), then draft the email to send with
                    the CV attached (email is owner-only; server enforces). */}
                {research.profile && (research.profile.company_name || research.profile.what_they_build) ? (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">Contact the company directly (no job advert needed)</div>
                    <p className="gateNote" style={{ marginBottom: "var(--space-3)" }}>
                      Tailors your CV and cover letter to {research.profile.company_name || "this company"}&apos;s
                      real stack from the research — completely separate from the job-description box below.
                    </p>
                    <div className="gateActions">
                      <Button variant="secondary" onClick={runColdOutreachTailor} disabled={loading || researchLoading}>
                        {loading
                          ? "Tailoring…"
                          : isUnlimited
                            ? "Tailor CV + cover letter + cold email"
                            : "Tailor CV + cover letter for this company"}
                      </Button>
                    </div>

                    {isUnlimited && (
                      <>
                        <div className="outreachInputs">
                          <Input
                            value={recipientName}
                            onChange={(e) => setRecipientName(e.target.value)}
                            placeholder="Recipient's name (optional)"
                            maxLength={80}
                            autoComplete="off"
                          />
                          <Input
                            value={personalNote}
                            onChange={(e) => setPersonalNote(e.target.value)}
                            placeholder="One TRUE line about how you know them (optional)"
                            maxLength={300}
                            autoComplete="off"
                          />
                        </div>
                        <p className="fitEvidence">
                          Left empty, the email skips the personal line — it never invents a connection.
                        </p>
                        <div className="gateActions" style={{ marginTop: "var(--space-3)" }}>
                          <Button
                            variant="secondary"
                            onClick={() => handleExtra("cold_email")}
                            disabled={extrasLoading !== ""}
                          >
                            {extrasLoading === "cold_email" ? "Writing…" : coldEmail ? "Rewrite cold email" : "Cold email draft"}
                          </Button>
                          <span className="fitEvidence">
                            {!result?.analysis
                              ? "No role selected — it pitches speculatively."
                              : companyNamesMatch(realValue(result.analysis.company_name), research.profile?.company_name)
                                ? "References the tailored role."
                                : "The tailored role is for a different company — it pitches speculatively."}
                          </span>
                          {coldEmailError && (
                            <StatusText as="span" role="alert">{coldEmailError}</StatusText>
                          )}
                        </div>
                        {coldEmail && (
                          <div className="extraBlock">
                            <div className="gateLabel">Ready to send — attach your downloaded CV</div>
                            <p className="extraText">{coldEmail}</p>
                            {coldEmailCheck && coldEmailCheck.skillViolations.length + coldEmailCheck.numberViolations.length > 0 && (
                              <p className="fitEvidence" role="status" data-email-claim-check>
                                Claims check:{" "}
                                {[
                                  ...coldEmailCheck.skillViolations.map((s) => `${s.skill} is marked learning`),
                                  ...coldEmailCheck.numberViolations.map((n) =>
                                    n.kind === "absent" ? `${n.figure} isn't on your CV` : `${n.figure} is used in a different context`
                                  ),
                                ].join("; ")}
                                . Rewrite the email or edit before sending.
                              </p>
                            )}
                            <button type="button" className="inlineLink" onClick={copyColdEmail}>
                              {emailCopied ? "Copied ✓" : "Copy email"}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className="atsGroup">
                    <p className="gateNote" style={{ marginBottom: 0 }}>
                      This research came back without company details, so tailoring and outreach are
                      unavailable for it — use &quot;research again&quot; above to refresh.
                    </p>
                  </div>
                )}
              </Card>
            )}
            </ResearchDisclosure>
          </Card>
        )}
      </div>
      {gameRun?.open && (
        <TailorGamePopup
          key={gameRun.id}
          game={gameRun.game}
          startedAt={gameRun.startedAt}
          status={gameRun.status}
          error={gameRun.error}
          onClose={() => closeGame(false)}
          onViewResult={() => closeGame(true)}
        />
      )}
      {confirmDialog}
    </main>
  );
}
