import { generatedText } from "./generatedText.ts";
import { dutyScore, mainDuties } from "./dutyRank.ts";
import { splitSentences } from "./speechText.ts";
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
const DATE_PART = /\b(?:19|20)\d\d\b|\bpresent\b/i;

/**
 * The title and employer in a CV role header, in either order. The employer
 * is empty when the header does not make it clear: a letter then leaves it
 * out, and never says "At ,".
 */
export function roleNames(header: string): { title: string; employer: string } {
  const parts = header.replace(/\*\*/g, "").trim().replace(TRAILING_DATES, "").replace(/[\s|—–-]+$/, "").split(/\s*[|\t]\s*|\s+[—–-]\s+/)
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

// The app's own sentences and the advert's own words: never a claim about the
// applicant, so the fact check does not ask the user to confirm them.
export const LETTER_FRAME: readonly RegExp[] = [
  /^I am applying for the [^.]{2,120} role(?: at [^.]{1,80})?\.?$/,
  /^Your advert (?:says your mission is|describes) /,
  /^I would welcome the opportunity to discuss my application further\.?$/,
];

const filler = /\b(?:I am drawn to|contribute to your team|Agile\s*\/\s*Scrum teams)\b/i;

// Only use direct descriptions of the employer's work. Do not turn a list
// of requirements or a technology stack into a claim about the applicant.
function companyLine(jd: string, company: string) {
  // The advert's own mission or description, reported as the advert's words.
  const puffery = /\b(?:we|us|you|using|must|skills?|experience|hiring|looking|seeking|leader|leading|best|only|united|passionate|committed|excited|opportunit\w*|employer|everyone wins)\b|[.:;!?<>|]|https?/i;
  const facts = jd.split(/\r?\n/).flatMap(splitSentences).map((x) => x.trim().replace(/\.$/, ""));
  for (const fact of facts) {
    const mission = fact.match(/^(?:our mission is|(?:at [^,]+, )our mission is|we(?:['’]re| are) on a mission) (to .{12,140})$/i);
    if (mission && !puffery.test(mission[1]) && !/\bour\b/i.test(mission[1]))
      return "Your advert says your mission is " + mission[1] + ".";
  }
  for (const fact of facts) {
    if (!company || !fact.toLowerCase().startsWith(company.toLowerCase() + " is ")) continue;
    const what = fact.slice(company.length + 4);
    if (/^(?:an?|the) .{12,140}$/i.test(what) && !puffery.test(what) && !/\bour\b/i.test(what))
      return "Your advert describes " + company + " as " + what + ".";
  }
  for (const sentence of jd.split(/\r?\n/).flatMap(splitSentences)) {
    const named = company && sentence.toLowerCase().startsWith(company.toLowerCase() + " ");
    const rest = named ? sentence.slice(company.length + 1) : sentence.replace(/^We /i, "");
    if (
      (!named && rest === sentence) ||
      rest.length > 145 ||
      !/^(?:build|make|deliver|run|help|connect|provide|serve|develop|operate|support|create|design)s? /i.test(
        rest,
      )
    )
      continue;
    if (
      !/^[a-z ,’'-]+\.?$/.test(rest) ||
      /\b(?:using|with|our|we|you|must|skills?|experience|agile|scrum|kanban|software engineers?|hiring|looking|seeking)\b/i.test(
        rest,
      )
    )
      continue;
    return (named ? sentence : "You " + rest).replace(/\.?$/, ".");
  }
  return "";
}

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
  const [first, second] = splitSentences(bullet);
  if (!first) return [];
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
  return second ? [action(first), action(second)] : [action(first)];
}

const BULLET = /^\s*[-*•▪◦–]\s+/;
const shortName = (name: string) => name.split(/\s*(?:[:|(]|\s[—–-]\s)/)[0].replace(/\s+(?:19|20)\d\d$/, "").trim();
const shortProjectName = (name: string) => shortName(name).toLowerCase();

// Each project's own name and bullets. The name is the first plain line above
// the bullets: the technology line under it is never read as a project, and one
// project's work is never told as another's.
export function letterProjects(cv: string): { name: string; lines: string[] }[] {
  const raw = cv.split(/^\s*(?:(?:personal|selected|technical|key) )?projects:?\s*$/im)[1]
    ?.split(/^\s*(?:education|skills|experience|work experience|certifications?|interests|awards|references|languages)[: ]*$/im)[0];
  if (!raw) return [];
  const projects: { name: string; lines: string[] }[] = [];
  let heading = false;
  for (const text of raw.split(/\r?\n/)) {
    const line = text.trim();
    if (!line) continue;
    const current = projects[projects.length - 1];
    if (BULLET.test(line)) {
      heading = false;
      current?.lines.push(line.replace(BULLET, ""));
      continue;
    }
    if (heading) continue; // technology, links or dates under the name
    // A wrapped bullet carries on in lower case or ends as a sentence.
    if (current && (/^[a-z(]/.test(line) || /\.$/.test(line))) {
      const last = current.lines.length - 1;
      if (last >= 0) current.lines[last] += " " + line;
      continue;
    }
    projects.push({ name: shortName(line), lines: [] });
    heading = true;
  }
  return projects.filter((p) => p.name && p.name.length <= 40 && !p.name.includes(",") && p.lines.length > 0);
}

function groundedBody(input: LetterFromEvidenceInput, evidence: EvidenceSource[]) {
  const jd = input.jobDescription ?? "";
  const words = (s: string) =>
    (s.toLowerCase().match(/[a-z][a-z0-9+#-]{2,}/g) ?? []).filter(
      (w) =>
        !STOPWORDS.has(w) &&
        !/^(?:build|built|work|working|team|role|project|developed|using|used|will|you|your)$/.test(w),
    );
  const terms = new Set(words(jd));
  const duties = mainDuties(jd);
  const score = (s: string) => new Set(words(s).filter((w) => terms.has(w))).size;
  const ranked = evidence
    .filter((e) => e.bulletText.trim() && input.cvText.includes(e.bulletText) && !filler.test(e.bulletText))
    .map((e) => ({
      e,
      lines: story(e.bulletText),
      // What was done and what it changed reads better than a list of tools.
      score: score(e.bulletText) + Number(/\d/.test(e.bulletText)) * 2 + Number(story(e.bulletText).length > 1) * 3 + dutyScore(e.bulletText, duties),
    }))
    .sort((a, b) => b.score - a.score || b.lines.length - a.lines.length);
  const body: SentenceRecord[] = [];
  const best = ranked[0];
  if (best) {
    const { e, lines } = best;
    const next = ranked
      .slice(1)
      .find(
        (r) =>
          r.e.employer === e.employer &&
          r.e.id.split(".")[0] === e.id.split(".")[0] &&
          r.lines[0] !== lines[0],
      );
    for (const text of lines) {
      const prefix = !body.length && e.employer && /^I /.test(text) ? "At " + e.employer + ", " : "";
      body.push({ text: prefix + text, kind: "evidence", evidenceId: e.id });
    }
    if (lines.length === 1 && next)
      body.push({ text: next.lines[0], kind: "evidence", evidenceId: next.e.id });
  }
  const chosen = input.selected?.map(shortProjectName);
  const projects = letterProjects(input.cvText)
    .filter((p) => !chosen || chosen.includes(shortProjectName(p.name)))
    .flatMap((p) => p.lines.map((line) => ({ name: p.name, line, score: score(line) })))
    .filter((p) => p.score && !filler.test(p.line) && !body.some((s) => s.text.includes(p.name)))
    .sort((a, b) => b.score - a.score);
  const project = projects[0];
  if (project) {
    // One action per project sentence: a second one after a semicolon is left out.
    const line = story(project.line.split(/;\s/)[0])[0];
    body.push({ kind: "evidence", text: "In my project " + project.name + ", " + line, evidenceId: project.name });
  }
  return body;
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

    // Opening paragraph: role application
    const applyLine = `I am applying for the ${roleTitle} role${companyName ? " at " + companyName : ""}.`;
    sentences.push({ text: applyLine, kind: "template" });
    paragraphs.push(applyLine);

    // Evidence paragraph: each valid evidence bullet as a first-person sentence
    if (input.jobDescription !== undefined) {
      const fact = companyLine(input.jobDescription, companyName);
      if (fact) {
        sentences.push({ text: fact, kind: "advert" });
        paragraphs[paragraphs.length - 1] += " " + fact;
      }
      const body = groundedBody(input, validEvidence);
      sentences.push(...body);
      if (body.length) paragraphs.push(body.map((s) => s.text).join(" "));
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
    const closingLine = "I would welcome the opportunity to discuss my application further.";
    sentences.push({ text: closingLine, kind: "template" });
    paragraphs.push(closingLine);

    // Sign-off
    const regards = "Kind regards,";
    const name = profileName;
    sentences.push({ text: regards, kind: "template" });
    sentences.push({ text: name, kind: "template" });
    paragraphs.push(`${regards}\n${name}`);
  }

  const clean = (text: string) => generatedText(text, cvText);
  const letter = paragraphs.map(clean).filter(Boolean).join("\n\n");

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
