// A tailored CV and a short cover letter for one auto-apply job (AA-4).
//
// The paid tailor pipeline and the free Smart Match path both land here.
// Nothing in the output is allowed to stand untraced: the honesty gate
// (JH-6), the never-say list (retired claims, JH-4R), the fact guard, the
// JD-copy guard and the claims check all run, and a line they flag holds
// the job for the user. This module does not meter and does not store —
// the queue route does that, against the same daily tailor counter as /app.

import { buildCoverLetterPdf } from "../buildCoverLetterPdf.ts";
import { buildCvPdfWithPages } from "../buildCvPdf.ts";
import { checkContact, contactBlockMessage } from "../contactCheck.ts";
import { compareDocumentFacts } from "../documentFacts.ts";
import { fitToRealPages } from "../onePage.ts";
import { misplacedBullets, placeBullets, printedBullets } from "../placedBullets.ts";
import { orderJobProjects, type JobDocument } from "./jobDocument.ts";
import { parseMasterExperience, parseWorkSection } from "../bulletIds.ts";
import { inCharge, strayClaim, wrongYears } from "./bigClaims.ts";
import { ownLine, swapLine, wholeLine } from "./ownLine.ts";
import { checkClaims, namesRequirement, sentencesOf, skillMentioned, type ClaimsRegistry } from "../claims.ts";
import { buildEvidenceMap, graftRules } from "../evidenceMap.ts";
import { finishLetter } from "../letterReady.ts";
import { finishEvidence } from "../finishEvidence.ts";
import { guardFacts } from "../factGuard.ts";
import { honestyGate, type HonestyDoc } from "../honestyGate.ts";
import { traceSentence } from "../honestyTrace.ts";
import { showsAJob } from "../cvLines.ts";
import { jdCopyHits, jdCopyTerms } from "../jdCopyGuard.ts";
import { buildLetterFromEvidence, letterFrame, roleNames, type EvidenceSource } from "../letterFromEvidence.ts";
import { DAILY_TAILOR_LIMIT } from "../limits.ts";
import { normalizeStructuredProfile } from "../profile/schema.ts";
import { findRetired, type RetiredClaim } from "../retiredClaims.ts";
import { parseJdKeywords, smartMatch, type Project } from "../smartMatch.ts";

export const NEEDS_YOUR_CHECK = "Needs your check";
export const WAITING_FOR_FREE_CVS = "Waiting for tomorrow's free CVs";

/** A line that must be put right, not ticked: a bullet under the wrong project, a certificate
 *  the main CV does not have, no way to contact the user. */
export const FIX_FIRST = "Fix first: ";
export const mustFix = (line: string) => line.startsWith(FIX_FIRST);

// Enough for any real CV. A list that is cut short may never be ticked through.
const MAX_FLAGS = 40;
const MAX_FLAG_CHARS = 240;
const TOO_MANY = FIX_FIRST + "Too many lines do not match your main CV. Check your main CV on My CV.";

export type JobSections = HonestyDoc;

export type TailorBudget = {
  /** Public feed jobs always use free, reviewed Smart Match. */
  feed?: boolean;
  /** Tailors already counted in the open 24-hour window. A closed window is 0. */
  dailyUsed: number;
  dailyLimit: number;
  /** Free Claude credits remain. An unlimited account is not this — see `unlimited`. */
  aiCredit: boolean;
  /** A usable OpenRouter key is saved. Gemini-only does not count. */
  hasOwnKey: boolean;
  /** profiles.is_unlimited — the daily cap does not apply, same as /app. */
  unlimited: boolean;
};

export type TailorPath = "pipeline" | "smart" | "wait";

/** Which writer to use. The daily cap wins, except for an unlimited account. */
export function chooseTailorPath(budget: TailorBudget): TailorPath {
  if (budget.feed) return "smart";
  if (!budget.unlimited && budget.dailyUsed >= budget.dailyLimit) return "wait";
  if (budget.unlimited || budget.aiCredit || budget.hasOwnKey) return "pipeline";
  return "smart";
}

/** Filesystem-safe piece of a CV file name. Spaces and punctuation become underscores. */
export function sanitiseFilePart(value: string): string {
  const cleaned = (value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return cleaned;
}

export function splitCandidateName(name: string): { first: string; last: string } {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "Candidate", last: "CV" };
  if (parts.length === 1) return { first: sanitiseFilePart(parts[0]) || "Candidate", last: "CV" };
  const first = sanitiseFilePart(parts[0]) || "Candidate";
  const last = sanitiseFilePart(parts.slice(1).join(" ")) || "CV";
  return { first, last };
}

/** `<first>_<last>_<Company>_CV.pdf` and the matching cover-letter name. */
export function jobCvFilenames(name: string, company: string): { cv: string; letter: string } {
  const { first, last } = splitCandidateName(name);
  const co = sanitiseFilePart(company) || "Company";
  const stem = `${first}_${last}_${co}`;
  return { cv: `${stem}_CV.pdf`, letter: `${stem}_CoverLetter.pdf` };
}

export type HoldKind = "stretch" | "needs_check" | "waiting" | "none";

/** Newest timeline event wins. Used when the user taps a held job. */
export function holdKind(events: ReadonlyArray<{ step?: string | null; data?: unknown }>): HoldKind {
  for (const event of events) {
    if (event.step === "honesty_hold") return "needs_check";
    if (event.step === "cv_wait") return "waiting";
    if (event.step === "cv_accepted" || event.step === "tailored_cv") return "none";
    if (event.step === "fit_gate") {
      const verdict = event.data && typeof event.data === "object" ? (event.data as { verdict?: unknown }).verdict : null;
      if (verdict === "stretch") return "stretch";
    }
  }
  return "none";
}

export type JobCvFiles = {
  cvName: string;
  letterName: string;
  cvPdf: Uint8Array;
  letterPdf: Uint8Array;
};

export type PerJobCvResult = { companyName?: string } & (
  | {
      outcome: "wait";
      message: typeof WAITING_FOR_FREE_CVS;
      source: null;
      flaggedLines: [];
      sections: null;
      files: null;
    }
  | {
      outcome: "ready" | "needs_check";
      message: string;
      source: "pipeline" | "smart";
      flaggedLines: string[];
      sections: JobSections;
      files: JobCvFiles;
    });

type PipelineSections = JobSections & {companyName?: string};

export type PerJobCvInput = {
  masterCv: string;
  jdText: string;
  company: string;
  role: string;
  candidateName: string;
  budget: TailorBudget;
  projects?: Project[];
  retiredClaims?: readonly RetiredClaim[];
  claims?: ClaimsRegistry | null;
  /** The details, links and layout to print. Null when none are saved: the job is then held. */
  document?: JobDocument | null;
  /**
   * The existing tailor pipeline. Called only when `chooseTailorPath` says
   * "pipeline". When it is absent, or it throws, Smart Match writes the CV
   * from the master text instead — still metered by the caller.
   */
  runPipeline?: (ctx: { masterCv: string; jdText: string; company: string; role: string }) => Promise<PipelineSections> | PipelineSections;
};

function pushFlag(flags: string[], line: string) {
  const text = line.replace(/\s+/g, " ").trim();
  const shown = text.length > MAX_FLAG_CHARS ? text.slice(0, MAX_FLAG_CHARS - 1) + "…" : text;
  if (!text || flags.includes(shown)) return;
  if (mustFix(shown)) flags.unshift(shown);
  else if (flags.filter((line) => !mustFix(line)).length < MAX_FLAGS) flags.push(shown);
  else if (!flags.includes(TOO_MANY)) flags.unshift(TOO_MANY);
}

function asSections(raw: JobSections): JobSections {
  const projects: Record<string, string[]> = {};
  for (const [key, bullets] of Object.entries(raw.projects ?? {})) {
    projects[key] = (bullets ?? []).filter((b): b is string => typeof b === "string" && b.trim() !== "");
  }
  return {
    summary: typeof raw.summary === "string" ? raw.summary : "",
    skills: typeof raw.skills === "string" ? raw.skills : "",
    experience: typeof raw.experience === "string" ? raw.experience : "",
    projects,
    coverLetter: typeof raw.coverLetter === "string" ? raw.coverLetter : "",
  };
}

function letterFromMaster(input: {
  masterCv: string;
  role: string;
  company: string;
  candidateName: string;
  jdText: string;
  evidenceIds: string[];
}): string {
  const roles = parseMasterExperience(input.masterCv);
  const bullets = new Map<string, { text: string; roleTitle: string; employer: string }>();
  for (const role of roles) {
    const { title: roleTitle, employer } = roleNames(role.header);
    for (const bullet of role.bullets) bullets.set(bullet.id, { text: bullet.text, roleTitle, employer });
  }
  const evidence: EvidenceSource[] = [];
  for (const id of input.evidenceIds) {
    const found = bullets.get(id);
    if (!found) continue;
    evidence.push({ id, bulletText: found.text, roleTitle: found.roleTitle, employer: found.employer });
  }
  return buildLetterFromEvidence({
    profileName: input.candidateName.trim() || "Candidate",
    roleTitle: input.role.trim() || "the role",
    companyName: input.company.trim() || "the company",
    evidence,
    cvText: input.masterCv,
    jobDescription: input.jdText,
    template: "corporate",
  }).letter;
}

function smartSections(input: PerJobCvInput): JobSections {
  const matched = smartMatch(input.masterCv, input.jdText, input.projects ?? []);
  const coverLetter = letterFromMaster({
    masterCv: input.masterCv,
    role: input.role,
    company: input.company,
    candidateName: input.candidateName,
    evidenceIds: matched.evidenceIds,
    jdText: input.jdText,
  });
  return { ...matched.sections, coverLetter };
}

/**
 * Run the honesty gate, the never-say list, the fact guard, the JD-copy
 * guard and the claims check. Flagged lines are returned for the user;
 * the sections are the gate's cleaned text (availability and never-say
 * phrases already removed). A flagged line is not rewritten into something
 * the master CV does not say.
 */
export function reviewJobCv(input: {
  sections: JobSections;
  masterCv: string;
  jdText: string;
  role: string;
  retiredClaims?: readonly RetiredClaim[];
  claims?: ClaimsRegistry | null;
  company?: string;
  document?: JobDocument | null;
}): { sections: JobSections; flaggedLines: string[] } {
  const flags: string[] = [];
  const fold = (s: string) => s.toLowerCase().replace(/^\s*[•\-*]\s+/, "").replace(/[^\p{L}\d+#%£$]+/gu, " ").trim();
  const masterLines = new Set(input.masterCv.split(/\r?\n/).map(fold).filter(Boolean));
  // Word for word in the main CV: the user's own statement, whatever a tool list says.
  const inMaster = (line: string) => masterLines.has(fold(line)) || (fold(line).length > 40 && fold(input.masterCv).includes(fold(line)));
  const retired = input.retiredClaims ?? [];
  // Our own rewording of a true line can fail the checks below. The user's line, word for word, goes in its place.
  const profile = normalizeStructuredProfile(null);
  // "I am applying for the X role at Y": the job's own names are known, nothing else is.
  const known = input.masterCv + "\n" + input.role + "\n" + (input.company ?? "");
  const untraced = (line: string) => sentencesOf(line).map((s) => s.replace(/^[•\-*]\s+/, "").trim())
    .filter((s) => s.length >= 8 && !inMaster(s)).filter((s) => {
      const traced = traceSentence(s, profile, known);
      return !traced.traced && (traced.reason.startsWith("unknown proper noun") || traced.reason.startsWith("unknown number"));
    });
  const masterRoles = parseMasterExperience(input.masterCv);
  const usedAtWork = (skill: string) => masterRoles.some((role) => role.bullets.some((b) => namesRequirement(b.text, skill)));
  const sameRole = (header: string) => masterRoles.filter((role) => {
    const one = roleNames(header), two = roleNames(role.header);
    return fold(one.title) === fold(two.title) && fold(one.employer) === fold(two.employer);
  });
  /** The user's own bullets for the job a printed role stands for. None when it is not plain which job that is. */
  const ownBullets = (header: string) => { const from = sameRole(header); return from.length === 1 ? from[0].bullets.flatMap((b) => wholeLine(b.text, input.masterCv) ?? []) : []; };
  /** A figure, or being in charge, has to come from that same job or project. */
  const stray = (line: string, source: string) => !inMaster(line) && strayClaim(line, source);
  const roleText = (header: string) => sameRole(header).map((role) => [role.header, ...role.bullets.map((b) => b.text)].join("\n")).join("\n");
  /** Two jobs can print the same words. Each one is put right from its own job, never from the other. */
  const ownWork = (work: string, doubt: (line: string) => boolean) => {
    const lines = work.split("\n"), put = new Map<number, string | null>();
    let at = 0;
    for (const role of parseWorkSection(work)) {
      const printed = new Set(role.bullets.map((b) => fold(b.text)));
      for (const { text: line } of role.bullets) {
        const index = lines.findIndex((raw, i) => i >= at && fold(raw) === fold(line));
        if (index < 0) continue;
        at = index + 1;
        const own = !inMaster(line) && (doubt(line) || stray(line, roleText(role.header))) ? ownLine(line, ownBullets(role.header)) : null;
        if (!own) continue;
        put.set(index, printed.has(fold(own)) ? null : own); // Never printed twice.
        printed.add(fold(own));
      }
    }
    return lines.flatMap((raw, i) => !put.has(i) ? [raw] : put.get(i) === null ? [] : [(/^\s*[•\-*▪–]\s*/.exec(raw)?.[0] ?? "") + put.get(i)]).join("\n");
  };
  const doubt = (line: string) => untraced(line).length > 0;
  const projectText = (project: { name: string; tech?: string; originalBullets: string[] }) => [project.name, project.tech ?? "", ...project.originalBullets].join("\n");
  const given: JobSections = { ...input.sections, experience: ownWork(input.sections.experience, doubt),
    projects: Object.fromEntries(Object.entries(input.sections.projects).map(([id, bullets]) => [id, bullets.reduce((lines, line) => {
      const project = input.document?.profile.projects[Number(id)];
      const own = !inMaster(line) && (doubt(line) || (project && stray(line, projectText(project)))) ? ownLine(line, project?.originalBullets ?? []) : null;
      return own ? swapLine(lines, line, own) : lines;
    }, bullets)])) };
  const gate = honestyGate({
    sections: asSections(given),
    masterCv: input.masterCv,
    retiredClaims: retired,
  });
  for (const line of gate.blocked) pushFlag(flags, line);

  const guarded = guardFacts(
    { summary: gate.sections.summary, skills: gate.sections.skills },
    input.masterCv,
    input.jdText,
    { confirmedTools: input.claims?.skills.filter(s => s.confirmed && s.level !== "learning").map(s => s.name) },
  );
  const sections: JobSections = finishEvidence({
    ...gate.sections,
    summary: typeof guarded.summary === "string" ? guarded.summary : gate.sections.summary,
    skills: typeof guarded.skills === "string" ? guarded.skills : gate.sections.skills,
  }, input.masterCv, input.claims ?? null, input.jdText, input.role);
  sections.coverLetter = finishLetter(sections.coverLetter);
  for (const tool of guarded.report.droppedTools) pushFlag(flags, tool);
  for (const phrase of guarded.report.liftedPhrases) pushFlag(flags, phrase);

  const keywords = parseJdKeywords(input.jdText);
  const analysis = {
    role_title: input.role,
    required_skills: keywords.required,
    nice_to_have_skills: keywords.preferred,
    top_15_ats_keywords: [...keywords.required, ...keywords.preferred, ...keywords.general].slice(0, 15),
    key_responsibilities: [] as string[],
  };
  const evidence = buildEvidenceMap(analysis, input.masterCv, null, input.claims ?? null);
  const skillIssues = (): { line: string | null; text: string }[] => {
    const claims = checkClaims(
      [{ where: "cv", text: [sections.summary, sections.skills, sections.experience, Object.values(sections.projects).flat().join("\n")].filter(Boolean).join("\n"), experience: sections.experience, skills: sections.skills }],
      input.claims ?? null,
      [input.masterCv],
      graftRules(evidence),
    );
    const jobLines = parseWorkSection(sections.experience).flatMap((role) => role.bullets.map((b) => ({ line: b.text, own: ownLine(b.text, ownBullets(role.header)) })));
    const mainCv = fold(input.masterCv);
    return claims.skillViolations.flatMap((violation): { line: string | null; text: string }[] => {
      const names = (line: string) => skillMentioned(line, violation.skill) || namesRequirement(line, violation.skill);
      if (violation.rule === "project_in_experience") {
        // The claims check quotes only the first line that names the skill. Look at every
        // one: a true line passes, and must not hide a line the main CV does not say.
        const naming = jobLines.filter(({ line }) => names(line));
        // Reworded, and the user's own line says the same skill: still true.
        if (naming.length) return naming.filter(({ line, own }) => !inMaster(line) && !namesRequirement(own ?? "", violation.skill)).map(({ line }) => ({ line, text: `${violation.skill} is not in your main CV as work: "${line}"` }));
      }
      // Where a skill stands in the list is our choice. A level the user never confirmed is only our guess,
      // so it does not outweigh what their own CV says: the same sentence, or that skill used at work.
      if (!violation.confirmed) {
        if (violation.rule === "project_lead_tool") return [];
        const said = fold(/"(.*?)(?:…|\.\.\.)?"$/.exec(violation.claim ?? "")?.[1] ?? "");
        if (violation.rule === "project_as_competency" && ((said.length > 20 && mainCv.includes(said)) || usedAtWork(violation.skill))) return [];
      }
      return [{ line: null, text: violation.claim || violation.skill }];
    });
  };
  /** A summary or letter that sells a skill as work experience, when the main CV only has it elsewhere. */
  const soldAsWork = () => (input.claims?.skills ?? []).filter((skill) => skill.level === "project" && !usedAtWork(skill.name)).flatMap((skill) =>
    [...sentencesOf(sections.summary), ...sentencesOf(sections.coverLetter)]
      .filter((sentence) => /\b(?:years?|production|commercial(?:ly)?|professional(?:ly)?|at work|in industry)\b/i.test(sentence) && !/\b(?:personal|side|class|university|portfolio) (?:project|work)\b|\bnot (?:in|at|used)\b/i.test(sentence) && namesRequirement(sentence, skill.name) && !inMaster(sentence))
      .map((sentence) => `${skill.name} is not in your main CV as work: "${sentence}"`));
  const doubtful = new Set(skillIssues().flatMap((issue) => issue.line ?? []));
  sections.experience = ownWork(sections.experience, (line) => doubtful.has(line));
  for (const issue of skillIssues()) pushFlag(flags, issue.text);
  for (const text of soldAsWork()) pushFlag(flags, text);
  // The letter's own opening and close name the role and the employer: "Palantir" there is never a skill the user claims.
  const frame = new Set(letterFrame(input.role, input.company ?? ""));
  const letterClaims = sentencesOf(sections.coverLetter).filter((sentence) => !frame.has(sentence.trim()));
  // The summary is all about the user. In a letter, only what they say they did or have done for years.
  const IN_LETTER = /\bI(?:'ve|’ve| have)?(?: also| then| successfully| personally)? (?:led|managed|headed|mentored|coached|supervised|directed)\b/;
  const claimsOf = (sentence: string, letter: boolean) => {
    if (inMaster(sentence)) return;
    const years = letter && (!/\b(?:I|my)\b/.test(sentence) || !/\bexperience\b|\b(?:build|built|work|develop|engineer)/i.test(sentence)) ? null
      : wrongYears(sentence, input.masterCv, masterRoles.map((role) => role.header));
    if (years !== null) pushFlag(flags, `Your main CV does not show ${years} years: "${sentence}"`);
    else if (inCharge(letter ? IN_LETTER.exec(sentence)?.[0] ?? "" : sentence, input.masterCv)) pushFlag(flags, `Not in your main CV: "${sentence}"`);
  };
  for (const sentence of sentencesOf(sections.summary)) claimsOf(sentence, false);
  for (const sentence of letterClaims) claimsOf(sentence, true);
  // What could not be put right from the job's or project's own lines waits for the user.
  for (const role of parseWorkSection(sections.experience)) for (const { text: line } of role.bullets)
    if (sameRole(role.header).length && !flags.some((flag) => flag.includes(line)) && stray(line, roleText(role.header))) pushFlag(flags, `Not in your main CV for this job: "${line}"`);
  for (const [id, bullets] of Object.entries(sections.projects)) {
    const project = input.document?.profile.projects[Number(id)];
    for (const line of project?.originalBullets.length ? bullets : []) if (!flags.some((flag) => flag.includes(line)) && stray(line, projectText(project!))) pushFlag(flags, `Not in your main CV for this project: "${line}"`);
  }

  const terms = jdCopyTerms(analysis, evidence, [input.masterCv]);
  for (const sentence of sentencesOf(sections.summary)) {
    if (jdCopyHits(sentence, "summary", terms).length > 0) pushFlag(flags, sentence);
  }
  for (const sentence of letterClaims) {
    if (jdCopyHits(sentence, "coverLetter", terms).length > 0) pushFlag(flags, sentence);
  }

  for (const line of [...sentencesOf(sections.summary), ...sentencesOf(sections.experience), ...Object.values(sections.projects).flat(), ...letterClaims])
    for (const sentence of untraced(line)) pushFlag(flags, sentence);

  // The never-say list also runs inside the honesty gate. A phrase it could
  // not remove (no safe replacement, still present) is a flag, not a silent pass.
  if (retired.length > 0) {
    const left = findRetired(
      [sections.summary, sections.skills, sections.experience, Object.values(sections.projects).flat().join("\n"), sections.coverLetter].join("\n"),
      retired,
    );
    for (const phrase of left) pushFlag(flags, phrase);
  }

  // The finished document against the main CV: titles, dates, employers, degrees and
  // certificates, and every bullet under its own project or job.
  if (input.document) {
    const { profile: printed } = input.document;
    const facts = compareDocumentFacts(input.masterCv, printed, {
      experience: sections.experience, summary: sections.summary, skills: sections.skills, projects: sections.projects,
      coverLetter: sections.coverLetter, education: printed.education, certifications: printed.certifications,
    });
    for (const issue of facts.issues) pushFlag(flags, (issue.confirm ? "" : FIX_FIRST) + (issue.source ? `${issue.line} (your main CV says: ${issue.source.split("\n")[0]})` : `${issue.line} (not in your main CV)`));
    for (const stray of misplacedBullets(input.masterCv, printed.projects.map((p) => p.name), printedBullets(printed.projects, sections.projects), sections.experience))
      pushFlag(flags, `${FIX_FIRST}Under ${stray.printedUnder}, but it is about ${stray.belongsTo}: ${stray.bullet}`);
  }

  return { sections, flaggedLines: flags };
}

function asPdfBytes(value: Uint8Array | ArrayBuffer): Uint8Array {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

function cvPayload(sections: JobSections, name: string, doc: JobDocument | null | undefined) {
  return {
    summary: sections.summary,
    skills: sections.skills,
    experience: sections.experience,
    projects: sections.projects,
    projectsMeta: doc?.profile.projects ?? [],
    profile: doc ? { ...doc.profile, name: doc.profile.name.trim() || name } : { name },
    sectionOrder: doc?.sectionOrder,
    targetPages: doc?.targetPages ?? 2,
    formatStyle: doc?.formatStyle,
  };
}

function attachPdfs(sections: JobSections, name: string, company: string, doc?: JobDocument | null): JobCvFiles {
  const names = jobCvFilenames(name, company);
  const cvPdf = asPdfBytes(buildCvPdfWithPages(cvPayload(sections, name, doc)).bytes);
  const letterPdf = asPdfBytes(buildCoverLetterPdf(sections.coverLetter));
  return { cvName: names.cv, letterName: names.letter, cvPdf, letterPdf };
}

/** Each bullet under its own project, projects in the advert's order, and no page too many. */
function layOut(sections: JobSections, input: PerJobCvInput): { sections: JobSections; document: JobDocument | null | undefined } {
  if (!input.document) return { sections, document: input.document };
  const names = input.document.profile.projects.map((p) => p.name);
  const ordered = orderJobProjects(input.document, placeBullets(input.masterCv, names, sections.projects), input.jdText);
  const terms = parseJdKeywords(input.jdText);
  const fitted = fitToRealPages({ ...sections, projects: ordered.projects }, ordered.document.profile,
    { keywords: [...terms.required, ...terms.preferred, ...terms.general].slice(0, 15), required: terms.required },
    ordered.document.targetPages, (s) => buildCvPdfWithPages(cvPayload(s as JobSections, input.candidateName, ordered.document)).pages);
  return { sections: fitted.sections as JobSections, document: ordered.document };
}

/** Drop the lines the user already checked. A line to fix is never dropped. */
export function withoutChecked(result: PerJobCvResult, right: ReadonlySet<string>): PerJobCvResult {
  if (result.outcome !== "needs_check") return result;
  const flaggedLines = result.flaggedLines.filter((line) => mustFix(line) || !right.has(line));
  return flaggedLines.length ? { ...result, flaggedLines } : { ...result, outcome: "ready", message: "Tailored CV attached", flaggedLines: [] };
}

export async function preparePerJobCv(input: PerJobCvInput): Promise<PerJobCvResult> {
  const path = chooseTailorPath(input.budget);
  if (path === "wait") {
    return {
      outcome: "wait",
      message: WAITING_FOR_FREE_CVS,
      source: null,
      flaggedLines: [],
      sections: null,
      files: null,
    };
  }

  let source: "pipeline" | "smart" = path === "pipeline" && input.runPipeline ? "pipeline" : "smart";
  let draft: JobSections;
  let companyName = input.company;
  if (source === "pipeline" && input.runPipeline) {
    try {
      const written = await input.runPipeline({
        masterCv: input.masterCv,
        jdText: input.jdText,
        company: input.company,
        role: input.role,
      });
      draft = asSections(written);
      companyName = written.companyName || input.company;
    } catch {
      source = "smart";
      draft = smartSections(input);
    }
  } else {
    source = "smart";
    draft = smartSections(input);
  }

  const placed = layOut(draft, input);
  const reviewed = reviewJobCv({
    sections: placed.sections,
    masterCv: input.masterCv,
    jdText: input.jdText,
    role: input.role,
    company: companyName,
    retiredClaims: input.retiredClaims,
    claims: input.claims ?? null,
    document: placed.document,
  });
  // A CV that nobody can answer is never sent.
  if (input.document === null) reviewed.flaggedLines.unshift(FIX_FIRST + "Your details are not saved yet. Check them on My CV.");
  if (placed.document) {
    const problems = checkContact(placed.document.profile);
    if (problems.length) reviewed.flaggedLines.unshift(FIX_FIRST + contactBlockMessage(problems));
  }
  if (!reviewed.sections.experience.trim() && showsAJob(input.masterCv)) reviewed.flaggedLines.unshift(FIX_FIRST + "We could not find your jobs in your main CV. Put them under the heading Experience on My CV.");
  if (!reviewed.sections.coverLetter.trim()) reviewed.flaggedLines.unshift(FIX_FIRST + "We found no line in your main CV that we can use in a cover letter. Say what you did in each job on My CV.");
  const files = attachPdfs(reviewed.sections, input.candidateName, companyName, placed.document);
  if (reviewed.flaggedLines.length > 0) {
    return {
      outcome: "needs_check",
      companyName,
      message: NEEDS_YOUR_CHECK,
      source,
      flaggedLines: reviewed.flaggedLines,
      sections: reviewed.sections,
      files,
    };
  }
  return {
    outcome: "ready",
    companyName,
    message: "Tailored CV attached",
    source,
    flaggedLines: [],
    sections: reviewed.sections,
    files,
  };
}

/** The daily cap /app enforces. Re-exported so the queue and the tests share one number. */
export const AGENT_DAILY_TAILOR_LIMIT = DAILY_TAILOR_LIMIT;
