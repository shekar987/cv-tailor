import { workplaceReferences } from "./letterReady.ts";
import { generatedText } from "./generatedText.ts";
import { splitSentences } from "./speechText.ts";
import { bestWork, letterPoints } from "./letterPoints.ts";
import { canTell, foldLine, projectName, readForLetter, type LetterSource, type Told } from "./letterSource.ts";
//
// A free, deterministic cover letter builder that uses only the user's own
// CV evidence. No AI call. No credit spent.
//
// Every sentence in the output is tagged with its source (template, evidence,
// advert, user_provided, rtw) so the caller can verify that nothing was invented.

// ── Types ─────────────────────────────────────────────────────────────────────

export type EvidenceSource = {
  id: string;        // e.g. "R1.1"
  bulletText: string; // verbatim bullet text from the master CV
  roleTitle: string;  // from the role header, e.g. "Full Stack Engineer"
  employer: string;   // from the role header, e.g. "Acme Corp"
};

export type SentenceRecord = {
  text: string;
  kind: "advert" | "template" | "evidence" | "user_provided" | "rtw";
  evidenceId?: string;
};

export type LetterFromEvidenceInput = {
  profileName: string;
  roleTitle: string;      // role being applied for
  companyName: string;    // company being applied to
  evidence: EvidenceSource[];  // 2-3 items, pre-sourced from the master CV
  cvText: string;         // full master CV text — used for invention check
  jobDescription?: string;
  selected?: string[];
  whyCompany?: string | null;
  rtwStatement?: string | null;
  template?: "corporate" | "founder";
};

export type LetterFromEvidenceResult = {
  letter: string;
  sentences: SentenceRecord[];
  rejectedIds: string[];  // evidence IDs whose bullet text failed the CV check
};

// ── Constants ─────────────────────────────────────────────────────────────────

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "in", "of", "to", "at", "for", "with",
  "from", "by", "on", "is", "it", "was", "i", "we", "our", "my", "be",
  "been", "have", "had", "has", "that", "this", "are", "were", "do", "did",
  "if", "but", "not", "so", "up", "out", "about", "than", "after", "before",
]);

// ── bulletInCv ────────────────────────────────────────────────────────────────

/**
 * Returns true if ≥60% of the content words (length > 2, not in STOPWORDS)
 * of `bulletText` appear in `cvText` (case-insensitive).
 * Returns true for very short bullets (< 2 content words) — too short to validate.
 */
export function bulletInCv(bulletText: string, cvText: string): boolean {
  const cvLower = cvText.toLowerCase();

  const contentWords = bulletText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));

  if (contentWords.length < 2) return true;

  let matches = 0;
  for (const word of contentWords) {
    if (cvLower.includes(word)) matches++;
  }

  return matches / contentWords.length >= 0.6;
}

// ── roleNames ─────────────────────────────────────────────────────────────────

export const JOB_TITLE = /\b(?:engineer|developer|programmer|architect|analyst|manager|consultant|designer|specialist|officer|lead|intern|scientist|assistant|administrator|associate|director|technician|tester|trainee|apprentice|founder)\b/i;
const TRAILING_DATES = /[,(]?\s*(?:(?:[A-Z][a-z]{2,8}\.?|\d{1,2}\/)\s*)?(?:19|20)\d\d\s*(?:[–—-]|to)\s*(?:present|current|now|(?:(?:[A-Z][a-z]{2,8}\.?|\d{1,2}\/)\s*)?(?:19|20)\d\d)\)?$/i;
// "2020 – 2024 Engineer, Pine Dock": a CV with its dates on the left.
const LEADING_DATES = /^\(?(?:(?:[A-Z][a-z]{2,8}\.?|\d{1,2}\/)\s*)?(?:19|20)\d\d\s*(?:[–—-]|to)\s*(?:present|current|now|(?:(?:[A-Z][a-z]{2,8}\.?|\d{1,2}\/)\s*)?(?:19|20)\d\d)\b\)?[\s|,:–—-]*/i;
const DATE_PART = /\b(?:19|20)\d\d\b|\bpresent\b/i;

/**
 * The title and employer in a CV role header, in either order. The employer
 * is empty when the header does not make it clear: a letter then leaves it
 * out, and never says "At ,".
 */
export function roleNames(header: string): { title: string; employer: string } {
  const parts = header.replace(/\*\*/g, "").trim().replace(LEADING_DATES, "").replace(TRAILING_DATES, "").replace(/[\s|—–-]+$/, "").split(/\s*[|\t]\s*|\s+[—–-]\s+/)
    .map((p) => p.trim()).filter((p) => p && !DATE_PART.test(p));
  const titles = parts.filter((p) => JOB_TITLE.test(p));
  if (titles.length !== 1) return { title: parts[0] ?? "", employer: "" };
  // "Brane Group, Hyderabad": a letter names the employer, not its town.
  const employer = (parts.find((p) => p !== titles[0]) ?? "").replace(/,(?!\s*(?:inc|ltd|llc|llp|plc|co)\b)[^,]+$/i, "");
  return { title: titles[0], employer };
}

// ── bulletToFirstPerson ───────────────────────────────────────────────────────

/**
 * Converts a bullet text to a first-person sentence.
 * "• Built REST APIs serving 50,000 users" → "I built REST APIs serving 50,000 users."
 */
export function bulletToFirstPerson(bulletText: string): string {
  // Strip bullet glyphs and leading whitespace
  let text = bulletText.replace(/^\s*[•\-*]\s+/, "").trim();

  // Lowercase first character
  if (text.length > 0) {
    text = text[0].toLowerCase() + text.slice(1);
  }

  // Prepend "I "
  text = `I ${text}`;

  // Ensure it ends with a period
  if (!text.endsWith(".")) {
    text = `${text}.`;
  }

  return text;
}

const CLOSING = ["I would be glad to talk any of this through.", "Thank you for considering my application."] as const;
const applying = (role: string, company: string) => `I am applying for the ${sayRole(role)} role${company ? " at " + company.trim() : ""}`.replace(/[^.!?]$/, "$&.");
/** The app's own sentences for this job, word for word. They say nothing about the applicant, so the fact checks pass over these and nothing else. */
export const letterFrame = (role: string, company: string): string[] => [applying(role, company), ...CLOSING];

const filler = /\b(?:I am drawn to|contribute to your team|Agile\s*\/\s*Scrum teams)\b/i;

const resultVerbs: Record<string, string> = {
  reducing: "reduced",
  saving: "saved",
  increasing: "increased",
  cutting: "cut",
  improving: "improved",
  lowering: "lowered",
  eliminating: "eliminated",
  halving: "halved",
  shortening: "shortened",
};
function story(bullet: string) {
  const [opening, ...others] = splitSentences(bullet);
  if (!opening) return [];
  // "... with the U.S. team" is one sentence.
  const abbreviated = /(?:\b[A-Z]|\b(?:e\.g|i\.e|etc|vs|inc|ltd|approx|no|incl))\.$/i.test(opening) && others.length > 0;
  const [first, second] = abbreviated ? [`${opening} ${others[0]}`, others[1]] : [opening, others[0]];
  const action = (text: string) =>
    /^(?:I|We|This|The|It|My|Our)\b/.test(text)
      ? text.replace(/([^.?!])$/, "$1.")
      : bulletToFirstPerson(text);
  const resultFirst = first.match(
    /^(?:I )?((?:cut|reduced|improved|lowered|increased|saved) .+?\d.*?) by (\w+ing) (.+)$/i,
  );
  const actions: Record<string, string> = {
    indexing: "indexed",
    automating: "automated",
    building: "built",
    adding: "added",
    rewriting: "rewrote",
    removing: "removed",
    caching: "cached",
    creating: "created",
    replacing: "replaced",
    introducing: "introduced",
    optimising: "optimised",
  };
  if (resultFirst && Object.hasOwn(actions, resultFirst[2])) {
    const [, result, verb, object] = resultFirst;
    return [
      action(actions[verb] + " " + object),
      action("This " + result[0].toLowerCase() + result.slice(1)),
    ];
  }
  const pair = first.match(/^(.+), (\w+ing) (.+)$/);
  if (pair && Object.hasOwn(resultVerbs, pair[2])) {
    return [action(pair[1]), action("This " + resultVerbs[pair[2]] + " " + pair[3])];
  }
  return second && (/^(?:This|It|I) [a-z]/.test(second) || canTell(second.replace(/[.!?]+$/, ""))) ? [action(first), action(second)] : [action(first)];
}

type Paragraph = { id: string; employer: string; opens: string; lines: string[] };

/** The chosen work, told in the applicant's own words. */
function chosenWork(input: LetterFromEvidenceInput, evidence: EvidenceSource[], source: LetterSource): Paragraph[] {
  const jd = (input.jobDescription ?? "").slice(0, 30_000);
  const allowed = evidence.map((e) => ({ id: e.id, said: foldLine(e.bulletText.trim()) })).filter((e) => e.said);
  const selected = input.selected?.map((name) => projectName(name).toLowerCase());
  const work = source.work.flatMap((told): Told[] => {
    const text = told.text.replace(/^I (?=[a-z])/, "").replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/[\s.;:,!]+$/, "");
    // Cut off at a comma or a bracket, the line is not whole.
    if (filler.test(text) || /[,&(/–-]\s*$/.test(told.text)) return [];
    if (!told.paid) return (!selected || selected.includes(told.place.toLowerCase())) && canTell(text.split(/;\s/)[0]) ? [{ ...told, text: text.split(/;\s/)[0] }] : [];
    const parts = text.split(/;\s+/), stop = parts.findIndex((part) => !canTell(splitSentences(part)[0] ?? "")); // "...; was let go" is not told
    // Only lines the finished CV keeps. A wrapped line begins with what the CV reader saw of it.
    const said = foldLine(told.text), match = allowed.find((e) => said === e.said || said.startsWith(e.said + " "));
    return match && stop !== 0 ? [{ ...told, id: match.id, text: (stop === -1 ? parts : parts.slice(0, stop)).join("; ") }] : [];
  });
  const points = letterPoints(jd, work, input.roleTitle);
  return (points.length < 2 ? bestWork(jd, work, input.roleTitle) : points).map(({ id, employer, opens, text }) => ({ id, employer, opens, lines: story(text) }));
}

const TOWN = "(?:london|uk|united kingdom|england|remote|hybrid|manchester|bristol|edinburgh|glasgow|leeds|birmingham|cambridge|oxford|on-?site)";
/** The advert's job title as a person would say it: no loose dash before a bracket, no town at the end. */
export function sayRole(title: string): string {
  return title.replace(/\s*[-–—|]\s*\(/, " (")
    .replace(new RegExp(`\\s*(?:\\(|[-–—|,]\\s*)${TOWN}(?:\\s*[/,&-]?\\s*${TOWN})*\\s*\\)?\\s*$`, "i"), "")
    .replace(/\s*\((?:m\/f\/\w+|f\/m\/\w+|all genders)\)/i, "").trim() || title;
}

// ── buildLetterFromEvidence ───────────────────────────────────────────────────

/**
 * Builds a cover letter from the user's own CV evidence only.
 * Every sentence is tagged with its source kind.
 * Evidence bullets that fail the CV check are added to rejectedIds and skipped.
 */
export function buildLetterFromEvidence(input: LetterFromEvidenceInput): LetterFromEvidenceResult {
  const {
    profileName,
    roleTitle,
    companyName,
    evidence,
    cvText,
    whyCompany,
    rtwStatement,
    template = "corporate",
  } = input;

  const rejectedIds: string[] = [];
  const validEvidence: EvidenceSource[] = [];

  // Step 1: check each evidence bullet against the CV
  for (const ev of evidence) {
    if (bulletInCv(ev.bulletText, cvText)) {
      validEvidence.push(ev);
    } else {
      rejectedIds.push(ev.id);
    }
  }

  const sentences: SentenceRecord[] = [];
  const paragraphs: string[] = [];

  if (template === "founder") {
    // ── Founder template: concise, 4-6 non-empty lines ─────────────────────

    // Salutation
    const dearLine = `Dear ${companyName || "recruitment"} team,`;
    sentences.push({ text: dearLine, kind: "template" });
    paragraphs.push(dearLine);

    // Application line
    const applyLine = `I am applying for the ${roleTitle} role.`;
    sentences.push({ text: applyLine, kind: "template" });
    paragraphs.push(applyLine);

    // Up to 2 evidence bullets
    for (const ev of validEvidence.slice(0, 2)) {
      const sent = bulletToFirstPerson(ev.bulletText);
      sentences.push({ text: sent, kind: "evidence", evidenceId: ev.id });
      paragraphs.push(sent);
    }

    // RTW if provided
    if (rtwStatement && rtwStatement.trim()) {
      sentences.push({ text: rtwStatement, kind: "rtw" });
      paragraphs.push(rtwStatement);
    }

    // Sign-off
    const regards = "Kind regards,";
    const name = profileName;
    sentences.push({ text: regards, kind: "template" });
    sentences.push({ text: name, kind: "template" });
    paragraphs.push(`${regards}\n${name}`);
  } else {
    // ── Corporate template ─────────────────────────────────────────────────

    // Salutation
    const dearLine = `Dear ${companyName || "recruitment"} team,`;
    sentences.push({ text: dearLine, kind: "template" });
    paragraphs.push(dearLine);

    // Opening: the role and the applicant's years. The employer's own slogan is
    // never said back to it: two outside reviewers named it the worst line, 28 Dec.
    const applyLine = input.jobDescription === undefined ? `I am applying for the ${roleTitle} role${companyName ? " at " + companyName : ""}.` : applying(roleTitle, companyName);
    sentences.push({ text: applyLine, kind: "template" });
    paragraphs.push(applyLine);

    if (input.jobDescription !== undefined) {
      const source = readForLetter(cvText);
      const work = chosenWork(input, validEvidence, source);
      const { years } = source;
      const told = new Set<string>();
      // A letter with none of the applicant's work in it is not a letter.
      if (!work.length) return { letter: "", sentences: [], rejectedIds };
      if (years) {
        // "I have 2 years of ... at Brane Group, where I delivered ..." opens better than the years alone.
        const there = years.employer ? work.findIndex((w) => w.employer === years.employer && /^I /.test(w.lines[0])) : -1;
        const first = there === -1 ? undefined : work.splice(there, 1)[0];
        const said = first ? [`I have ${years.text}, where ${first.lines[0]}`, ...first.lines.slice(1)] : [`I have ${years.text}.`];
        sentences.push(...said.map((text) => ({ text, kind: "evidence" as const, evidenceId: first?.id ?? "summary" })));
        paragraphs[paragraphs.length - 1] += " " + said.join(" ");
        if (first && said.some(line => line.includes(first.employer))) told.add(first.employer);
      }
      for (const { id, employer, opens: at, lines } of work) {
        // The workplace is not named twice in one sentence, nor said in full twice.
        const twice = !!employer && lines[0].includes(employer);
        let opens = !twice ? at : at.startsWith("On my ") ? at.replace(/ \([^)]*\), $/, ", ") : "";
        // A second example names the placement again, in fewer words. It stays true when the first one is
        // cut, or when another job stands between them. "On the same placement" did not.
        if (employer && told.has(employer)) opens = opens.replace(/^At /, "Also at ")
          .replace(/^On my .*?\b(placement|internship|apprenticeship|secondment)\b[^(]*\((.+)\), $/, "On my $1 at $2, ");
        const said = [(/^I /.test(lines[0]) ? opens : "") + lines[0], ...lines.slice(1)];
        sentences.push(...said.map((text) => ({ text, kind: "evidence" as const, evidenceId: id })));
        if (employer && said.some(line => line.includes(employer))) told.add(employer);
        paragraphs.push(said.join(" "));
      }
    } else if (validEvidence.length > 0) {
      const evidenceLines: string[] = [];
      let lastEmployer = "";
      for (const ev of validEvidence.slice(0, 3)) {
        const own = bulletToFirstPerson(ev.bulletText);
        // The employer is named once, and only when the CV makes it clear.
        const sent = ev.employer && ev.employer !== lastEmployer ? `At ${ev.employer}, ${own}` : own;
        lastEmployer = ev.employer;
        sentences.push({ text: sent, kind: "evidence", evidenceId: ev.id });
        evidenceLines.push(sent);
      }
      paragraphs.push(evidenceLines.join(" "));
    }

    // Optional whyCompany paragraph
    if (input.jobDescription === undefined && whyCompany && whyCompany.trim()) {
      sentences.push({ text: whyCompany.trim(), kind: "user_provided" });
      paragraphs.push(whyCompany.trim());
    }

    // Optional RTW statement
    if (rtwStatement && rtwStatement.trim()) {
      sentences.push({ text: rtwStatement, kind: "rtw" });
      paragraphs.push(rtwStatement);
    }

    // Closing paragraph
    sentences.push(...CLOSING.map((text) => ({ text, kind: "template" as const })));
    paragraphs.push(CLOSING.join(" "));

    // Sign-off
    const regards = "Kind regards,";
    const name = profileName;
    sentences.push({ text: regards, kind: "template" });
    sentences.push({ text: name, kind: "template" });
    paragraphs.push(`${regards}\n${name}`);
  }

  const clean = (text: string) => generatedText(text, cvText);
  const letter = workplaceReferences(paragraphs.map(clean).filter(Boolean).join("\n\n"));

  return {
    letter,
    sentences: sentences.map((s) => ({ ...s, text: clean(s.text) })).filter((s) => s.text),
    rejectedIds,
  };
}

// The support checker may shorten or correct a sentence, but cannot import
// a new method or tool just because it appeared in the job description.
export function safeLetterEdit(edit: string, cv: string, original: string) {
  const tokens = (text: string) => text.toLowerCase().match(/[a-z0-9][a-z0-9+#.-]*/g)?.map(t => t.replace(/\.+$/, "")) ?? [];
  const allowed = new Set([...tokens(cv), ...tokens(original), ...STOPWORDS]);
  return !filler.test(edit) && tokens(edit).every(t => allowed.has(t));
}
