import { advertEmployer } from "@/lib/advertEmployer";
import { firstCv } from "@/lib/firstCv";
import { generatedText, generatedProjects, formatGeneratedDashes } from "@/lib/generatedText";
import { guardFacts, guardRoleStatus } from "@/lib/factGuard";
import { honestyGate, type HonestyDoc } from "@/lib/honestyGate";
import { checkSuggestions } from "@/lib/suggestionCheck";
import { TOP_PROJECT_BULLETS, alignWritten, capPoolBullets, cardsToPoolText, dropToFit, normalizePoolSettings, poolCardLinks, poolDropMessage, poolPinnedOverflowMessage, selectCards, type PoolCard, type PoolSelection, type PoolSettings } from "@/lib/projectPool";
import { finishWording, editWording, findRetired, mergeReports, locateRetired, type RetiredClaim, type RetiredReport, type RetiredLocation } from "@/lib/retiredClaims";
import { projectLabels, withProjectLabels } from "@/lib/projectLabels";
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { callLLM, Provider, ProviderRateLimitError, ProviderCreditError, MODELS } from "@/lib/claude";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { resolveLlmRoute, formatDuration, loadOwnOpenRouterKey } from "@/lib/llmRouting";
import { isAdminEmail } from "@/lib/admin";
import { tailorPostWhenNoAiCredit } from "@/lib/smartMatchFallback";
import { chooseFallback, openRouterLimitMessage, fallbackExhaustedMessage, type FallbackReason } from "@/lib/fallbackRoute";
import { MAX_CV_CHARS, MAX_JD_CHARS, MAX_POOL_CHARS, MAX_CLAIMS_JSON, MAX_ELIGIBILITY_JSON, CV_TOO_LONG, JD_TOO_LONG, POOL_TOO_LONG, CLAUDE_LIFETIME_LIMIT } from "@/lib/limits";
import { buildLetterFromEvidence, letterFrame, roleNames, safeLetterEdit } from "@/lib/letterFromEvidence";
import { finishLetter } from "@/lib/letterReady";
import { finishEvidence } from "@/lib/finishEvidence";
import { rankByDuties } from "@/lib/dutyRank";
import { anchor, recoverLetter, plainLetter, jobTerms, supported, placeSkills, usage } from "@/lib/tailorSupport";
import { normalizeClaims, renderClaimsBlock, checkClaims, isLearningTech, looksLikeRefusal, demoteProjectTools, skillsFromCv, type ClaimsRegistry } from "@/lib/claims";
import { normalizeVariants, renderVariantBlock, productionLeadSkills, type Variant } from "@/lib/variants";
import { normalizePreferences, pageTargetFor, type CvLength } from "@/lib/preferences";
import { isGraduateScheme } from "@/lib/graduateMode";
import {
  stripRightToWorkSentences,
  stripRightToWorkLines,
  stripRightToWorkBullets,
  mentionsRightToWork,
  reconcileRightToWorkSentences,
  reconcileAvailabilitySentences,
  availabilityCvSentence,
  type RightToWorkReport,
} from "@/lib/rightToWorkText";
import {
  summaryPrompt,
  skillsPrompt,
  experiencePrompt,
  projectsPrompt,
  poolProjectsPrompt,
  COMPANY_RESEARCH_PROMPT,
  coverLetterFixPrompt,
  claimsRepairPrompt,
  supportCheckPrompt,
  atsScoringPrompt,
  JD_ANALYZER_PROMPT,
  rejectedBulletsBlock,
} from "@/prompts/steps";
import { placeBullets } from "@/lib/placedBullets";
import { lintBullets, countFlags, trimBoltOn } from "@/lib/quality";
import { fitOnePage, fitTwoPages, fitToRealPages, experienceRefillCandidates, projectRefillCandidates, type PageFitReport, type RefillCandidate } from "@/lib/onePage";
import { buildCvPdfWithPages } from "@/lib/buildCvPdf";
import { buildCoverLetterPdfWithPages } from "@/lib/buildCoverLetterPdf";
import { fitLetterToOnePage, type LetterFitReport } from "@/lib/letterFit";
import { buildHeadline, degreesInProgress, guardTaglineLanguage } from "@/lib/headline";
import { ensureSummary, topLanguages, type EnsureSummaryReport } from "@/lib/summaryFallback";
import { normalizeEligibility, type Eligibility } from "@/lib/knockouts";
import { normalizeProfile } from "@/lib/profile";
import { contactRefusal } from "@/lib/contactRefusal";
import { coreTitle, stripAppliedFor, titleInText, identityTitle, summaryIdentity } from "@/lib/roleTitle";
import { unsupportedProperNouns, sentencesNaming, dropSentences } from "@/lib/properNouns";
import { experienceBudget, onePageExperienceBudget, projectsBudget, normalizeExperienceOutput } from "@/lib/contentBudget";
import { parseMasterExperience, renderIdBlock, reconcileExperience, stripBulletIds, lockRoleHeaders, sortRolesByDate, diffAgainstMaster, diffProjects, type HeaderLock, type ChronologyReport } from "@/lib/bulletIds";
import { normalizeSelectedProjects, projectsFromSelected } from "@/lib/poolProjects";
import { sanitizeCompanyResearch } from "@/lib/companyResearch";
import { projectKey, stripLinkText, type SavedProjectLinks } from "@/lib/projectLinks";
import { toBritish, toBritishDeep, type SpellingChange } from "@/lib/britishSpelling";
import { applyLetterLint, hasHonestGap, tidyFinishedLetter, type LetterLint, type LetterRules, type LetterTidy } from "@/lib/letterLint";
import { matchAtsKeywords, tailoredSectionsText, withoutCompanyOnlyTerms } from "@/lib/atsMatch";
import { matchCoverage } from "@/lib/coverage";
import {
  surgicalUntilStable,
  listRepairs,
  checkSections,
  normalizeRepairEdits,
  applyModelEdits,
  replacementPasses,
  applyToSection,
  repairInvented,
  type RepairSections,
  type LeftOutClaim,
} from "@/lib/claimRepair";
import { buildEvidenceMap, renderEvidenceBlock, graftRules, poolCoverageBlock, projectFacts } from "@/lib/evidenceMap";
import {
  supportSentences,
  normalizeSupportVerdicts,
  decideSupport,
  fixHeldDegrees,
  statesDegreeAsHeld,
  dropRepeatedSentences,
  filterUnverifiedSentences,
  mergedProjects,
  MAX_SUPPORT_SENTENCES_FAST,
  type SupportReport,
  type SupportVerdict,
  type SupportFacts,
} from "@/lib/supportCheck";
import { jdCopyTerms, jdCopyProblems, jdCopyHits } from "@/lib/jdCopyGuard";
import { normalizeLetter, insertBeforeSignoff } from "@/lib/letterFormat";
import { eligiblePointsBlock, checkInterestLine, tidyNumberedPoints, countNumberedPoints, insertIntoClose, protectedLetterLines, cleanLetterBannedWords } from "@/lib/letterStyle";
import { reconcileAtsScore, presentForPrompt, renderBandBlock } from "@/lib/visibilityVerdict";
import { applyFormatRules, formatRulesFor } from "@/lib/formatRules";
import { applyBulletStyle, cappedOpeningVerbs, diversifyProjectOpeningVerbs, type MasterCvNote, type StylePassReport } from "@/lib/stylePass";
import { checkStyle } from "@/lib/styleCheck";
import { FORMAT_STYLES, normalizeFormatStyle, type FormatStyle } from "@/lib/formatStyles/index";

// Minimal shape check for a client-supplied analysis object (from the
// pre-tailoring ATS gate — see runPipeline's precomputedAnalysis param). Not a
// security boundary: the JD itself is already fully user-controlled input, so
// a hand-crafted analysis grants nothing an attacker couldn't already get by
// writing an unusual job description. This only guards against wasting the
// user's own quota on a silently broken run (e.g. a stale/malformed payload).
function looksLikeJdAnalysis(value: unknown): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    Array.isArray((value as Record<string, unknown>).top_15_ats_keywords)
  );
}

// Re-throws ProviderRateLimitError so the route can answer with a specific
// 429; swallows everything else and returns the given empty value. This keeps
// the "one bad step doesn't kill the whole response" behaviour while letting a
// provider quota error surface as itself rather than as a blank section.
function swallowStep<T>(fallback: T) {
  return (err: unknown): T => {
    if (err instanceof ProviderRateLimitError) throw err;
    // An exhausted account is not a flaky step: swallowing it would hand the
    // user a CV with a silently blank section instead of an explanation.
    if (err instanceof ProviderCreditError) throw err;
    return fallback;
  };
}

// The run's time limit (maxDuration below), and the fact check's share of
// it: the call is skipped with reason "time" when less than
// SUPPORT_CHECK_MIN_BUDGET_MS is left, and in fast mode it gets a deadline
// of what is left minus the tail the remaining deterministic passes need.
const RUN_BUDGET_MS = 300_000;
// The real-page-count fit (lib/onePage fitToRealPages): how many bullets may
// go to bring the built PDF inside the target.
const PAGE_LIMIT_MAX_DROPS = 12;
const SUPPORT_CHECK_MIN_BUDGET_MS = 45_000;
const SUPPORT_CHECK_MIN_CALL_MS = 30_000;
const SUPPORT_CHECK_MAX_CALL_MS = 150_000;
const SUPPORT_CHECK_TAIL_MS = 20_000;

// Runs the complete tailoring pipeline — JD analysis, then wave 1 (five calls
// in parallel), then wave 2 (two calls) — for one provider + optional key
// override. Eight model calls, or seven when the pre-check gate's analysis is
// reused. Throws ProviderRateLimitError if any step hits the provider's quota.
async function runPipeline(opts: {
  provider: Provider;
  apiKeyOverride: string | undefined;
  /** When the request began — a fallback run continues the first run's budget. */
  startedAt?: number;
  jd: string;
  cv: string;
  projectNames: string[];
  // The user's document switch (lib/preferences): Right to Work off the CV
  // (the default) also means no visa / sponsorship sentence in the summary,
  // the bullets or the letter — the models write from the master CV text,
  // which states it, so the finished text is filtered deterministically.
  omitRightToWork: boolean;
  // Measured as they print: the links the user saved for each project (lib/projectLinks).
  savedLinks?: SavedProjectLinks;
  // The user's CV-length choice (Preferences.cvLength): one page → the
  // prompts get a one-page budget and lib/onePage trims the finished text to
  // one page; two pages → fitted to two; "auto" → decided below from the
  // stated years and whether the posting is a graduate scheme. Both measure
  // with the document profile below.
  cvLength: CvLength;
  // Wording this user's CV must never carry (lib/retiredClaims).
  retiredClaims: RetiredClaim[];
  // The pool as cards and how many to use (lib/projectPool). With cards the code chooses
  // the projects and the model only writes them; without, the old text pool's path.
  projectCards: PoolCard[];
  poolSettings: PoolSettings;
  profile: unknown;
  // The user's Eligibility answers (lib/knockouts): the stated years for the
  // header line, and the one source of every right-to-work and availability
  // sentence in the letter (lib/rightToWorkText) — never inferred.
  eligibility: Eligibility;
  // Result of the pre-tailoring ATS gate's Step 1 call (/api/analyze with
  // cvText). When present and well-formed, Step 0 below is SKIPPED — this is
  // the whole point of the gate: the user already paid for this exact call
  // when they saw the "X/15 keywords" preview, so it must not run twice.
  precomputedAnalysis?: unknown;
  companyName?: unknown;
  companyFromAddress?: boolean;
  // Sanitized Stage 3 research. When present, the wave-1 synthetic
  // company-research call is SKIPPED (real scraped facts beat a model's
  // guesses, and the research run already paid for itself by saving this
  // call) and the profile rides along in every step's context. ABSOLUTE_RULES
  // still bound what the steps may do with the vocabulary (rule 6).
  companyResearch?: Record<string, unknown> | null;
  // Advanced customization: the user's full project pool (free text). When
  // present, the projects step SELECTS the 2 most relevant pool projects and
  // writes their bullets — replacing the master-CV projects for this run —
  // and the response additionally carries `selectedProjects` metadata.
  projectsPool?: string;
  // The user's claims registry (lib/claims). Rendered into every writing
  // prompt as what each skill may be called; the finished text is checked
  // against it deterministically at the end. Absent = the generic rule.
  claims?: ClaimsRegistry | null;
  // The positioning variant the client picked for this run (lib/variants):
  // headline + lead skills for the summary and skills steps. Null = the
  // CV's own positioning.
  variant?: Variant | null;
  // The format style (lib/formatStyles): UKJI, or CareerSet. Every prompt
  // passage that differs by style, every limit and renderer option the run
  // uses is a field of it — the route never branches on the id.
  style: FormatStyle;
}) {
  const { provider, apiKeyOverride, jd, cv, projectNames, precomputedAnalysis, companyResearch, projectsPool, claims, variant, omitRightToWork, cvLength, retiredClaims, projectCards, poolSettings, profile, eligibility, style } = opts;
  const yearsExperience = eligibility.yearsExperience;
  // Fast mode on OpenRouter: free models take 30–50 s per call, so the four
  // optional polish retries (title, bullet lint, claims rewrite, letter
  // proper-noun rewrite) are skipped — the run stays inside the platform's
  // time limit. Every honesty check still runs: format rules, id
  // reconciliation, claims check (a violation blocks the download instead of
  // being rewritten), proper-noun sentences are dropped instead of rewritten,
  // one-page trim, right-to-work strip, and the sentence-by-sentence fact
  // check of the summary and letter (one call, within the time left — until
  // 30 Sep 2026 it was skipped here, and the Maven letter's invented trading
  // work went out unchecked).
  const fast = provider === "openrouter";
  // A fallback run (the second provider after a credit or rate-limit
  // failure) inherits the request's clock: a fresh one could pass the
  // function's maxDuration with no response and no refund (review, 1 Oct).
  const startedAt = opts.startedAt ?? Date.now();
  const budgetLeft = () => RUN_BUDGET_MS - (Date.now() - startedAt);
  const claimsBlock = renderClaimsBlock(claims);
  // Only production-level registry skills may lead (lib/variants); the
  // skipped ones are reported so the user can fix the variant or the level.
  const leadSkills = variant ? productionLeadSkills(variant.leadSkills, claims) : { kept: [] as string[], dropped: [] };
  const variantBlock = renderVariantBlock(variant ? { ...variant, leadSkills: leadSkills.kept } : null);
  // CareerSet closes the summary on the Eligibility availability sentence
  // (lib/rightToWorkText availabilityCvSentence) — appended in code after the
  // strip below, never written by the model — so the style's FORM line asks
  // for one sentence fewer when one will be appended.
  const evidenceText = [cv, JSON.stringify(profile ?? {})].join("\n");
  const clean = (text: string) => generatedText(text, evidenceText);
  const availabilityLine = style.summary.appendAvailability ? clean(availabilityCvSentence(eligibility) ?? "") || null : null;
  const summaryForm = style.prompts.summaryForm({ availabilityAppended: availabilityLine !== null });

  // Step 0 — JD analysis. Reused from the pre-tailoring gate when available and
  // well-formed; otherwise run fresh (this is also the fallback for a caller
  // that never ran the gate, or a JD edited after the gate ran).
  const reusedAnalysis = looksLikeJdAnalysis(precomputedAnalysis);
  if (process.env.NODE_ENV !== "production") {
    // Decision only, never content — confirms locally whether the gate's
    // Step 1 call is actually being reused, not re-paid-for.
    console.log(reusedAnalysis ? "[tailor] Step 0: reused analysis from pre-check gate" : "[tailor] Step 0: ran JD analyzer fresh");
  }
  const rawAnalysis = reusedAnalysis
    ? precomputedAnalysis
    : await callLLM({
        provider,
        apiKeyOverride,
        system: JD_ANALYZER_PROMPT,
        userInput: jd,
        expectJson: true,
      });
  const analysis = withoutCompanyOnlyTerms(rawAnalysis, jd);
  const fields = analysis as Record<string, unknown> | null;
  const company = advertEmployer(opts.companyName, fields?.company_name, jd, fields?.role_title, opts.companyFromAddress);
  if (fields && typeof fields === "object") fields.company_name = company;
  // The tailoring steps read the analysis JSON; when real research exists it
  // rides along inside it, grounding emphasis choices in the company's actual
  // stack and product rather than JD inference alone.
  const analysisStr = JSON.stringify(
    companyResearch && analysis && typeof analysis === "object"
      ? { ...(analysis as Record<string, unknown>), company_research: companyResearch }
      : analysis
  );

  // Keep the advertised grade for the letter, without team, place or reference.
  const rawTitle = analysis && typeof analysis === "object" ? (analysis as Record<string, unknown>).role_title : "";
  const advertTitle = coreTitle(rawTitle);
  // The CV's length (lib/preferences pageTargetFor): the user's choice, else
  // one page early in a career — the stated years, or a graduate scheme.
  const onePage = pageTargetFor({ cvLength }, { yearsExperience, graduate: isGraduateScheme((analysis as Record<string, unknown> | null)?.role_title, jd) }) === 1;

  // Requirement → evidence (lib/evidenceMap): for every requirement the
  // posting names, where the master CV shows it — paid work, a personal
  // project only, a list only, or nowhere. Every writing prompt receives it;
  // the claims check holds the CV to it (a technology the master CV never
  // shows is an invention wherever it appears).
  const evidence = buildEvidenceMap(analysis, cv, projectsPool, claims);
  const supportedTerms = supported(cv, claims ?? null, jobTerms(analysis)).filter(t => !findRetired(t, retiredClaims).length);
  for (const i of evidence.items) {
    if (i.status === "gap" && supportedTerms.includes(i.term)) i.status = "listed";
  }
  const evidenceBlock = renderEvidenceBlock(evidence) + "\nUse these supported terms verbatim in skills, strongest evidence first: " + JSON.stringify(supportedTerms) +
    ". Also use them in the summary and matching bullet only where that exact job or project shows use. Never transfer evidence.";
  const grafts = graftRules(evidence);
  const coverageBlock = projectsPool ? poolCoverageBlock(projectsPool, evidence) : "";
  // The posting's requirements the CV never shows (lib/jdCopyGuard): a
  // summary or letter sentence that claims one as the candidate's own work
  // is a must-go problem for the fact check, whatever the provider.
  const copyTerms = jdCopyTerms(analysis, evidence, [cv, projectsPool]);

  // Adaptive content budget: only ask the model to trim what two pages truly
  // can't hold (lib/contentBudget.ts). When the CV can't be parsed, the
  // prompts fall back to their fixed defaults — behaviour as before.
  // The style's bullet limits (lib/formatStyles): CareerSet's total across
  // experience and projects, its word caps; UKJI's are null and the budget
  // text is exactly as before. The pool prompt picks two projects.
  const bulletBudget = { maxWords: style.limits.bullets.maxWords, total: style.limits.bullets.total, perProject: style.limits.bullets.perProject, cvMaxWords: style.limits.cv.maxWords };
  // The projects, chosen here when the pool is cards: pins, then the user's order.
  const masterRolesForPool = parseMasterExperience(cv);
  const poolSelection: PoolSelection | null =
    projectsPool && projectCards.length > 0
      ? selectCards(projectCards, poolSettings, {
          keywords: (analysis as Record<string, unknown> | null)?.top_15_ats_keywords,
          required: (analysis as Record<string, unknown> | null)?.required_skills,
          pageTarget: onePage ? 1 : 2,
          roles: masterRolesForPool.length,
          today: new Date(),
        })
      : null;
  const chosenPoolText = poolSelection ? cardsToPoolText(poolSelection.chosen.map((c) => c.card)) : projectsPool;
  const chosenCount = poolSelection ? poolSelection.chosen.length : undefined;
  const chosenCoverage = poolSelection ? "" : coverageBlock;
  const writtenProjects = (raw: unknown) =>
    poolSelection ? alignWritten(poolSelection.chosen, normalizeSelectedProjects(raw, chosenPoolText, poolSelection.chosen.length), (item) => !isLearningTech(item, claims)) : normalizeSelectedProjects(raw, projectsPool);
  const projectCount = poolSelection ? poolSelection.chosen.length : projectsPool ? 2 : projectNames.length;
  const expBudget = onePage ? onePageExperienceBudget(cv) : experienceBudget(cv, bulletBudget, projectCount) ?? undefined;
  const projBudget = projectsBudget(projectNames.length, onePage, bulletBudget);
  // The style pass (lib/stylePass): bold, highlight lines, trailing full
  // stops and banned words as the style wants them, inside the id protocol's
  // two-word budget — right after reconcile, and again after the page fit
  // (whose refill puts master bullets back verbatim). The lint reads the
  // style's word cap, banned words and opening-verb cap.
  const bulletStyle = { render: style.render, lint: style.lint, limits: style.limits };
  const lintStyle = { maxWords: style.limits.bullets.maxWords, bannedWords: style.lint.bannedWords, verbCap: style.lint.verbCap };
  const styleExperience = (text: string) => applyBulletStyle({ experience: text, projects: {} }, bulletStyle, masterRoles).experience;
  // Bullets by id (lib/bulletIds): the experience step selects and reorders
  // the master CV's numbered bullets; the output is reconciled against them.
  const masterRoles = parseMasterExperience(cv);
  const idBlock = renderIdBlock(masterRoles);
  // "Software Developer with two years' production experience…" when the
  // title plainly describes the candidate's paid work; otherwise the title
  // is named as the job applied for (lib/roleTitle).
  // The summary's title sentence is protected only where the title is who they are: the
  // "applying for the … role" form is stripped at the end (lib/roleTitle stripAppliedFor), so
  // a sentence the fact check finds unsupported goes like any other (5 Nov).
  const heldTitles = masterRoles.map(r => roleNames(r.header).title);
  const identity = identityTitle(advertTitle, heldTitles);
  const roleTitle = identity ?? advertTitle;
  const asIdentity = identity !== null;
  const protectTitle = asIdentity;

  // Wave 1 — parallel; individual step failures produce empty values,
  // but ProviderRateLimitError propagates.
  const [research, summaryRaw, skillsRaw, experienceRaw, projects] = await Promise.all([
    companyResearch
      ? Promise.resolve<unknown>(companyResearch) // real scraped research — skip the synthetic call
      : callLLM({ provider, apiKeyOverride, system: COMPANY_RESEARCH_PROMPT, userInput: analysisStr, expectJson: true })
          .catch(swallowStep({})),
    callLLM({ provider, apiKeyOverride, system: summaryPrompt(cv, claimsBlock, variantBlock, roleTitle, "", evidenceBlock, asIdentity, summaryForm), userInput: analysisStr })
      .catch(swallowStep("")),
    callLLM({ provider, apiKeyOverride, system: skillsPrompt(cv, claimsBlock, variantBlock, evidenceBlock, style.prompts.skillsShape), userInput: analysisStr })
      .catch(swallowStep("")),
    callLLM({ provider, apiKeyOverride, system: experiencePrompt(cv, expBudget, claimsBlock, "", idBlock, evidenceBlock, style.prompts.verbRule, style.prompts.experienceFormat), userInput: analysisStr })
      .catch(swallowStep("")),
    projectsPool
      // Pool mode: select + tailor from the pasted pool. Runs even when the
      // extracted profile has no projects (projectNames empty) — the pool is
      // the source, not the profile.
      ? callLLM({ provider, apiKeyOverride, system: poolProjectsPrompt(cv, chosenPoolText ?? "", claimsBlock, "", evidenceBlock, chosenCoverage, style.prompts.poolBullets, chosenCount), userInput: analysisStr, expectJson: true })
          .catch(swallowStep({}))
      : projectNames.length > 0
        ? callLLM({ provider, apiKeyOverride, system: projectsPrompt(cv, projectNames, projBudget, claimsBlock, "", evidenceBlock, style.prompts.projectsBullets), userInput: analysisStr, expectJson: true })
            .catch(swallowStep({}))
        : Promise.resolve({}),
  ]);

  // A step that refused ("I cannot produce a tailored CV for this role")
  // instead of writing the section is a failed step: empty, so the client's
  // partial-failure notice names it rather than rendering the refusal.
  const dropRefusal = (v: unknown) => (looksLikeRefusal(v) ? "" : v);
  // The exact role title must be in the summary (lib/roleTitle). One retry
  // with the rejection spelled out; the draft is kept if the retry fails too.
  const summaryDraft = dropRefusal(summaryRaw);
  const titleCheck = { title: roleTitle, present: !roleTitle || titleInText(summaryDraft, roleTitle), retried: false, asIdentity };
  let summary: unknown = summaryDraft;
  // Only a title the summary opens with as the candidate's identity is worth a
  // retry: the "applying for the … role" form is stripped below (5 Nov).
  if (!fast && asIdentity && roleTitle && typeof summaryDraft === "string" && summaryDraft.trim() && !titleCheck.present) {
    const retryBlock = `\nREJECTED IN YOUR PREVIOUS DRAFT: the summary did not contain the exact role title "${roleTitle}". Rewrite it so that title appears verbatim once, ${asIdentity ? "opening the summary as the candidate's professional identity" : "as the job being applied for"}. Keep every fact and figure as it was.\n`;
    const retry = dropRefusal(
      await callLLM({ provider, apiKeyOverride, system: summaryPrompt(cv, claimsBlock, variantBlock, roleTitle, retryBlock, evidenceBlock, asIdentity, summaryForm), userInput: analysisStr }).catch(swallowStep(""))
    );
    if (typeof retry === "string" && retry.trim() && titleInText(retry, roleTitle)) {
      summary = retry;
      titleCheck.present = true;
      titleCheck.retried = true;
    }
  }
  // Hard formatting rules (lib/formatRules): the Technical Tools line is cut
  // to the 15 most JD-relevant terms and the summary to three sentences.
  // Applied BEFORE the score and the claim check, so both read exactly the
  // text the user gets; the response says what was dropped.
  const formatted = applyFormatRules({ summary, skills: dropRefusal(skillsRaw) }, analysis, [cv, projectsPool], roleTitle, claims ?? null, formatRulesFor(style));
  summary = formatted.summary;
  const skills = formatted.skills;
  const formatFixes = formatted.fixes;
  const experience = dropRefusal(experienceRaw);

  // Pool mode: coerce the selection JSON at the boundary and re-key bullets by
  // index so every downstream consumer (ATS scoring, renderers, downloads) sees
  // the exact same shape as the normal path. A failed/empty selection degrades
  // to {} — the client then falls back to the master-CV projects.
  const selectedProjects = projectsPool ? writtenProjects(projects) : [];
  const projectsOut = projectsPool ? projectsFromSelected(selectedProjects) : projects;

  // The model mirrors a bullet-less master CV with plain achievement lines —
  // repair the markers deterministically so every renderer draws real
  // bullets. Done BEFORE ATS scoring, so the score sees exactly the text the
  // user gets.
  // Id protocol first: every bullet must resolve to a master bullet, with at
  // most MAX_SUBSTITUTIONS changed words, or it is reverted / dropped. Then
  // every role header is restored to the master's own (rule 8 in code —
  // lib/bulletIds lockRoleHeaders); the lint retry below goes through the
  // same two steps.
  // Then the roles are put in reverse-chronological order (a current role
  // first): the model orders them as it likes, and the page-fit code reads
  // text order as recency.
  const reconcileAndLock = (text: string) => {
    const r = reconcileExperience(text, masterRoles);
    const l = lockRoleHeaders(r.experience, masterRoles);
    const c = sortRolesByDate(l.experience);
    return { experience: c.experience, changes: r.changes, headers: l.report, chronology: c.report };
  };
  const reconciled = typeof experience === "string" ? reconcileAndLock(experience) : { experience, changes: null, headers: null, chronology: null };
  const idProtocol = reconciled.changes !== null;
  let headerLock: HeaderLock | null = reconciled.headers;
  let chronology: ChronologyReport | null = reconciled.chronology;
  const experienceOut = typeof reconciled.experience === "string" ? styleExperience(normalizeExperienceOutput(reconciled.experience)) : reconciled.experience;

  // Bullet lint, then ONE retry per flagged section. The same deterministic
  // checks the UI shows (lib/quality: relevance bolt-ons, filler) run on the
  // draft; a flagged section is regenerated once with its rejected bullets
  // passed back as constraints, and the retry is kept only when it is
  // non-empty and carries fewer flags than the draft. Capped at one retry.
  let experienceFinal = experienceOut;
  let projectsFinal: unknown = projectsOut;
  let selectedFinal = selectedProjects;
  const draftLint = lintBullets({ experience: experienceOut, projects: projectsOut }, company, lintStyle);
  const retried = { experience: false, projects: false };
  if (!fast && countFlags(draftLint) > 0) {
    const expCappedVerbs = typeof experienceOut === "string" ? cappedOpeningVerbs(experienceOut, style.lint.verbCap) : [];
    const projectRetryNote =
      rejectedBulletsBlock(draftLint.projects) +
      (expCappedVerbs.length > 0 && style.lint.verbCap !== null
        ? `\nOPENING VERBS ALREADY AT THE CAP (${style.lint.verbCap}) IN WORK EXPERIENCE — DO NOT OPEN ANY PROJECT BULLET WITH THESE: ${expCappedVerbs.join(", ")}.\n`
        : "");
    const [experienceRetry, projectsRetry] = await Promise.all([
      draftLint.experience.length > 0
        ? callLLM({ provider, apiKeyOverride, system: experiencePrompt(cv, expBudget, claimsBlock, rejectedBulletsBlock(draftLint.experience), idBlock, evidenceBlock, style.prompts.verbRule, style.prompts.experienceFormat), userInput: analysisStr })
            .catch(swallowStep(""))
        : Promise.resolve<unknown>(""),
      draftLint.projects.length > 0
        ? projectsPool
          ? callLLM({ provider, apiKeyOverride, system: poolProjectsPrompt(cv, chosenPoolText ?? "", claimsBlock, projectRetryNote, evidenceBlock, chosenCoverage, style.prompts.poolBullets, chosenCount), userInput: analysisStr, expectJson: true })
              .catch(swallowStep({}))
          : callLLM({ provider, apiKeyOverride, system: projectsPrompt(cv, projectNames, projBudget, claimsBlock, projectRetryNote, evidenceBlock, style.prompts.projectsBullets), userInput: analysisStr, expectJson: true })
              .catch(swallowStep({}))
        : Promise.resolve<unknown>({}),
    ]);
    if (draftLint.experience.length > 0) {
      const candidate = dropRefusal(experienceRetry);
      const candidateLock = typeof candidate === "string" && candidate.trim() ? reconcileAndLock(candidate) : null;
      const candidateOut = candidateLock ? styleExperience(normalizeExperienceOutput(candidateLock.experience)) : "";
      if (candidateOut && lintBullets({ experience: candidateOut }, company, lintStyle).experience.length < draftLint.experience.length) {
        experienceFinal = candidateOut;
        headerLock = candidateLock?.headers ?? headerLock;
        chronology = candidateLock?.chronology ?? chronology;
        retried.experience = true;
      }
    }
    if (draftLint.projects.length > 0) {
      const candidateSelected = projectsPool ? writtenProjects(projectsRetry) : [];
      const candidateProjects: unknown = projectsPool ? projectsFromSelected(candidateSelected) : projectsRetry;
      const nonEmpty = !!candidateProjects && typeof candidateProjects === "object" && Object.keys(candidateProjects as object).length > 0;
      if (nonEmpty && lintBullets({ experience: experienceFinal, projects: candidateProjects }, company, lintStyle).projects.length < draftLint.projects.length) {
        projectsFinal = candidateProjects;
        selectedFinal = candidateSelected;
        retried.projects = true;
      }
    }
  }
  // A generated project bullet that still ends in a bolt-on loses the
  // trailing clause (the master-selected experience bullets are left as the
  // candidate wrote them).
  if (projectsFinal && typeof projectsFinal === "object") {
    const trimmedProjects: Record<string, string[]> = {};
    for (const [k, list] of Object.entries(projectsFinal as Record<string, unknown>)) {
      trimmedProjects[k] = Array.isArray(list)
        ? list
            .map((b) => (typeof b === "string" ? trimBoltOn(b, company) ?? b : b))
            .filter((b): b is string => typeof b === "string")
            // A bullet that is only a link ("Live: … | GitHub: …") is drawn as the project's links line, once.
            .map((b) => stripLinkText(b))
            .map((b) => formatGeneratedDashes(b))
            .filter(Boolean)
        : [];
    }
    // The style pass on the generated project bullets (no master budget),
    // then diversify any generated project bullet still over the cross-section verb cap.
    const styledProjects = applyBulletStyle({ experience: "", projects: trimmedProjects }, bulletStyle, [], projectsPool ? selectedFinal.map((s) => s.name) : projectNames).projects;
    const diversified = diversifyProjectOpeningVerbs(typeof experienceFinal === "string" ? experienceFinal : "", styledProjects, style.lint.verbCap).projects;
    projectsFinal = diversified;
    if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({ ...p, bullets: diversified[String(i)] ?? p.bullets }));
  }
  const bulletLint = { retried, remaining: lintBullets({ experience: experienceFinal, projects: projectsFinal }, company, lintStyle) };

  // Search-visibility score — deterministic, BEFORE wave 2: the band is
  // arithmetic on lib/atsMatch over the same text assembly the tracker scores
  // on Applied, and the scoring call below receives it as settled. The model
  // annotates the lists and proposes edits inside the band; it never picks
  // the verdict (lib/visibilityVerdict).
  // Claims levels enforced on the generated text per section (lib/claims),
  // BEFORE the score so it reads the final text. The registry is the
  // candidate's statement; a master-CV bullet that carries a project-level
  // skill under a paid role is the overclaim it corrects. The evidence map
  // adds the posting's own terms: a technology the master CV never shows is
  // an invention anywhere in the CV. Lead Technical Tools are demoted, exact
  // trims come next, then ONE model call rewrites the sentences a trim cannot
  // fix (each rewrite checked on its own); anything that survives blocks the
  // download with the sentence and the rule named, and "Fix it" can finish it.
  let skillsFinal: unknown = skills;
  const claimFix = { toolsDemoted: [] as string[], trimmed: [] as string[], rewritten: [] as string[], remaining: 0 };
  {
    const registry = claims ?? null;
    const sources = [cv, projectsPool];
    const projectSkillNames = (claims?.skills ?? []).filter((s) => s.level === "project").map((s) => s.name);
    if (projectSkillNames.length > 0) {
      const demoted = demoteProjectTools(skillsFinal, projectSkillNames, style.skills);
      skillsFinal = demoted.skills;
      claimFix.toolsDemoted = demoted.demoted;
    }
    const asSections = (): RepairSections => ({
      summary: typeof summary === "string" ? summary : "",
      skills: typeof skillsFinal === "string" ? skillsFinal : "",
      experience: typeof experienceFinal === "string" ? experienceFinal : "",
      projects: projectsFinal && typeof projectsFinal === "object" ? (projectsFinal as Record<string, string[]>) : {},
      coverLetter: "",
    });
    const write = (s: RepairSections) => {
      if (typeof summary === "string") summary = s.summary;
      if (typeof skillsFinal === "string") skillsFinal = s.skills;
      if (typeof experienceFinal === "string") experienceFinal = s.experience;
      if (projectsFinal && typeof projectsFinal === "object") {
        projectsFinal = s.projects;
        // Pool mode keeps each selected project's bullets beside its name.
        if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({ ...p, bullets: s.projects[String(i)] ?? p.bullets }));
      }
    };
    // Best effort: the final check below still runs and reports whatever is
    // left, so a bug here can never fail a paid run.
    try {
      // Exact trims (lib/claimRepair): only the flagged words go — "LLM/RAG"
      // → "LLM", a list item — so every other word, figure and outcome
      // stays. A fast (OpenRouter) run gets these too.
      const t = surgicalUntilStable(asSections(), registry, sources, jd, grafts, style.skills, "invented");
      if (t.changes.length > 0) {
        write(t.sections);
        claimFix.trimmed = t.changes.map((c) => c.after);
      }
      // One rewrite call for what a trim cannot fix, each sentence accepted
      // only when it passes the check on its own and keeps the role title.
      const items = listRepairs(asSections(), checkSections(asSections(), registry, sources, jd, grafts, style.skills), registry, style.skills, "invented");
      if (!fast && items.length > 0) {
        const a = (analysis && typeof analysis === "object" ? analysis : {}) as Record<string, unknown>;
        const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 30) : []);
        const raw = await callLLM({
          provider,
          apiKeyOverride,
          system: claimsRepairPrompt(cv, claimsBlock, { title: roleTitle, keywords: list(a.top_15_ats_keywords), required: list(a.required_skills) }),
          userInput: JSON.stringify({ items: items.slice(0, 20).map(({ id, section, sentence, problems }) => ({ id, section, sentence, problems })) }),
          expectJson: true,
          maxTokens: 3000,
        }).catch(swallowStep(null));
        const applied = applyModelEdits(asSections(), items, normalizeRepairEdits(raw, items), (it, rep) =>
          replacementPasses(rep, it.section, registry, sources, jd, grafts, style.skills) &&
          (it.section !== "summary" || !protectTitle || !titleInText(it.sentence, roleTitle) || titleInText(rep, roleTitle))
        );
        if (applied.changes.length > 0) {
          write(applied.sections);
          claimFix.rewritten = applied.changes.map((c) => c.section);
        }
      }
      claimFix.remaining = listRepairs(asSections(), checkSections(asSections(), registry, sources, jd, grafts, style.skills), registry, style.skills, "invented").length;
    } catch (e) {
      console.error("Claims repair pass failed:", e instanceof Error ? e.message : String(e));
    }
  }

  // Right to Work off the document (lib/rightToWorkText): any sentence or
  // bullet that states the visa / sponsorship position is removed from the
  // finished CV text before it is scored, and reported as rtwStripped. The
  // summary never states it, nor a start date, whatever the switch: the
  // Right to Work section (when on the document) and the letter's close
  // carry the Eligibility statement instead — the model's wording and the
  // master CV's free text are never the source.
  const rtwStripped = { cv: [] as string[], letter: [] as string[] };
  const rightToWork: RightToWorkReport = { statement: null, inserted: false, availability: { replaced: [], removed: [] }, asked: [], appended: null };
  if (typeof summary === "string") {
    const r = stripRightToWorkSentences(clean(summary));
    rtwStripped.cv.push(...r.removed);
    const a = reconcileAvailabilitySentences(r.text, { ...eligibility, availability: { status: "unknown", from: null }, canWorkFullTime: "unknown" });
    summary = a.text;
    rightToWork.availability.removed.push(...a.removed);
  }
  // The style's closing availability sentence (CareerSet), from Eligibility
  // alone, once every model-written one has gone; the fact check skips it as
  // furniture and the page fit protects it.
  if (availabilityLine && typeof summary === "string" && summary.trim()) {
    summary = `${summary.replace(/\s+$/, "")}\n${availabilityLine}`;
    rightToWork.appended = availabilityLine;
  }
  if (omitRightToWork) {
    if (typeof skillsFinal === "string") {
      const r = stripRightToWorkLines(skillsFinal);
      skillsFinal = r.text;
      rtwStripped.cv.push(...r.removed);
    }
    if (typeof experienceFinal === "string") {
      const r = stripRightToWorkLines(experienceFinal);
      experienceFinal = r.text;
      rtwStripped.cv.push(...r.removed);
    }
    const p = stripRightToWorkBullets(projectsFinal);
    projectsFinal = p.projects;
    rtwStripped.cv.push(...p.removed);
    if (projectsPool) selectedFinal = selectedFinal.map((s, i) => ({ ...s, bullets: (p.projects as Record<string, string[]>)[String(i)] ?? s.bullets }));
  }

  // Page fit (lib/onePage), before the score so the score reads the text the
  // user will send. Two pages (the default): trimmed by relevance if it runs
  // past two; otherwise the master CV's own left-out bullets are restored,
  // most relevant first, while it still fits — each one cleared by the
  // claims registry in its section and by the Right-to-Work switch, so a
  // restored bullet can never bring back what the passes above removed.
  // One page (the user's opt-in): trimmed by relevance to one page.
  // The header line under the name (lib/headline): built BEFORE the page fit
  // so a style that measures the real page count with it (CareerSet, whose
  // header and printed addresses can wrap) counts the run's own header.
  const headlineTerms = (analysis && typeof analysis === "object" ? analysis : {}) as Record<string, unknown>;
  const masterTagline = typeof (profile as { tagline?: unknown } | null)?.tagline === "string" ? (profile as { tagline: string }).tagline : null;
  const cvTopLanguages = topLanguages(cv);
  const builtHeadline = buildHeadline(
    {
      claims,
      requiredSkills: headlineTerms.required_skills,
      keywords: headlineTerms.top_15_ats_keywords,
      yearsExperience,
      // The posting's core title only when it plainly describes the candidate
      // (the same test the summary uses); else their own role, below.
      identityTitle: identity,
      positioning: variant?.headline ?? null,
      savedTagline: masterTagline,
      heldTitles,
      // CareerSet: the stack's first technology is one of the master CV's top three languages.
      leadLanguages: style.headline.languageCheck ? cvTopLanguages : undefined,
    },
    style.render
  );
  // CareerSet: the header's first technology must be one of the master CV's
  // top three languages, else the header is the master tagline (lib/headline
  // guardTaglineLanguage) — reported as `taglineFallback`.
  const taglineGuard = style.headline.languageCheck
    ? guardTaglineLanguage(builtHeadline, cvTopLanguages, masterTagline)
    : { headline: builtHeadline.headline, replaced: null };
  // The user's list holds on the header line too (lib/retiredClaims). Its report is kept
  // (JH-4): a "Java (Headline)" removal used to be made but never shown.
  const headlineRetired = editWording("Headline", taglineGuard.headline, retiredClaims);
  const headline = headlineRetired.text;
  let pageFitReport: PageFitReport | null = null;
  let poolFitMessage: string | null = null;
  // The built PDF's page count after the fit, for the style's format check.
  let realPages: number | null = null;
  {
    const t = (analysis && typeof analysis === "object" ? analysis : {}) as Record<string, unknown>;
    const fitTerms = { keywords: t.top_15_ats_keywords, required: t.required_skills };
    const current = { summary, skills: skillsFinal, experience: experienceFinal, projects: projectsFinal };
    // The style's caps on the document (lib/onePage FitOptions): CareerSet's
    // 20 bullets, 900 words and two per project, the availability sentence
    // protected, the printed contact row counted; UKJI's are the page's own.
    const fitOpts = {
      maxBullets: style.limits.bullets.total?.max ?? null,
      maxWords: style.limits.cv.maxWords,
      projectMin: style.limits.bullets.perProject.min,
      protect: availabilityLine ? [availabilityLine] : [],
      render: style.render,
      skills: style.skills,
      ...(poolSelection ? { topProjectBullets: TOP_PROJECT_BULLETS } : {}),
    };
    // The project titles and tech lines the client renders, and the built PDF's page count.
    const target: 1 | 2 = onePage ? 1 : 2;
    const ownLinks = (name: string) => (profile as { projects?: { name?: string; links?: { label?: string; url?: string; text?: string }[] }[] } | null)?.projects?.find((p) => projectKey(p.name ?? "") === projectKey(name))?.links;
    const metasOf = (selected: typeof selectedFinal) => selected.map((s) => {
      const card = poolSelection?.chosen.find((c) => c.card.id === s.cardId)?.card;
      return {
        name: s.date?.trim() ? `${s.name} | ${s.date}` : s.name,
        tech: s.tech,
        // A card's links print on the file, so they count on the page.
        links: card ? poolCardLinks(card, projectCards, ownLinks(card.name), opts.savedLinks, [cv, projectsPool], selected.map((x) => x.name)) : [],
        ...(poolSelection ? { labelFixed: true } : {}),
      };
    });
    // On a card run, the projects on the page are the chosen cards, not the master CV's.
    const fitProfileOf = (selected: typeof selectedFinal) => (poolSelection && profile && typeof profile === "object" ? { ...(profile as Record<string, unknown>), projects: metasOf(selected) } : profile ?? null) as Parameters<typeof fitOnePage>[1];
    let metas: unknown[] = projectsPool ? metasOf(selectedFinal) : ((profile as { projects?: unknown[] } | null)?.projects ?? []);
    const countPages = (s: { summary?: unknown; skills?: unknown; experience?: unknown; projects?: unknown }, metasNow: unknown[] = metas) =>
      buildCvPdfWithPages({
        summary: typeof s.summary === "string" ? s.summary : "",
        skills: typeof s.skills === "string" ? s.skills : "",
        experience: typeof s.experience === "string" ? s.experience : "",
        projects: (s.projects ?? {}) as Record<string, string[]>,
        // Measured as it will print, each project's own label included (lib/projectLabels).
        projectsMeta: withProjectLabels(metasNow as { name?: unknown; labelFixed?: unknown }[], projectLabels(cv, projectsPool)),
        // CareerSet measures with the run's own headline and its printed addresses; UKJI as before.
        profile: style.render.measureRunHeader && profile && typeof profile === "object" ? { ...(profile as Record<string, unknown>), tagline: headline } : profile,
        targetPages: target,
        formatStyle: style.id,
      }).pages;
    const isPoolPinned = (p: { cardId?: string }) => !!poolSelection?.chosen.some((c) => c.card.pinned && c.card.id === p.cardId);
    // A tight page reduces bullets before any project goes (lib/projectPool): the top project
    // three, the others two. If the page still runs over with experience at its own budget,
    // a project goes, not more of the experience, and the page says so.
    if (onePage && poolSelection) {
      selectedFinal = capPoolBullets(selectedFinal);
      current.projects = projectsFromSelected(selectedFinal);
      if (selectedFinal.length > 1) {
        try {
          const fit = dropToFit(
            selectedFinal,
            (kept) => countPages(fitOnePage({ ...current, projects: projectsFromSelected(kept) }, fitProfileOf(kept), fitTerms, { ...fitOpts, budgetOnly: true }).sections, metasOf(kept)) <= 1,
            isPoolPinned
          );
          if (fit.dropped.length > 0) {
            selectedFinal = fit.projects;
            current.projects = projectsFromSelected(fit.projects);
            metas = metasOf(fit.projects);
            poolFitMessage = fit.message;
          }
        } catch (e) {
          // The PDF build is a measurement, never a reason to fail the run.
          console.error("Pool page count failed:", e instanceof Error ? e.message : String(e));
        }
      }
    }
    let fitted: ReturnType<typeof fitOnePage>;
    if (onePage) {
      fitted = fitOnePage(current, fitProfileOf(selectedFinal), fitTerms, fitOpts);
    } else {
      const allowed = (c: RefillCandidate) => {
        if (omitRightToWork && mentionsRightToWork(c.text)) return false;
        const check = checkClaims(
          [{ where: "cv", text: c.text, ...(c.where === "experience" ? { experience: c.text } : {}) }],
          claims,
          [cv, projectsPool]
        );
        return check.skillViolations.length === 0 && !check.numberViolations.some((n) => n.kind === "absent");
      };
      const metas = (profile as { projects?: { name?: string; originalBullets?: string[] }[] } | null)?.projects;
      const candidates = [
        ...experienceRefillCandidates(experienceFinal, masterRoles),
        // Pool mode renders the selected pool projects, not the profile's.
        ...(projectsPool ? [] : projectRefillCandidates(projectsFinal, metas)),
      ].filter(allowed);
      fitted = fitTwoPages(current, fitProfileOf(selectedFinal), fitTerms, candidates, fitOpts);
    }
    summary = fitted.sections.summary;
    skillsFinal = fitted.sections.skills;
    experienceFinal = fitted.sections.experience as typeof experienceFinal;
    projectsFinal = fitted.sections.projects;
    if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({ ...p, bullets: (projectsFinal as Record<string, string[]>)[String(i)] ?? p.bullets }));
    pageFitReport = fitted.report;

    // Then the REAL page count (lib/buildCvPdf, the download's own layout;
    // the estimate above is line arithmetic and a two-page CV came out as
    // three with two lines on the third, 30 Sep): while the built PDF runs
    // past the target, the least relevant bullet goes and it is rebuilt, at
    // most PAGE_LIMIT_MAX_DROPS times. A saved section order is not known here,
    // and moves no lines.
    try {
      const real = fitToRealPages({ summary, skills: skillsFinal, experience: experienceFinal, projects: projectsFinal }, fitProfileOf(selectedFinal), fitTerms, target, countPages, PAGE_LIMIT_MAX_DROPS, fitOpts.projectMin);
      realPages = real.report.pagesAfter;
      if (real.report.dropped.length > 0 || !real.report.fits) {
        summary = real.sections.summary;
        skillsFinal = real.sections.skills;
        experienceFinal = real.sections.experience as typeof experienceFinal;
        projectsFinal = real.sections.projects;
        if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({ ...p, bullets: ((projectsFinal as Record<string, string[]>)[String(i)] ?? p.bullets) }));
        formatFixes.pageOverflow = real.report;
      }
      // Still over one page after every cut: the last unpinned project goes, and the page
      // says so. It is never dropped silently. When only pins are left, the user decides.
      if (poolSelection && onePage && realPages !== null && realPages > 1 && selectedFinal.length > 1) {
        const fit = dropToFit(
          selectedFinal,
          (kept) => countPages({ summary, skills: skillsFinal, experience: experienceFinal, projects: projectsFromSelected(kept) }, metasOf(kept)) <= 1,
          isPoolPinned
        );
        if (fit.dropped.length > 0) {
          selectedFinal = fit.projects;
          projectsFinal = projectsFromSelected(fit.projects);
          metas = metasOf(fit.projects);
          poolFitMessage = poolDropMessage(poolSelection.chosen.length, fit.projects.length);
          realPages = countPages({ summary, skills: skillsFinal, experience: experienceFinal, projects: projectsFinal });
        }
        if (realPages > 1 && !poolFitMessage && selectedFinal.length > 1 && selectedFinal.every(isPoolPinned)) {
          poolFitMessage = poolPinnedOverflowMessage(selectedFinal.length);
        }
      }
    } catch (e) {
      // The PDF build is a measurement, never a reason to fail the run.
      console.error("Real page count failed:", e instanceof Error ? e.message : String(e));
    }
  }
  // The style pass once more (lib/stylePass): the refill above restores
  // master bullets verbatim — bold, full stops, highlight prefixes and all —
  // and this final run also writes the notes only the master CV can answer.
  let masterCvNotes: MasterCvNote[] = [];
  let stylePass: StylePassReport | null = null;
  if (typeof experienceFinal === "string" && projectsFinal && typeof projectsFinal === "object") {
    const final = applyBulletStyle(
      { experience: experienceFinal, projects: projectsFinal as Record<string, string[]> },
      bulletStyle,
      masterRoles,
      projectsPool ? selectedFinal.map((s) => s.name) : projectNames
    );
    experienceFinal = final.experience;
    projectsFinal = final.projects;
    if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({ ...p, bullets: final.projects[String(i)] ?? p.bullets }));
    masterCvNotes = final.report.notes;
    stylePass = final.report;
  }
  if (stylePass && stylePass.debolded + stylePass.highlightsStripped + stylePass.fullStopsStripped + stylePass.swapped.length > 0) {
    formatFixes.style = { debolded: stylePass.debolded, highlightsStripped: stylePass.highlightsStripped, fullStopsStripped: stylePass.fullStopsStripped, swapped: stylePass.swapped };
  }

  // stripBulletIds: a leaked "R1.1" never reaches the CV, even when the
  // id protocol failed and the text skipped reconciliation (29 Oct).
  // guardFacts (lib/factGuard): a degree label the master never uses goes
  // back to the master's own, an over-claimed tool the master never names
  // leaves the skills, and summary phrases lifted from the JD are reported.
  // The user's own skills list decides "OpenAI API" (the registry's names —
  // learning skills excluded — or the CV's skills section when the registry
  // is empty), and "GitHub Actions" never holds a lead slot (31 Oct).
  const registered = (claims?.skills ?? []).filter((s) => s.level !== "learning").map((s) => s.name);
  const skillNames = registered.length > 0 ? registered : skillsFromCv(cv).map((s) => s.name);
  const confirmedTools = claims?.skills.filter(s => s.confirmed && s.level !== "learning").map(s => s.name);
  const factGuard = guardFacts({ summary, skills: skillsFinal }, cv, jd, { skillNames, confirmedTools, skillsShape: style.skills });
  // The guard's text is the text from here on: until 31 Oct only the score
  // read it, and the response carried the unguarded summary and skills.
  summary = factGuard.summary;
  skillsFinal = factGuard.skills;
  if (factGuard.leadTools.moved.length + factGuard.leadTools.dropped.length > 0) {
    formatFixes.leadTools = factGuard.leadTools;
    // Moving a tool out of the lead slots pulls the next one in: a
    // project-level tool can land there, which the claims check would hold
    // (project_lead_tool). Demote again, as the claims pass did.
    const projectSkillNames = (claims?.skills ?? []).filter((s) => s.level === "project").map((s) => s.name);
    if (projectSkillNames.length > 0) {
      const again = demoteProjectTools(skillsFinal, projectSkillNames, style.skills);
      skillsFinal = again.skills;
      for (const t of again.demoted) if (!claimFix.toolsDemoted.includes(t)) claimFix.toolsDemoted.push(t);
    }
  }
  if (typeof skillsFinal === "string") skillsFinal = placeSkills(skillsFinal,supportedTerms,style.skills.grouped,cv);
  if (typeof skillsFinal === "string") {
    skillsFinal = finishEvidence({skills: skillsFinal}, cv, claims ?? null, jd, advertTitle).skills;
  }
  const sections = { summary, skills: skillsFinal, experience: typeof experienceFinal === "string" ? stripBulletIds(experienceFinal) : experienceFinal, projects: projectsFinal };
  const tailoredText = tailoredSectionsText(sections, style.skills);
  const terms = (analysis && typeof analysis === "object" ? analysis : {}) as Record<string, unknown>;
  const coverage = matchCoverage(tailoredText, terms.top_15_ats_keywords);
  const requiredRaw = matchCoverage(tailoredText, terms.required_skills);
  const required = requiredRaw.total > 0 ? requiredRaw : null;

  // Wave 2 — cover letter + score annotation
  const letterProjects = (projectsPool ? selectedFinal.map(p=>p.name) : projectNames)
    .filter((_,i) => (projectsFinal as Record<string,string[]> | null)?.[String(i)]?.length);
  // Start from the same sourced draft as Smart Match. Keep the downstream
  // support, eligibility, wording and page checks on the complete letter.
  const coverLetterRaw = buildLetterFromEvidence({
    profileName: (profile as { name?: string } | null)?.name ?? "",
    roleTitle: advertTitle || "advertised", companyName: company,
    cvText: cv, jobDescription: jd, selected: letterProjects,
    evidence: masterRoles.flatMap(role => {
      const names = roleNames(role.header);
      return role.bullets.map(b => ({
        id: b.id, bulletText: b.text, roleTitle: names.title, employer: names.employer,
      }));
    }),
  }).letter;
  const atsInput = JSON.stringify({
    score: {
      keyword_coverage: `${coverage.matched}/${coverage.total}`,
      present: presentForPrompt(coverage),
      absent: coverage.missedKeywords,
      ...(required ? { required_skill_coverage: `${required.matched}/${required.total}`, required_absent: required.missedKeywords } : {}),
    },
    summary,
    skills: skillsFinal,
    experience: experienceFinal,
    projects: projectsFinal,
  });

  const atsAnnotation = coverage.total > 0
    ? await callLLM({ provider, apiKeyOverride, system: atsScoringPrompt(renderBandBlock(coverage, required)), userInput: atsInput, expectJson: true })
        .catch(swallowStep(null))
    : null;

  // Every proper noun in the letter must come from the JD, the research or
  // the CV (lib/properNouns). Offending sentences are rewritten once by the
  // model; if a name is still unsupported, those sentences are dropped.
  // The letter's furniture (lib/letterFormat): a company addressed as a
  // person, a missing sign-off, a date line the model wrote.
  const letterUndashed = dropRefusal(coverLetterRaw);
  const letterNormalized = normalizeLetter(typeof letterUndashed === "string" ? formatGeneratedDashes(letterUndashed) : letterUndashed, {
    company: company || null,
    name: (profile as { name?: string } | null)?.name ?? null,
    teamSuffix: style.letter.teamSuffix,
  });
  // The essential requirements the master CV never shows (a named
  // technology, domain or qualification): the letter should say so in one
  // plain sentence; whether it does is reported, never invented.
  const essentialGaps = evidence.items.filter((i) => i.status === "gap" && i.importance === "required" && i.kind !== "soft").map((i) => i.term);
  // The letter's shape (lib/letterLint): a sentence about the reader's needs
  // or benefit, or the posting told back to them, goes; the opening stays.
  // Since 30 Oct also: banned phrases, one gap sentence and only for an
  // essential gap, no fact twice across paragraphs, and a project the master
  // CV describes in brackets written with that description.
  const letterLinted =
    typeof letterNormalized.letter === "string"
      ? applyLetterLint(letterNormalized.letter, { essentialGaps, projects: [...projectNames, ...selectedFinal.map((p) => p.name)] })
      : null;
  // What the screen says the CV "never shows": not a term one of its tools covers.
  const shownGaps = essentialGaps.length ? matchCoverage([cv, projectsPool].join("\n"), essentialGaps).missedKeywords : [];
  const letterDraft: unknown = letterLinted ? letterLinted.text : letterNormalized.letter;
  const letterSources = [jd, cv, projectsPool, JSON.stringify(research ?? {}), JSON.stringify(analysis ?? {})];
  // interestLine / points (lib/letterStyle, CareerSet): whether the interest
  // line's reason came from the posting or the research, and how many
  // numbered points stand after every pass.
  const letterCheck: {
    unsupported: string[];
    rewritten: boolean;
    dropped: number;
    lint: LetterLint;
    rules: LetterRules;
    honestGap: { expected: boolean; stated: boolean; gaps: string[] };
    pageFit?: LetterFitReport;
    interestLine?: { status: "kept" | "removed" | "missing"; line: string | null };
    points?: { found: number; expected: number; bareRemoved: number; renumbered: boolean };
    // lib/letterLint tidyFinishedLetter: the list's count, modules kept with their degree, "Inc.." (31 Oct).
    tidy?: LetterTidy;
  } = {
    unsupported: [],
    rewritten: false,
    dropped: 0,
    lint: letterLinted?.lint ?? { secondPerson: [], restatedJd: [] },
    rules: letterLinted?.rules ?? { bannedPhrases: [], extraGaps: [], repeatedFacts: [], projectDescriptors: [] },
    honestGap: { expected: shownGaps.length > 0, stated: false, gaps: shownGaps },
  };
  let coverLetter: unknown = letterDraft;
  if (typeof letterDraft === "string" && letterDraft.trim()) {
    const unsupported = unsupportedProperNouns(letterDraft, letterSources);
    if (unsupported.length > 0) {
      letterCheck.unsupported = unsupported;
      const offending = sentencesNaming(letterDraft, unsupported);
      const retry = fast
        ? ""
        : dropRefusal(
            await callLLM({ provider, apiKeyOverride, system: coverLetterFixPrompt(unsupported, offending), userInput: letterDraft, maxTokens: 1200 }).catch(swallowStep(""))
          );
      if (typeof retry === "string" && retry.trim() && safeLetterEdit(retry, cv, coverLetterRaw) && unsupportedProperNouns(retry, letterSources).length === 0) {
        coverLetter = retry;
        letterCheck.rewritten = true;
      } else {
        coverLetter = dropSentences(letterDraft, offending);
        letterCheck.dropped = offending.length;
      }
    }
  }
  // The interest line's reason must come from the posting or the research
  // (lib/letterStyle): the "because" clause's content words against them —
  // never the CV, never invented; an unsupported reason goes.
  if (typeof coverLetter === "string" && style.letter.interestOpening) {
    const r = checkInterestLine(coverLetter, style.letter.interestOpening, [jd, JSON.stringify(research ?? {}), JSON.stringify(analysis ?? {})]);
    coverLetter = r.text;
    letterCheck.interestLine = { status: r.line === null ? "missing" : r.kept ? "kept" : "removed", line: r.line };
  }
  // The letter's right-to-work and availability sentences come from the
  // Eligibility answers (lib/rightToWorkText): the model's visa sentence
  // always goes; when Right to Work is on the document the statement closes
  // the letter; an availability sentence becomes the template, or goes with
  // a question when the answer is not set. Before the fact check, which
  // skips availability sentences and never judges the template.
  if (typeof coverLetter === "string") {
    const r = reconcileRightToWorkSentences(clean(coverLetter), eligibility, omitRightToWork ? "strip" : "template");
    const letter = r.text;
    rtwStripped.letter = r.removed;
    if (r.asked) rightToWork.asked.push("status");
    // The statement is placed AFTER the fact check (below): placed here it
    // was sent to the model as a claim, which the CV never supports by
    // design, and removed (review, 1 Oct).
    if (r.statement) rightToWork.statement = r.statement;
    const a = reconcileAvailabilitySentences(letter, eligibility);
    coverLetter = a.text;
    rightToWork.availability.replaced.push(...a.replaced);
    rightToWork.availability.removed.push(...a.removed);
    if (a.asked) rightToWork.asked.push("availability");
  }
  // The summary and the letter, sentence by sentence against the master CV
  // (lib/supportCheck): one call names the master-CV lines behind every
  // claim about the candidate's past, or a corrected sentence. Quotes are
  // verified here; an unsupported sentence is replaced by its fix when the
  // fix passes the claims check and the proper-noun check (and keeps the
  // role title), and removed otherwise. On every provider: when the call
  // fails or there is no time for it, the deterministic decision still runs
  // (JD-copy and merged-project sentences go, narration is trimmed) and the
  // report says the check did not run, so /app holds the letter's download
  // until the user has read it.
  let supportReport: SupportReport | null = null;
  // A degree the profile dates to the future is never stated as held ("I
  // hold an MSc …, graduating January 2027" reached both outputs measured on
  // 26 Sep): deterministic, before the fact check and whatever the provider.
  const inProgress = degreesInProgress((profile as { education?: { degree?: string; dates?: string; note?: string }[] } | null)?.education);
  const preChanged: SupportReport["changed"] = [];
  for (const section of ["summary", "coverLetter"] as const) {
    const text = section === "summary" ? summary : coverLetter;
    if (typeof text !== "string") continue;
    const r = fixHeldDegrees(text, inProgress);
    if (r.changed.length === 0) continue;
    if (section === "summary") summary = r.text;
    else coverLetter = r.text;
    for (const m of r.changed) preChanged.push({ section, sentence: m, action: "rewritten", replacement: fixHeldDegrees(m, inProgress).text });
  }
  // The letter's opening names the role; if it has to go, a plain true
  // opening takes its place so the letter never loses the job it is for.
  const letterOpening = typeof coverLetter === "string" ? supportSentences("", coverLetter).find((x) => x.section === "coverLetter")?.sentence ?? "" : "";
  const safeOpening = advertTitle ? `I am applying for the ${advertTitle} role${company ? ` at ${company}` : ""}.` : "";
  // Each project's own facts: one project's work told as another's is a
  // problem the fact check must fix, and no rewrite may do it (rule 7).
  const facts: SupportFacts = {
    ...projectFacts(cv, projectsPool),
    extraLint: (s, section) => jdCopyProblems(s, section, copyTerms),
    // The style's fixed sentences, and the availability sentence the app appended: never claims.
    furniture: [...style.letter.furniture, ...letterFrame(advertTitle || "advertised", company).map((line) => new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)), ...(availabilityLine ? [new RegExp(`^${availabilityLine.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)] : [])],
  };
  {
    const sentences = supportSentences(typeof summary === "string" ? summary : "", typeof coverLetter === "string" ? coverLetter : "", facts);
    if (sentences.length > 0) {
      // Fast mode: the free models are slow, so the model reads at most
      // MAX_SUPPORT_SENTENCES_FAST of them (every summary sentence, then the
      // letter's first ones) within the time the run has left. The decision
      // below still covers every sentence: one the model never saw keeps the
      // deterministic rules, and is reported as unverified.
      const toCheck =
        fast && sentences.length > MAX_SUPPORT_SENTENCES_FAST
          ? [...sentences.filter((s) => s.section === "summary"), ...sentences.filter((s) => s.section === "coverLetter")].slice(0, MAX_SUPPORT_SENTENCES_FAST)
          : sentences;
      const sentIds = new Set(toCheck.map((s) => s.id));
      let raw: unknown = null;
      let reason: NonNullable<SupportReport["reason"]> = "model";
      if (budgetLeft() < SUPPORT_CHECK_MIN_BUDGET_MS) {
        reason = "time";
      } else {
        raw = await callLLM({
          provider,
          apiKeyOverride,
          system: supportCheckPrompt(cv, projectsPool ?? ""),
          userInput: JSON.stringify({ sentences: toCheck.map(({ id, section, sentence, problems }) => ({ id, section, sentence, ...(problems.length ? { problems } : {}) })) }),
          expectJson: true,
          // OpenRouter floors every call at 6,000 tokens (lib/claude), so the
          // input size and the deadline are what keep a free model inside
          // the run's time limit, not this budget.
          maxTokens: 4000,
          // The honesty gate reads subtle misattribution better on the larger
          // model; only on Claude (callLLM forwards a model name to the others).
          ...(provider === "anthropic" ? { model: MODELS.quality } : {}),
          ...(fast ? { timeoutMs: Math.max(SUPPORT_CHECK_MIN_CALL_MS, Math.min(SUPPORT_CHECK_MAX_CALL_MS, budgetLeft() - SUPPORT_CHECK_TAIL_MS)) } : {}),
        }).catch(swallowStep(null));
      }
      // A reply with no usable check (no `checks` array, or none for a
      // sentence we sent) is no check: it used to count as "checked: 0" with
      // nothing to say about it.
      const verdicts = raw && typeof raw === "object" ? normalizeSupportVerdicts(raw, toCheck) : new Map<string, SupportVerdict>();
      const ran = verdicts.size > 0;
      const nameSources = (section: string) => (section === "coverLetter" ? letterSources : [cv, projectsPool, jd, JSON.stringify(analysis ?? {})]);
      const decisions = decideSupport(sentences, verdicts, [cv, projectsPool], (s, fix) => {
        // A support rewrite must not introduce technology or methods from the advert.
        if (s.section === "coverLetter" && !safeLetterEdit(fix, cv, coverLetterRaw)) return false;
        if (statesDegreeAsHeld(fix, inProgress)) return false;
        if (mergedProjects(fix, facts.projects, facts.paidWork).length > 0) return false;
        // A fix that still claims the posting's absent requirement is no fix.
        if (jdCopyHits(fix, s.section, copyTerms).length > 0) return false;
        if (!replacementPasses(fix, s.section, claims ?? null, [cv, projectsPool], jd, grafts, style.skills)) return false;
        const had = unsupportedProperNouns(s.sentence, nameSources(s.section));
        if (unsupportedProperNouns(fix, nameSources(s.section)).some((n) => !had.includes(n))) return false;
        return s.section !== "summary" || !protectTitle || !titleInText(s.sentence, roleTitle) || titleInText(fix, roleTitle);
      });
      let cur: RepairSections = {
        summary: typeof summary === "string" ? summary : "",
        skills: "",
        experience: "",
        projects: {},
        coverLetter: typeof coverLetter === "string" ? coverLetter : "",
      };
      const changed: SupportReport["changed"] = [];
      for (const d of decisions) {
        if (d.action !== "rewrite" && d.action !== "remove") continue;
        // The summary's role-title sentence is never removed: it is a hard
        // requirement, and a rejected fix leaves it for the claims check.
        if (d.action === "remove" && d.section === "summary" && protectTitle && titleInText(d.sentence, roleTitle)) continue;
        // Nor is the letter's opening: a plain true opening replaces it.
        if (d.action === "remove" && d.section === "coverLetter" && d.sentence === letterOpening && safeOpening) {
          d.action = "rewrite";
          d.replacement = safeOpening;
        }
        const next = applyToSection(cur, d.section, d.sentence, d.action === "rewrite" && d.replacement ? d.replacement : "");
        if (!next) continue;
        cur = next;
        changed.push(
          d.action === "rewrite" && d.replacement
            ? { section: d.section, sentence: d.sentence, action: "rewritten", replacement: d.replacement }
            : { section: d.section, sentence: d.sentence, action: "removed" }
        );
      }
      if (typeof summary === "string") summary = cur.summary;
      if (typeof coverLetter === "string") coverLetter = cur.coverLetter;
      // What still stands in the text with no verified quote behind it:
      // the model's own "unverified" verdicts, every kept sentence it never
      // saw, and — when the check did not run — every kept sentence.
      const standing = (d: (typeof decisions)[number]) => (d.action === "rewrite" && d.replacement ? d.replacement : d.action === "remove" ? null : d.sentence);
      const unverified = filterUnverifiedSentences(
        decisions
          .filter((d) => d.action === "unverified" || (d.action !== "remove" && (!ran || !sentIds.has(d.id))))
          .map(standing)
          .filter((x): x is string => !!x)
      );
      supportReport = ran ? { checked: verdicts.size, changed, unverified } : { checked: 0, changed, unverified, skipped: "failed", reason };
    }
  }
  // The same fact twice reads as generated: the later telling goes (the
  // summary never loses its role-title sentence this way).
  const postChanged: SupportReport["changed"] = [];
  for (const section of ["summary", "coverLetter"] as const) {
    const text = section === "summary" ? summary : coverLetter;
    if (typeof text !== "string") continue;
    const r = dropRepeatedSentences(text);
    if (r.dropped.length === 0) continue;
    if (section === "summary" && protectTitle && titleInText(text, roleTitle) && !titleInText(r.text, roleTitle)) continue;
    if (section === "summary") summary = r.text;
    else coverLetter = r.text;
    for (const sentence of r.dropped) postChanged.push({ section, sentence, action: "removed" });
  }
  // The Eligibility statement closes the letter now that the fact check has
  // run (it is the user's own answer, never a claim to check).
  // A numbered point whose sentence went leaves a bare "N." (lib/letterStyle):
  // the holes close and the points renumber, in the styles that number them.
  let pointsTidy = { bareRemoved: 0, renumbered: false };
  const tidyPoints = () => {
    if (typeof coverLetter !== "string" || !style.letter.renumberPoints) return;
    const t = tidyNumberedPoints(coverLetter);
    coverLetter = t.text;
    pointsTidy = { bareRemoved: pointsTidy.bareRemoved + t.bareRemoved, renumbered: pointsTidy.renumbered || t.renumbered };
  };
  tidyPoints();
  if (typeof coverLetter === "string" && rightToWork.statement) {
    // CareerSet opens the close paragraph with it; UKJI gives it a paragraph of its own above the sign-off.
    const inClose = style.letter.statementPlacement === "close_paragraph" ? insertIntoClose(coverLetter, rightToWork.statement, style.letter.thanksLine) : null;
    coverLetter = inClose ?? insertBeforeSignoff(coverLetter, rightToWork.statement);
    rightToWork.inserted = true;
  }
  // The fact check's fixes may bring dashes back: UKJI allows at most one
  // em-dash, while CareerSet removes all em-dashes on the finished letter.
  if (typeof coverLetter === "string") coverLetter = formatGeneratedDashes(coverLetter);
  if (preChanged.length || postChanged.length) {
    supportReport = supportReport
      ? { ...supportReport, changed: [...preChanged, ...supportReport.changed, ...postChanged] }
      : { checked: 0, changed: [...preChanged, ...postChanged], unverified: [] };
  }

  // The score and the claims check read the FINISHED text: the fact check
  // may have changed the summary. No terms to score against (analysis
  // failed) → no score; otherwise the deterministic score stands even when
  // the annotation call failed.
  // British English throughout (lib/britishSpelling), last, so the score
  // and the claims check read the finished spelling; the matcher folds both
  // spellings, so no search term is lost. Reported under Formatting rules.
  // Rule 8 holds through the spelling pass: role headers are skipped by the
  // converter, and every word of the master's headers, the company's name
  // and the candidate's name is protected wherever it appears.
  // The summary never names the job applied for (lib/roleTitle, the owner's
  // call), after every pass that can write it, and before the fallback below,
  // which rebuilds a summary this leaves empty (CareerSet).
  if (typeof summary === "string") {
    const s = stripAppliedFor(summary);
    if (s.removed.length > 0) {
      summary = s.text;
      formatFixes.appliedFor = s.removed;
    }
    // The title sentence stays when the title is who they are: it is only reported.
    const g = guardRoleStatus(summary as string, cv, { keep: (sentence) => protectTitle && titleInText(sentence, roleTitle) });
    summary = g.text;
    factGuard.report.roleStatus.push(...g.removed);
    factGuard.report.roleStatusCheck.push(...g.flagged);
    titleCheck.present = !roleTitle || titleInText(summary, roleTitle);
  }
  // A style that never sends a CV without a summary (CareerSet): when the
  // passes above left none — the fact check can remove every sentence of a
  // thin run — it is rebuilt from the master CV's own summary, else its most
  // recent role and top languages (lib/summaryFallback), never written.
  let summaryRebuild: EnsureSummaryReport | null = null;
  if (style.summary.ensureFromMaster) {
    const e = ensureSummary(summary, {
      cv,
      availabilityLine,
      recentRoleHeader: masterRoles[0]?.header ?? null,
      maxWords: style.limits.summary.maxWords,
    });
    summary = e.summary;
    summaryRebuild = e.report;
    if (e.report.rebuilt && availabilityLine) rightToWork.appended = availabilityLine;
  }
  // The user's list and the two phrases no CV should print (lib/retiredClaims). The
  // letter goes here, so a removed point renumbers and the page fit and the list's
  // count below read the result; the CV goes last, below, because the page fit can
  // restore a master bullet.
  const retiredReports: RetiredReport[] = [];
  // Where each removal/replacement acted, for the result notice (JH-4). The headline was
  // processed above; its report is recorded here with the rest.
  const retiredLocated: RetiredLocation[] = [...locateRetired("Headline", headlineRetired.report)];
  retiredReports.push(headlineRetired.report);
  if (typeof coverLetter === "string") {
    const r = editWording("Cover letter", coverLetter, retiredClaims);
    coverLetter = r.text;
    retiredReports.push(r.report);
    retiredLocated.push(...locateRetired("Cover letter", r.report));
    tidyPoints();
  }
  // How a role is described (lib/factGuard guardRoleStatus, 5 Nov): a
  // placement the master CV never names, or "completed" one it shows as
  // current, comes out of the letter here and the summary below.
  if (typeof coverLetter === "string") {
    const g = guardRoleStatus(coverLetter, cv);
    // Kept as written and shown for the user to check: the guard cuts nothing.
    factGuard.report.roleStatusCheck.push(...g.flagged);
    if (g.removed.length > 0) {
      coverLetter = g.text;
      factGuard.report.roleStatus.push(...g.removed);
      tidyPoints();
    }
  }
  const spellingChanges: SpellingChange[] = [];
  const protect = new Set<string>();
  for (const r of masterRoles) for (const w of r.header.split(/[\s|—–,()]+/)) if (w) protect.add(w);
  for (const w of company.split(/\s+/)) if (w) protect.add(w);
  for (const w of String((opts.profile as { name?: unknown } | null | undefined)?.name ?? "").split(/\s+/)) if (w) protect.add(w);
  // A card's own words are the user's, verbatim (lib/projectPool): only the written bullets are respelt.
  for (const c of poolSelection?.chosen ?? []) for (const w of `${c.card.name} ${c.card.label}`.split(/[\s|—–,()]+/)) if (w) protect.add(w);
  const spell = { protect };
  if (typeof summary === "string") summary = toBritishDeep(summary, spellingChanges, spell);
  if (typeof skillsFinal === "string") skillsFinal = toBritishDeep(skillsFinal, spellingChanges, spell);
  if (typeof experienceFinal === "string") experienceFinal = toBritishDeep(experienceFinal, spellingChanges, spell);
  projectsFinal = toBritishDeep(projectsFinal, spellingChanges, spell);
  if (poolSelection) selectedFinal = selectedFinal.map((p) => ({ ...p, bullets: toBritishDeep(p.bullets, spellingChanges, spell) }));
  else if (projectsPool) selectedFinal = toBritishDeep(selectedFinal, spellingChanges, spell);
  if (typeof coverLetter === "string") {
    let cleaned = toBritish(coverLetter, spell).text;
    if (style.lint.letterBanned.length > 0) {
      cleaned = cleanLetterBannedWords(cleaned, style.lint.letterBanned).text;
    }
    coverLetter = cleaned;
  }
  // Strictly one page (lib/letterFit): the letter's own PDF, with the date
  // line the preview adds on top, decides; the longest paragraph gives up
  // its last sentence until it fits both one page and the style's word cap.
  if (typeof coverLetter === "string" && coverLetter.trim()) {
    try {
      const dateLine = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      // CareerSet's fixed line and its close paragraph are never trimmed; UKJI protects the statement alone, as before.
      const protect = [rightToWork.statement, ...(style.letter.protectFurnitureInFit ? protectedLetterLines(coverLetter, style.letter.furniture, style.letter.thanksLine) : [])];
      const fit = fitLetterToOnePage(coverLetter, (text) => buildCoverLetterPdfWithPages(`${dateLine}\n\n${text}`).pages, { protect, maxWords: style.limits.letter.maxWords });
      coverLetter = fit.text;
      letterCheck.pageFit = fit.report;
      tidyPoints();
    } catch (e) {
      console.error("Letter page fit failed:", e instanceof Error ? e.message : String(e));
    }
  }
  if (spellingChanges.length) {
    const seen = new Map<string, string>();
    for (const c of spellingChanges) if (!seen.has(c.from.toLowerCase())) seen.set(c.from.toLowerCase(), `${c.from} → ${c.to}`);
    formatFixes.spelling = { count: spellingChanges.length, examples: [...seen.values()].slice(0, 6) };
  }
  // The finished letter's last rules (lib/letterLint): "these are the four
  // areas" says how many points are really there, modules stay with the
  // degree the sentence names, and "Inc.." loses its second stop.
  if (typeof coverLetter === "string" && coverLetter.trim()) {
    const t = tidyFinishedLetter(coverLetter, cv, (profile as { education?: { degree?: string; note?: string }[] } | null)?.education ?? []);
    coverLetter = t.text;
    if (t.tidy.areasCount || t.tidy.otherDegreeModules.length > 0 || t.tidy.doubleStops > 0) letterCheck.tidy = t.tidy;
  }
  if (typeof coverLetter === "string") coverLetter = plainLetter(coverLetter,
    [...projectNames,...projectFacts(cv,projectsPool).projects.map(p=>p.name)],letterProjects);
  letterCheck.honestGap.stated = typeof coverLetter === "string" && hasHonestGap(coverLetter);
  if (style.letter.renumberPoints && typeof coverLetter === "string") {
    letterCheck.points = { found: countNumberedPoints(coverLetter), expected: style.letter.points, ...pointsTidy };
  }
  if (typeof summary === "string") {
    const r = editWording("Summary", summary, retiredClaims);
    summary = r.text;
    retiredReports.push(r.report);
    retiredLocated.push(...locateRetired("Summary", r.report));
  }
  if (typeof skillsFinal === "string") {
    const r = editWording("Skills", skillsFinal, retiredClaims);
    skillsFinal = r.text;
    retiredReports.push(r.report);
    retiredLocated.push(...locateRetired("Skills", r.report));
  }
  if (typeof experienceFinal === "string") {
    const r = editWording("Experience", experienceFinal, retiredClaims);
    experienceFinal = r.text;
    retiredReports.push(r.report);
    retiredLocated.push(...locateRetired("Experience", r.report));
  }
  if (projectsFinal && typeof projectsFinal === "object") {
    const r = finishWording({projects: projectsFinal as Record<string, string[]>}, retiredClaims);
    projectsFinal = r.projects;
    retiredReports.push(r.retiredClaims);
    retiredLocated.push(...r.retiredClaims.locations);
    if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({ ...p, bullets: ((r.projects[String(i)] as string[] | undefined) ?? p.bullets) }));
  }
  const finalSections = { summary, skills: skillsFinal, experience: experienceFinal, projects: projectsFinal };
  const finalText = tailoredSectionsText(finalSections, style.skills);
  const finalCoverage = matchCoverage(finalText, terms.top_15_ats_keywords);
  const finalRequiredRaw = matchCoverage(finalText, terms.required_skills);
  const atsScore = finalCoverage.total > 0 ? reconcileAtsScore(atsAnnotation, finalCoverage, finalRequiredRaw.total > 0 ? finalRequiredRaw : null) : null;
  // Every suggestion checked like the CV itself (lib/suggestionCheck): one the
  // master CV can't back is shown as needing the user's evidence, never as a
  // line ready to paste.
  if (atsScore) {
    const checked = checkSuggestions(atsScore.recommendations, {
      sources: [cv, projectsPool],
      // By name only: a term a tool covers in the score is still not one the CV names, so a suggestion may not add it.
      absentTerms: [terms.top_15_ats_keywords, terms.required_skills].flatMap((t) => matchAtsKeywords(finalText, t).missedKeywords),
      registry: claims,
      grafts,
    });
    atsScore.recommendations = checked.kept;
    if (checked.needsEvidence.length > 0) atsScore.needs_evidence = checked.needsEvidence;
  }
  // Deterministic claim check on the same finished text — no model call,
  // computed from exactly what the user sees. The client re-runs the same
  // function on the edited preview. The letter may quote the posting's own
  // facts about the company; the CV may not, so only the letter gets the JD
  // as a source.
  let claimCheck = checkClaims(
    [
      { where: "cv", text: finalText, experience: finalSections.experience, skills: finalSections.skills, skillsShape: style.skills },
      { where: "coverLetter", text: typeof coverLetter === "string" ? coverLetter : "", extraSources: [jd] },
    ],
    claims,
    [cv, projectsPool],
    grafts
  );

  // The style's own format check (lib/styleCheck): our read of the rules
  // over the finished run, deterministic — never a score, never blocking.
  // Null for a style without one (UKJI).
  const styleCheck = style.check
    ? checkStyle(style, {
        sections: finalSections,
        profile: profile && typeof profile === "object" ? ({ ...(profile as Record<string, unknown>), tagline: headline } as Parameters<typeof checkStyle>[1]["profile"]) : null,
        coverLetter: typeof coverLetter === "string" ? coverLetter : "",
        pages: realPages ?? pageFitReport?.pagesAfter ?? null,
      })
    : null;

  // JH-6: honesty gate — availability claims from ALL sections, unsupported figures
  // flagged, pinned bullet survival check. Retired claims were already applied above;
  // the gate does not re-apply them here (retiredClaims: [] avoids double-counting).
  const gateDoc: HonestyDoc = {
    summary: typeof summary === "string" ? summary : "",
    skills: typeof skillsFinal === "string" ? skillsFinal : "",
    experience: typeof experienceFinal === "string" ? experienceFinal : "",
    projects: Object.fromEntries(
      Object.entries(typeof projectsFinal === "object" && projectsFinal !== null ? (projectsFinal as Record<string, unknown>) : {}).map(
        ([k, v]) => [k, Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []]
      )
    ),
    coverLetter: typeof coverLetter === "string" ? coverLetter : "",
  };
  const gateResult = honestyGate({
    sections: gateDoc,
    masterCv: cv,
    retiredClaims: [],
    allowedAvailabilitySentence: availabilityLine,
    pinnedTexts: [],
  });
  // Update sections with gate-cleaned text.
  summary = gateResult.sections.summary;
  if (typeof skillsFinal === "string") skillsFinal = gateResult.sections.skills;
  if (typeof experienceFinal === "string") experienceFinal = gateResult.sections.experience;
  if (typeof coverLetter === "string") coverLetter = gateResult.sections.coverLetter;

  // Last step, before the preview: remove invented figures and tools the CV
  // never shows. Placement rules are not stripped here. Nothing is left that
  // still states an invented fact.
  let claimsLeftOut: LeftOutClaim[] = [];
  let claimsCheckFailed = false;
  try {
    const finished: RepairSections = {
      summary: typeof summary === "string" ? summary : "",
      skills: typeof skillsFinal === "string" ? skillsFinal : "",
      experience: typeof experienceFinal === "string" ? experienceFinal : "",
      projects: projectsFinal && typeof projectsFinal === "object" ? (projectsFinal as Record<string, string[]>) : {},
      coverLetter: typeof coverLetter === "string" ? coverLetter : "",
    };
    const grounded = anchor(cv,claims ?? null,supportedTerms,projectsPool ? selectedFinal.map(p=>p.name) : projectNames,finished,projectsPool ?? "");
    const repaired = repairInvented(grounded, claims ?? null, [cv, projectsPool], jd, grafts, style.skills, cv);
    summary = repaired.sections.summary;
    if (typeof skillsFinal === "string") skillsFinal = repaired.sections.skills;
    if (typeof experienceFinal === "string") experienceFinal = repaired.sections.experience;
    if (projectsFinal && typeof projectsFinal === "object") {
      projectsFinal = repaired.sections.projects;
      if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({ ...p, bullets: repaired.sections.projects[String(i)] ?? p.bullets }));
    }
    if (typeof coverLetter === "string") coverLetter = repaired.sections.coverLetter;
    claimsLeftOut = repaired.leftOut;
    const repairedText = tailoredSectionsText(
      { summary, skills: skillsFinal, experience: experienceFinal, projects: projectsFinal },
      style.skills
    );
    claimCheck = checkClaims(
      [
        { where: "cv", text: repairedText, experience: experienceFinal, skills: skillsFinal, skillsShape: style.skills },
        { where: "coverLetter", text: typeof coverLetter === "string" ? coverLetter : "", extraSources: [jd] },
      ],
      claims,
      [cv, projectsPool],
      grafts
    );
    if (claimCheck.blocking) claimsCheckFailed = true;
  } catch (e) {
    claimsCheckFailed = true;
    console.error("Final claims repair failed:", e instanceof Error ? e.message : String(e));
  }

  // Grounding can restore original CV wording. Apply the user's list last.
  // Check the draft and the fallback before judging whether either still
  // has an action to support its result.
  const grounded = finishEvidence(recoverLetter({
    headline: generatedText(headline, evidenceText, "headline"),
    summary: typeof summary === "string" ? summaryIdentity(clean(summary), advertTitle, identity) : "",
    skills: typeof skillsFinal === "string" ? clean(skillsFinal) : "",
    experience: typeof experienceFinal === "string" ? rankByDuties(generatedText(experienceFinal, evidenceText, "experience"), jd) : "",
    projects: projectsFinal && typeof projectsFinal === "object"
      ? generatedProjects(projectsFinal as Record<string, string[]>, evidenceText) : {},
    // No line of the CV could be told in a letter: no letter, never an empty frame.
    coverLetter: coverLetterRaw && typeof coverLetter === "string" ? clean(coverLetter) : "",
  }, {
    cvText: cv, jobDescription: jd, roleTitle: advertTitle, companyName: company, profileName: (profile as { name?: string } | null)?.name ?? "",
    known: [...projectNames, ...projectFacts(cv, projectsPool).projects.map(p => p.name)], selected: letterProjects,
    rules: retiredClaims, rtwStatement: rightToWork.statement,
    checkLetter: coverLetter => finishEvidence({skills:"",coverLetter}, cv, claims ?? null, jd).coverLetter,
  }), cv, claims ?? null, jd, advertTitle);
  // Restoring measured facts can bring back wording from an older master CV.
  // ... and a project keeps only its own lines, whatever the model or the repairs moved.
  grounded.projects = placeBullets([cv, projectsPool].join("\n"), projectsPool ? selectedFinal.map(p => p.name) : projectNames, grounded.projects);
  const finished = finishWording(grounded, retiredClaims);
  finished.coverLetter = finishLetter(finished.coverLetter);
  retiredReports.push(grounded.retiredClaims);
  retiredLocated.push(...grounded.retiredClaims.locations);
  if (projectsPool) selectedFinal = selectedFinal.map((p, i) => ({
    ...p, bullets: finished.projects[String(i)] ?? p.bullets,
  }));

  return {
    analysis,
    research,
    // The format style this run was made with (lib/formatStyles); the preview,
    // the downloads and the Applied snapshot read it.
    formatStyle: style.id,
    styleCheck,
    keywordUsage: usage(finished.skills, supportedTerms),
    ...finished,
    atsScore,
    claimCheck,
    claimsLeftOut,
    claimsCheckFailed,
    claimFix,
    // Requirement → evidence for this posting (lib/evidenceMap), and what the
    // sentence-by-sentence fact check changed (lib/supportCheck).
    evidence,
    supportCheck: supportReport,
    letterFixes: letterNormalized.fixes,
    bulletLint,
    titleCheck,
    formatFixes,
    letterCheck,
    rtwStripped,
    rightToWork,
    pageFit: pageFitReport,
    // True when the polish retries were skipped to fit the time limit (OpenRouter).
    fastMode: fast,
    variantLeadSkills: variant ? leadSkills : null,
    // What only the master CV can fix for this style (lib/stylePass): a
    // bullet over the word cap, a banned word with no honest equivalent, an
    // opening verb past the cap. Empty for UKJI.
    masterCvNotes,
    // lib/factGuard: degree labels fixed, tools dropped, JD phrases in the summary.
    factGuard: factGuard.report,
    // lib/retiredClaims: what the user's list changed, and what it could not fix.
    retiredClaims: {
      ...mergeReports(...retiredReports, finished.retiredClaims),
      remaining: finished.retiredClaims.remaining,
      // Where each removal/replacement acted, for the result notice (JH-4).
      locations: [...retiredLocated, ...finished.retiredClaims.locations],
    },
    // lib/honestyGate (JH-6): lines removed by the availability / retired pass and
    // figures or pinned bullets that need the user's attention.
    honestyGate: { removed: gateResult.removed, blocked: gateResult.blocked },
    // lib/summaryFallback: the summary rebuilt from the master CV (CareerSet), or null.
    summaryRebuild,
    // lib/headline guardTaglineLanguage: the built header led with a technology
    // outside the master CV's top three languages, so the master tagline ran (CareerSet).
    taglineFallback: taglineGuard.replaced,
    // "Changes vs master CV": the finished text against the master's own
    // bullets (lib/bulletIds) — kept, edited (which words), dropped, new.
    bulletChanges: {
      protocol: idProtocol,
      headers: headerLock,
      chronology,
      experience: typeof sections.experience === "string" ? diffAgainstMaster(sections.experience, masterRoles) : null,
      projects: projectsPool ? [] : diffProjects(sections.projects, (profile as { projects?: { name?: string; originalBullets?: string[] }[] } | null)?.projects),
    },
    ...(projectsPool ? { selectedProjects: selectedFinal } : {}),
    // Which cards a run used and why (lib/projectPool), for "Projects used" and Swap.
    ...(poolSelection
      ? {
          projectsUsed: selectedFinal.map((p) => {
            const chosen = poolSelection.chosen.find((c) => c.card.id === p.cardId);
            return { cardId: chosen?.card.id ?? "", name: chosen?.card.name ?? p.name, pinned: !!chosen?.card.pinned, matches: chosen?.matches ?? [] };
          }),
          poolFit: {
            message: poolFitMessage,
            pinWarning: poolSelection.pinWarning,
            count: poolSelection.count,
            techLeftOut: [...new Set(poolSelection.chosen.flatMap((c) => c.card.tech.filter((t) => isLearningTech(t, claims))))],
          },
        }
      : {}),
  };
}

function agentText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string").join("\n");
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => {
        if (typeof item === "string") return `${key}: ${item}`;
        if (Array.isArray(item)) return `${key}: ${item.filter((part): part is string => typeof part === "string").join(", ")}`;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function agentProjects(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object") return {};
  const projects: Record<string, string[]> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(item)) {
      projects[key] = item.filter((part): part is string => typeof part === "string");
    } else if (item && typeof item === "object" && Array.isArray((item as { bullets?: unknown }).bullets)) {
      projects[key] = (item as { bullets: unknown[] }).bullets.filter((part): part is string => typeof part === "string");
    }
  }
  return projects;
}

/** The tailor pipeline's sections, for one auto-apply job. Same checks as /app. */
export async function tailorSectionsForAgent(opts: Parameters<typeof runPipeline>[0]) {
  const result = await runPipeline(opts);
  return {
    companyName: agentText((result.analysis as {company_name?: unknown} | null)?.company_name),
    summary: agentText(result.summary),
    skills: agentText(result.skills),
    experience: agentText(result.experience),
    projects: agentProjects(result.projects),
    coverLetter: agentText(result.coverLetter),
  };
}

// A run on OpenRouter's free models takes ~30 s per call across two waves and
// the retries; the platform default would cut it off. Vercel caps this at the
// plan's maximum.
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    // ── Auth ──────────────────────────────────────────────────────────────────
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId, email } = caller;

    // ── Burst rate limit (cheap first gate, before DB + LLM work) ──────────────
    const burst = await checkBurstLimit(userId, "tailor");
    if (!burst.ok) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${burst.retryAfterSeconds}s and try again.`,
          errorType: "provider_limit",
          retryAfter: burst.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(burst.retryAfterSeconds) } }
      );
    }

    // ── Input validation ──────────────────────────────────────────────────────
    const body = await readJsonBody(req);
    if (!body) return invalidBody();

    const jd = typeof body.jobDescription === "string" ? body.jobDescription.trim() : "";
    const cv = typeof body.cvText === "string" ? body.cvText.trim() : "";
    if (!jd) {
      return NextResponse.json({ error: "No job description provided" }, { status: 400 });
    }
    if (!cv) {
      return NextResponse.json({ error: "No CV text provided" }, { status: 400 });
    }
    if (cv.length > MAX_CV_CHARS) {
      return NextResponse.json({ error: CV_TOO_LONG }, { status: 400 });
    }
    if (jd.length > MAX_JD_CHARS) {
      return NextResponse.json({ error: JD_TOO_LONG }, { status: 400 });
    }
    const safeProjectNames = Array.isArray(body.projectNames)
      ? body.projectNames.filter((n): n is string => typeof n === "string" && n.trim() !== "").slice(0, 50)
      : [];
    const bodyProvider = body.provider;
    const bodyAnalysis = body.analysis;
    const bodyResearch = sanitizeCompanyResearch(body.companyResearch);
    if (body.claims !== undefined && JSON.stringify(body.claims).length > MAX_CLAIMS_JSON) {
      return NextResponse.json({ error: "Claims registry is too large." }, { status: 400 });
    }
    const bodyClaims = normalizeClaims(body.claims);
    // A stale or partial client request must not drop saved exclusions.
    const preferences = normalizePreferences(body.preferences);
    const saved = await supabase.from("user_settings").select("preferences").eq("user_id", userId).maybeSingle();
    if (saved.error) return NextResponse.json({ error: "Could not check your saved wording. Please try again." }, { status: 503 });
    const rules = normalizePreferences(saved.data?.preferences).retiredClaims;
    const phrases = new Set(rules.map(r => r.phrase.toLowerCase()));
    preferences.retiredClaims = [...rules, ...preferences.retiredClaims.filter(r => !phrases.has(r.phrase.toLowerCase()))];
    // Confirmed cards are the pool, whatever text is stored beside them; every card is bounded here.
    const projectsPool = preferences.projectCards.length > 0
      ? cardsToPoolText(preferences.projectCards)
      : typeof body.projectsPool === "string" ? body.projectsPool.trim() : "";
    if (projectsPool.length > MAX_POOL_CHARS) {
      return NextResponse.json({ error: POOL_TOO_LONG }, { status: 400 });
    }
    // The format style for this run (lib/formatStyles): the body's own choice,
    // else the saved default. CareerSet is the owner's for now — decided once
    // the route is resolved below; every other account runs UKJI whatever it
    // sends or has saved.
    const requestedStyle = normalizeFormatStyle(body.formatStyle ?? preferences.formatStyle);
    // Eligibility answers (years → the header line) and the document profile
    // (for the page fit), both sent by the client like the registry.
    if (body.eligibility !== undefined && JSON.stringify(body.eligibility).length > MAX_ELIGIBILITY_JSON) {
      return NextResponse.json({ error: "Eligibility profile is too large." }, { status: 400 });
    }
    const eligibility = normalizeEligibility(body.eligibility);
    if (body.profile !== undefined && JSON.stringify(body.profile).length > MAX_CV_CHARS) {
      return NextResponse.json({ error: "Profile is too large." }, { status: 400 });
    }
    const bodyProfile = body.profile && typeof body.profile === "object" ? normalizeProfile(body.profile) : null;
    // A CV whose email is "Gmail" is refused before any credit is spent
    // (lib/contactCheck; /app stops it first, this is the backstop).
    if (bodyProfile) {
      const refused = contactRefusal(bodyProfile);
      if (refused) return refused;
    }
    // One variant, bounded like a stored one; anything malformed = none.
    const bodyVariant = body.variant ? (normalizeVariants({ variants: [body.variant] })?.variants[0] ?? null) : null;

    // FT-6A: a non-admin with no free AI CVs and no own key never reaches a
    // model and never gets a 402 "add a key" wall. Read before the quota
    // RPCs so a free Smart Match does not spend a tailored CV. A lookup we
    // cannot trust falls through to the existing path.
    if (!isAdminEmail(email)) {
      const { data: prof, error: profErr } = await supabase
        .from("profiles")
        .select("is_unlimited, claude_tailors_used")
        .eq("id", userId)
        .maybeSingle();
      if (!profErr && prof && prof.is_unlimited !== true) {
        const used = typeof prof.claude_tailors_used === "number" ? prof.claude_tailors_used : 0;
        if (used >= CLAUDE_LIFETIME_LIMIT) {
          // A stored key does not keep a non-admin on the AI path.
          const smart = tailorPostWhenNoAiCredit({
            isAdmin: false,
            unlimited: false,
            claudeUsed: used,
            claudeLimit: CLAUDE_LIFETIME_LIMIT,
            hasOwnKey: false,
          });
          if (smart) return NextResponse.json(smart.body, { status: smart.status });
        }
      }
    }

    // ── Quota + provider routing (shared brain — lib/llmRouting.ts) ───────────
    const route = await resolveLlmRoute(supabase, userId, { bodyProvider });
    if (!route.ok) {
      return NextResponse.json(route.body, { status: route.status });
    }
    // The unlimited path honours the dropdown with the deployment's env key;
    // when OpenRouter is chosen and no OPENROUTER_API_KEY is deployed, the
    // user's own saved key runs it (the adapter would otherwise throw
    // "OPENROUTER_API_KEY is not set" and the run would 500).
    let routeKey = route.apiKeyOverride;
    if (route.provider === "openrouter" && !routeKey && !process.env.OPENROUTER_API_KEY) {
      const own = await loadOwnOpenRouterKey(supabase, userId);
      if (!own.key) {
        await route.refund();
        return NextResponse.json({ needsKeys: true, error: "OpenRouter is selected but no OpenRouter key is available — add one in Settings.", errorType: "needs_openrouter_key" }, { status: 402 });
      }
      routeKey = own.key;
    }

    const style = FORMAT_STYLES[route.reason === "unlimited" ? requestedStyle : "ukji"];

    async function runOrRefund(opts: Parameters<typeof runPipeline>[0]) {
      if (!route.ok) throw new Error("unreachable");
      try {
        return await runPipeline(opts);
      } catch (err) {
        await route.refund();
        throw err;
      }
    }

    const pipelineOpts = {
        provider: route.provider,
        apiKeyOverride: routeKey,
        startedAt: Date.now(),
        jd,
        cv,
        projectNames: safeProjectNames,
        precomputedAnalysis: bodyAnalysis,
        companyName: body.companyName,
        companyFromAddress: body.companyFromAddress === true,
        companyResearch: bodyResearch,
        ...(projectsPool ? { projectsPool } : {}),
        claims: bodyClaims,
        variant: bodyVariant,
        omitRightToWork: !preferences.includeRightToWorkOnCv,
        cvLength: preferences.cvLength,
        retiredClaims: preferences.retiredClaims,
        projectCards: preferences.projectCards,
        savedLinks: preferences.projectLinks,
        // One run may differ from the saved defaults.
        poolSettings: normalizePoolSettings(body.projectPoolSettings ?? preferences.projectPoolSettings),
        profile: bodyProfile,
        eligibility,
        style,
    };
    try {
      const result = await runOrRefund(pipelineOpts);
      // The unlimited (owner) path reports which provider ran, for the dropdown.
      firstCv(caller,"first_tailored_at");
      return NextResponse.json(route.reason === "unlimited" ? { provider: route.provider, ...result } : result);
    } catch (err) {
      // The shared account cannot serve the run (balance at zero, or Anthropic
      // rate-limiting it): retry ONCE on the user's own OpenRouter key — or the
      // deployment's, for the unlimited path — instead of a 503 that tells
      // them to add a key they may already have (lib/fallbackRoute). The
      // counters were refunded by runOrRefund, so the fallback run is not
      // charged to their free tailors.
      const sharedFailure =
        err instanceof ProviderCreditError || (err instanceof ProviderRateLimitError && route.provider === "anthropic");
      if (sharedFailure && route.reason !== "own_key") {
        const admin = isAdminEmail(email);
        const own = admin ? await loadOwnOpenRouterKey(supabase, userId) : { key: null };
        const fb = chooseFallback({
          failedProvider: route.provider,
          routeReason: route.reason,
          ownKey: own.key,
          envOpenRouterKey: !!process.env.OPENROUTER_API_KEY,
          isAdmin: admin,
        });
        if (fb) {
          const reason: FallbackReason = err instanceof ProviderCreditError ? "provider_credit" : "provider_limit";
          console.warn(`Tailor fallback: ${route.provider} → openrouter (${fb.source}) after ${reason}`);
          let result: Awaited<ReturnType<typeof runPipeline>>;
          try {
            result = await runPipeline({ ...pipelineOpts, provider: fb.provider, apiKeyOverride: fb.apiKeyOverride });
          } catch (fbErr) {
            if (fbErr instanceof ProviderRateLimitError) {
              return NextResponse.json({ limitReached: true, error: fallbackExhaustedMessage(reason, fbErr), errorType: "user_key_limit" }, { status: 429 });
            }
            throw fbErr;
          }
          firstCv(caller,"first_tailored_at");
          return NextResponse.json({
            ...(route.reason === "unlimited" ? { provider: "openrouter" } : {}),
            ...result,
            fallback: { from: route.provider, to: "openrouter", source: fb.source, reason },
          });
        }
      }
      if (route.reason === "own_key" && err instanceof ProviderRateLimitError) {
        // OpenRouter's own limit — the app imposes no cap of its own here.
        return NextResponse.json(
          {
            limitReached: true,
            error: openRouterLimitMessage(err),
            errorType: "user_key_limit",
          },
          { status: 429 }
        );
      }
      throw err;
    }

  } catch (error) {
    if (error instanceof ProviderRateLimitError) {
      const retryMsg = error.retryAfterSeconds
        ? `Resets in ~${formatDuration(error.retryAfterSeconds * 1000)}.`
        : "Try again shortly.";
      const message = `The service is busy right now. ${retryMsg}`;
      console.error("Provider rate limit:", error.provider, error.message);
      return NextResponse.json(
        {
          error: message,
          errorType: "provider_limit",
          retryAfter: error.retryAfterSeconds ?? null,
        },
        { status: 429 }
      );
    }
    if (error instanceof ProviderCreditError) {
      console.error("Provider credit exhausted:", error.provider);
      return NextResponse.json(
        {
          error:
            "Tailoring is temporarily unavailable — the shared Claude account has run out of credit. " +
            "This isn't your account: add your own free OpenRouter key in Settings and tailoring runs on it instead.",
          errorType: "provider_credit",
        },
        { status: 503 }
      );
    }
    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error("Tailor API error:", msg);
    return NextResponse.json({ error: "Tailoring failed" }, { status: 500 });
  }
}
