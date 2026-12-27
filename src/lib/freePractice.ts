// Free-tier interview practice: question builder + STAR structure checker.
// Pure logic — no AI, no network, no imports from lib/claude.ts.

import { extractFigures, numberWordsToDigits, skillMentioned, skillsFromCv } from "./claims.ts";
import { wordCount } from "./speechText.ts";

export type FreeBullet = {
  id: string;    // e.g. "R1.2" (roleIndex.bulletIndex)
  text: string;
};

export type FreeQuestion = {
  id: string;             // "q1" through "q5"
  text: string;           // the question the user reads aloud
  intent: string;         // short label shown in the summary table
  suggestedStoryId: string | null;
  suggestedStory: string | null;
};

export type StarCheck = {
  situation: boolean;
  task: boolean;
  action: boolean;
  result: boolean;
  resultHasNumber: boolean;
};

export type StarScore = {
  check: StarCheck;
  parts: number;      // 0–4 (STAR parts present, not counting resultHasNumber)
  missing: string[];  // human-readable names of missing STAR parts
  label: "structure only, not content";
};

// ── Stop words for overlap scoring ──────────────────────────────────────────

const STOP = new Set([
  "a","an","the","and","or","but","in","on","at","to","for","of","with","by",
  "from","as","is","was","are","were","be","been","being","have","has","had",
  "do","does","did","will","would","could","should","may","might","shall","can",
  "need","must","am","i","you","we","they","it","this","that","these","those",
  "not","no","yet","so","if","all","any","some","your","our","their","its",
  "his","her","my","what","how","why","when","where","who","which","also",
  "both","each","few","more","most","other","than","then","there","up","out",
  "about","after","before","between","into","through","during","without",
  "per","using","use","used","uses","using","able","ability","strong","good",
  "excellent","solid","proven","demonstrable","relevant","practical",
]);

function tokens(text: string): string[] {
  return text.toLowerCase()
    .replace(/[^a-z0-9#.+/\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[-]+|[-]+$/g, ""))
    .filter((w) => w.length > 1 && !STOP.has(w));
}

function overlap(a: string, b: string): number {
  const ta = new Set(tokens(a));
  return tokens(b).filter((w) => ta.has(w)).length;
}

// ── STAR patterns ────────────────────────────────────────────────────────────

const SIT_PATTERNS = [
  /\bI was (working|employed|based|leading|managing)\b/i,
  /\bin my (previous|last|current|prior|former|first) (role|position|job)\b/i,
  /\bwhen I (joined|started|worked at|was at|was working)\b/i,
  /\bduring my (time at|tenure|internship|placement|secondment)\b/i,
  /\bour (team|company) was\b/i,
  /\bat the time\b/i,
  /\b(context|situation|background)\s*[:—]\s*/i,
  /\bI (joined|moved to|transferred to)\b.*?\bto (work|build|lead|manage)\b/i,
];

const TASK_PATTERNS = [
  /\bI (needed to|had to|was asked to|was tasked (with|to))\b/i,
  /\bI was responsible for\b/i,
  /\b(my|the|our) (task|goal|objective|challenge|aim|mission) was\b/i,
  /\bthe problem (I|we) (faced|encountered|had)\b/i,
  /\bour (objective|goal|aim|target) was\b/i,
  /\bI was given (the task|responsibility|a goal|a target)\b/i,
  /\bthe (challenge|issue|problem|requirement) was\b/i,
];

const ACT_PATTERNS = [
  /\bI (decided|built|implemented|created|designed|developed|led|managed|wrote|solved|introduced|organized|set up|deployed|refactored|tested|launched|delivered|coordinated|proposed|presented|negotiated|analysed|analyzed|automated|optimized|optimised|restructured|migrated|configured|trained|mentored|rebuilt|rewrote|integrated|enabled|extended|reviewed|shipped|rolled out|worked on|took over|took the lead)\b/i,
  /\bso I (decided|built|implemented|created|designed|worked|took|started|wrote|launched|fixed|changed|updated)\b/i,
  /\bmy (approach|solution|first step) was\b/i,
  /\bwhat I did (was|first)\b/i,
  /\bI first (decided|built|implemented|created|worked|started|set up|analysed|analyzed|reviewed)\b/i,
  /\bI took the (lead|initiative|decision|approach)\b/i,
  /\bstep[s]? I took\b/i,
];

const RES_PATTERNS = [
  /\bas a result\b/i,
  /\bwhich led to\b/i,
  /\bresulted in\b/i,
  /\bthe (outcome|result|impact|effect) (was|were|is)\b/i,
  /\bthis (led to|enabled|meant|allowed|resulted in|helped|reduced|improved)\b/i,
  /\bwe (achieved|managed to|reduced|improved|saved|cut|increased|grew|delivered|completed|hit the target|met the deadline|secured)\b/i,
  /\b(ultimately|consequently|in the end)\b/i,
  /\bthe impact (was|is)\b/i,
  /\b(reduced|improved|saved|increased|grew|cut|doubled|accelerated|shortened) (it |them |that |by |from |to )/i,
  /\bmeeting (the|our|their) (target|deadline|goal|objective)\b/i,
];

const NUM_PATTERN = /(\d+(\.\d+)?[\s]*((%|per\s*cent|percent|users?|customers?|minutes?|hours?|days?|weeks?|months?|pounds?|£|\$|€|times|ms|rpm|rps|k\b|m\b))|\b\d{2,}\b(?!\.\d)|(2|3|4|5)×|twice|doubled|tripled|halved|tenfold)/i;

function anyPattern(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text));
}

// ── extractRequirements ──────────────────────────────────────────────────────

// Extract the top skill / requirement phrases from a job description.
export function extractRequirements(jd: string): string[] {
  const lines = jd.split("\n");
  const collected: string[] = [];
  let inReqSection = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    // Detect "requirements" section headers
    if (/^(requirements?|essential[s]?|what (you[' ]ll|you will)|must[- ]have|skills (we|you)|qualifications?|looking for|you (should|will) have|about you|we.?re looking|key (skills|requirements|experience))\b/i.test(line)) {
      inReqSection = true;
      continue;
    }
    // Stop at unrelated sections
    if (/^(nice[- ]to[- ]have|desirable|bonus|what we offer|benefits|about (us|the company|the role|the team)|the (role|job)|responsibilities|what you.?ll do|your responsibilities|perks|salary|compensation)\b/i.test(line)) {
      inReqSection = false;
      continue;
    }

    // Extract bullet lines
    const bullet = line.replace(/^[-•*]\s*/, "");
    if (bullet === line) continue; // not a bullet
    if (bullet.length < 8 || bullet.length > 200) continue;

    if (
      inReqSection ||
      /\b(experience|knowledge|understanding|proficiency|familiar|skill|degree|background|ability to|worked|building|developing|exposure to|worked with)\b/i.test(bullet)
    ) {
      collected.push(bullet);
    }
  }

  return [...new Set(collected)].slice(0, 10);
}

// ── parseBulletsFromText ──────────────────────────────────────────────────────

// Parse experience section text (from tailored_cv.sections.experience) into bullets.
export function parseBulletsFromText(experienceText: string): FreeBullet[] {
  const bullets: FreeBullet[] = [];
  let roleIndex = 0;
  let bulletIndex = 0;

  for (const raw of experienceText.split("\n")) {
    const line = raw.trim();
    if (!line) continue;

    // Role header: contains " | " and doesn't start with a bullet marker
    if (!(/^[•\-*]/.test(line)) && line.includes(" | ")) {
      roleIndex++;
      bulletIndex = 0;
      continue;
    }

    // Bullet line
    const stripped = line.replace(/^[•\-*]\s*/, "");
    if (stripped === line) continue; // no bullet marker
    if (stripped.length < 12) continue;

    bulletIndex++;
    bullets.push({ id: `R${roleIndex}.${bulletIndex}`, text: stripped });
  }

  return bullets;
}

// ── extractProjectNames ───────────────────────────────────────────────────────

// Extract project names from the projects section text.
export function extractProjectNames(projectsText: string): string[] {
  const names: string[] = [];
  for (const raw of projectsText.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[•\-*]/.test(line)) continue; // bullet, not a heading
    if (line.length < 3 || line.length > 100) continue;
    // Strip date suffixes, pipe-separated meta, em-dash, parenthetical stack list
    const name = line
      .split("|")[0]
      .split("·")[0]
      .split("—")[0]
      .split("–")[0]
      .replace(/\s*\([^)]*\)$/, "")
      .trim();
    if (name.length >= 3) names.push(name);
  }
  return [...new Set(names)];
}

// ── requirementToPhrase ───────────────────────────────────────────────────────

// Strips common prefixes from a requirement string to get a usable key phrase.
function requirementToPhrase(req: string): string {
  let r = req.trim().replace(/[.,;:]+$/, "");
  // Remove years qualifiers
  r = r.replace(/^\d+\+?\s*(or more\s*)?(years?\s+(of\s+)?)?/i, "");
  // Remove adjectives
  r = r.replace(/^(strong|solid|excellent|good|proven|demonstrable|relevant|practical|advanced|extensive)\s+/i, "");
  // Remove common skill prefixes
  r = r.replace(
    /^(experience (with|in|using|building|developing|designing|working with)|knowledge of|understanding of|proficiency in|ability to|skills? (in|with)|familiarity with|background in|expertise in|working knowledge of|exposure to|understanding and experience (with|in))\s+/i,
    ""
  );
  // Remove trailing redundant words
  r = r.replace(/\s+(experience|skills?|knowledge|background|expertise)$/i, "");
  r = r.trim();
  return r.length >= 3 ? r.charAt(0).toLowerCase() + r.slice(1) : req.toLowerCase().trim();
}

// ── Generic fallback questions ────────────────────────────────────────────────

const GENERIC_BEHAVIORAL: Array<{ text: string; intent: string }> = [
  { text: "Tell me about a challenging technical problem you solved.", intent: "Problem solving" },
  { text: "Tell me about a time you had to learn something new quickly.", intent: "Learning agility" },
  { text: "Describe a situation where you worked well in a team.", intent: "Teamwork" },
];

// ── buildFreeQuestions ────────────────────────────────────────────────────────

export function buildFreeQuestions({
  requirements,
  bullets,
  projectNames,
  company,
}: {
  requirements: string[];
  bullets: FreeBullet[];
  projectNames: string[];
  company?: string;
}): FreeQuestion[] {
  const questions: FreeQuestion[] = [];
  const usedBulletIds = new Set<string>();

  // Up to 3 behavioral questions from requirements
  const topReqs = requirements.slice(0, 3);
  for (let i = 0; i < 3; i++) {
    const req = topReqs[i];
    if (!req) {
      // Pad with a generic question
      const generic = GENERIC_BEHAVIORAL[i] ?? GENERIC_BEHAVIORAL[0];
      questions.push({
        id: `q${questions.length + 1}`,
        text: generic.text,
        intent: generic.intent,
        suggestedStoryId: null,
        suggestedStory: null,
      });
      continue;
    }

    // Find best matching bullet (stable: highest overlap, then lowest array index)
    let bestIdx = -1;
    let bestScore = -1;
    for (let j = 0; j < bullets.length; j++) {
      if (usedBulletIds.has(bullets[j].id)) continue;
      const score = overlap(req, bullets[j].text);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = j;
      }
    }

    const phrase = requirementToPhrase(req);
    const questionText = `Tell me about your experience with ${phrase}.`;
    const intent = phrase.charAt(0).toUpperCase() + phrase.slice(1);

    if (bestIdx >= 0 && bestScore > 0) {
      const bullet = bullets[bestIdx];
      usedBulletIds.add(bullet.id);
      questions.push({
        id: `q${questions.length + 1}`,
        text: questionText,
        intent,
        suggestedStoryId: bullet.id,
        suggestedStory: bullet.text,
      });
    } else {
      questions.push({
        id: `q${questions.length + 1}`,
        text: questionText,
        intent,
        suggestedStoryId: null,
        suggestedStory: null,
      });
    }
  }

  // 1 project question
  const project = projectNames[0];
  if (project) {
    questions.push({
      id: `q${questions.length + 1}`,
      text: `Walk me through your work on ${project}.`,
      intent: project,
      suggestedStoryId: null,
      suggestedStory: null,
    });
  } else {
    questions.push({
      id: `q${questions.length + 1}`,
      text: "Walk me through a project you are most proud of.",
      intent: "Favourite project",
      suggestedStoryId: null,
      suggestedStory: null,
    });
  }

  // 1 motivation question
  const companyPart = company ? ` at ${company}` : "";
  questions.push({
    id: `q${questions.length + 1}`,
    text: `Why are you interested in this role${companyPart}?`,
    intent: "Motivation",
    suggestedStoryId: null,
    suggestedStory: null,
  });

  return questions; // exactly 5
}

// ── checkStar ─────────────────────────────────────────────────────────────────

export function checkStar(answer: string): StarScore {
  const situation = anyPattern(answer, SIT_PATTERNS);
  const task = anyPattern(answer, TASK_PATTERNS);
  const action = anyPattern(answer, ACT_PATTERNS);
  const result = anyPattern(answer, RES_PATTERNS);
  const resultHasNumber = result && NUM_PATTERN.test(answer);

  const check: StarCheck = { situation, task, action, result, resultHasNumber };
  const parts = [situation, task, action, result].filter(Boolean).length;
  const missing: string[] = [];
  if (!situation) missing.push("Situation");
  if (!task) missing.push("Task");
  if (!action) missing.push("Action");
  if (!result) missing.push("Result");

  return { check, parts, missing, label: "structure only, not content" };
}

// ── Notes on the words ───────────────────────────────────────────────────────
// At most three plain notes per answer, each on one sentence of it. Only the
// words are read: nothing here may judge accent, grammar, tone or confidence,
// or give a mark. Where a check is unsure it stays quiet.

export const WORDS_ONLY_LINE = "We read your words only. Not your face, voice or accent.";

export type NoteKind = "good" | "result" | "detail" | "short" | "long" | "filler" | "number";
export type PracticeNote = { kind: NoteKind; text: string; sentence: string };

const SHORT_WORDS = 60;
const LONG_WORDS = 250;
const WORDS_PER_SECOND = 2.2; // 130 to 200 words is about 60 to 90 seconds

const OUTCOME_RE = new RegExp(
  String.raw`(?<!\bto (?:be )?)\b(?:reduc(?:es?|ed|ing)|cut(?:s|ting)?|sav(?:es?|ed|ing)|improv(?:es?|ed|ing)|increas(?:es?|ed)|grew|halv(?:es?|ed|ing)|doubl(?:es?|ed)|tripled` +
  String.raw`|(?:drop(?:s|ped)?|f[ae]ll(?:s|en)?|r[io]se|went|goes|go|gone) (?:down |up )?(?:by|from|to \d)|went live|faster|quicker|fewer|on time|(?<!not )happ(?:y|ier)(?! to)` +
  String.raw`|finish(?:es|ed)?|launched|delivered|shipped|won|passed|solved?|fix(?:es|ed)?|completed|achieved|resolved|sorted|approved|no longer|(?:still|now|ke(?:ep|eps|pt)) us(?:es?|ed|ing)` +
  String.raw`|down (?:from|to) (?:\w+ )?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)|from (?:\S+ ){1,3}(?:down |up )?to (?:\w+ )?\d+|(?:after that|since then|from then on|now),? (?:the|it|they|every\w+|nobody|people) (?:\w+ )?(?:was|were|is|are|could|can|has|have))\b`,
  "i"
);
const hasResult = (text: string) => checkStar(text).check.result || OUTCOME_RE.test(text);
// Words that may well be an ending. Enough to keep quiet, not enough to quote.
const ENDING_RE = /\b(?:now|after(?: \w+)? (?:that|this|week|month|day|year)s?|afterwards|since then|by the end|eventually|finally|stopped|kept|keeps?|still|any ?more|again|better|easier|right|success\w*|worked|thanked|pleased|agreed|accepted|chose|offered|promoted|\d+ ?(?:%|per ?cent))\b/i;

// "I" and the next word that is not a helper: "I then wrote", "I was fix".
const I_VERB_RE = /\bi(?:'ve|'d|'m|'ll)?\s+(?:(?:then|also|first|just|personally|actually|quickly|always|usually|really|even|only|finally|have|had|was|am|been|would|will|did|do|could|can)\s+)*([a-z]+)/gi;
const OWN_PART_RE = /\bmy (?:own )?(?:part|role|job|task|idea|side|responsibility) (?:was|is)\b/i;
const THINKING = "think thought feel felt guess mean know knew believe hope say see saw remember suppose";
const NOT_AN_ACTION = new Set(
  (THINKING + " want wanted like liked love enjoy enjoyed need needed have had get got go went try tried work worked working help helped did do done deal dealt handle handled join joined start started responsible asked given tasked able looking sure very not never a an the in at on with part based employed interested excited don didn couldn wasn").split(" ")
);
const iVerbs = (text: string) => [...text.matchAll(I_VERB_RE)].map((m) => m[1].toLowerCase());
const saysOwnAction = (text: string) => iVerbs(text).some((v) => !NOT_AN_ACTION.has(v));
const saysOwnPart = (text: string) => OWN_PART_RE.test(text) || iVerbs(text).some((v) => !THINKING.split(" ").includes(v));

const REASON_RE = /\b(?:because|want|wanted|interest\w*|excit\w*|enjoy\w*|love|drawn|looking for|keen|reasons?|attract\w*|appeal\w*)\b/i;
const TOOL_RE = /\b(?:[Uu]s(?:e|ed|ing)|[Ww]ith|[Vv]ia|[Tt]hrough|[Ii]n) (?:(?!UK\b|US\b|EU\b|NHS\b|HR\b)[A-Z]{2,5}\b|\w*[a-z][A-Z.+#]\w+)|\b[Uu]s(?:e|ed|ing) [A-Z]\w+/;
const SOFT_SKILL_RE = /team|communicat|leader|problem|manag|service|skill|organi[sz]|time|detail|plan|support|design|sales|customer/i;
const FILLER_RE = /\b(?:so basically|so yeah|and yeah|and stuff|or something|um+|uh+|erm+)\b|(?<!\b(?:do|did|let|as|if) )\byou know\b|(?:^|[.!?]\s+)(?:so,? )?(?:basically|yeah|well|okay|ok|anyway|like)\b/gi;

// Sentences of a typed answer. Speech arrives with no full stops, so a run of
// over 40 words is broken where a speaker would pause, never past 20 words,
// so "the first two sentences" of speech is its first 16 to 40 words.
function answerSentences(answer: string): string[] {
  const out: string[] = [];
  for (const s of answer.split(/(?<=[.!?])(?<!\b(?:e\.g|i\.e|mr|mrs|ms|dr|vs)\.)\s+|\n+/i)) {
    const words = s.trim().split(/\s+/).filter(Boolean);
    if (words.length <= 40) { if (words.length) out.push(s.trim()); continue; }
    let from = 0;
    words.forEach((w, i) => {
      const pause = i - from >= 8 && words.length - i >= 4 && /^(?:so|and|but|then|because|after|when|finally|now)$/i.test(w);
      const ending = i > from && /^(?:as a result|in the end)$/i.test(words.slice(i, i + 3).join(" "));
      if (pause || ending || i - from >= 20) { out.push(words.slice(from, i).join(" ")); from = i; }
    });
    out.push(words.slice(from).join(" "));
  }
  return out;
}

// "forty five per cent" is 45 percent. Smaller words ("two weeks") stay words.
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const UNITS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const tensToDigits = (text: string) =>
  text.replace(/\bper cent\b/gi, "percent").replace(new RegExp(`\\b(${TENS.join("|")})(?:[ -](${UNITS.join("|")}))?\\b`, "gi"),
    (_, ten: string, unit?: string) => String((TENS.indexOf(ten.toLowerCase()) + 2) * 10 + (unit ? UNITS.indexOf(unit.toLowerCase()) + 1 : 0)));

const YEAR_RE = /\b(?:19|20)\d\d\b/g;
const hasDigits = (text: string) => /\d/.test(tensToDigits(text).replace(YEAR_RE, ""));

// Every value a text states, by value: "50 k" and "50,000" are one number.
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };
function valuesIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of numberWordsToDigits(tensToDigits(text)).matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million|bn|billion)?\b/gi)) {
    const n = Number(m[1].replace(/,/g, ""));
    out.add(n);
    if (m[2]) out.add(n * SCALE[m[2].toLowerCase()]);
  }
  return out;
}

export function answerNotes(input: {
  answer: string;
  question: string;
  /** The user's CV and project list, or null when it could not be read. */
  cvText: string | null;
  /** The CV line suggested for this question. */
  story?: string | null;
}): { words: number; seconds: number; notes: PracticeNote[] } {
  const answer = input.answer.replace(/[\u2018\u2019]/g, "'");
  const sentences = answerSentences(answer);
  const words = wordCount(answer);
  const seconds = Math.max(5, Math.round(words / WORDS_PER_SECOND / 5) * 5);
  if (!sentences.length) return { words, seconds: 0, notes: [] };

  // The first two sentences, or more when those are only a few words.
  let end = Math.min(2, sentences.length);
  while (end < sentences.length && wordCount(sentences.slice(0, end).join(" ")) < 10) end++;
  const opening = sentences.slice(0, end).join(" ");

  const notes: PracticeNote[] = [];
  const add = (kind: NoteKind, text: string, sentence: string) => notes.push({ kind, text, sentence });

  const isWhy = /^why\b/i.test(input.question);
  const early = hasResult(opening);
  const ownAction = saysOwnAction(answer);
  if (isWhy) {
    if (!REASON_RE.test(opening) && !/\b(?:i|my)\b/i.test(opening)) add("result", "Answer the question first. Your reason should come before this.", sentences[0]);
  } else if (!early) {
    // An ending follows what the person did, so look from their first action on.
    const act = sentences.findIndex(saysOwnAction);
    const late = sentences.slice(Math.max(end, act)).find(hasResult);
    // A later line about somebody or something else may be the ending in words
    // we do not know ("They signed it off"): then nothing is said.
    const othersAfter = act >= 0 && sentences.slice(act + 1).some((s) => !/\b(?:i|we)\b/i.test(s));
    if (late && !saysOwnAction(opening)) add("result", "Your result comes late. Say this in your first two sentences.", late);
    if (!hasResult(answer) && !ENDING_RE.test(answer) && !othersAfter) add("result", "We could not find a result. After this line, say what changed.", sentences[sentences.length - 1]);
  }

  const weCount = (answer.match(/\bwe\b/gi) ?? []).length;
  const hasNumber = hasDigits(answer) || NUM_PATTERN.test(answer.replace(YEAR_RE, ""));
  const namesTool = () => TOOL_RE.test(answer) ||
    skillsFromCv(input.cvText ?? "").some((s) => !SOFT_SKILL_RE.test(s.name) && skillMentioned(answer, s.name));
  if (weCount >= 3 && !saysOwnPart(answer)) {
    add("detail", `You say "we" ${weCount} times. Say which part you did yourself.`, sentences.find((s) => /\bwe\b/i.test(s))!);
  } else if (!ownAction && !hasNumber && !namesTool()) {
    add("detail", "Add one detail here: a number, a tool you used, or one thing you did.", sentences[0]);
  }

  if (words < SHORT_WORDS) {
    add("short", "This is too short. After this line, say a little more about your part.", sentences[sentences.length - 1]);
  } else if (words > LONG_WORDS) {
    let said = 0;
    const at = sentences.find((s) => (said += wordCount(s)) >= 200)!;
    add("long", "This is too long. At about 90 seconds you were here. Try to finish by then.", at);
  }

  const fillers = [...answer.matchAll(FILLER_RE)].map((m) => m[0].replace(/^[.!?\s]+/, "").toLowerCase());
  if (fillers.length >= 3) {
    add("filler", `You use words like "${fillers[0]}" ${fillers.length} times. A pause works better.`,
      sentences.find((s) => s.toLowerCase().includes(fillers[0])) ?? sentences[0]);
  }

  // Said beside what worked: it is a reminder, not a fault.
  const reminder = numberReminder(sentences, input);
  if (!notes.length) {
    const [what, where]: [string, (s: string) => boolean] =
      isWhy ? ["you answered the question straight away.", (s) => REASON_RE.test(s)]
        : early ? [`you gave the result early${hasDigits(opening) ? ", with a number" : ""}.`, hasResult]
          : saysOwnAction(opening) ? ["you said what you did straight away.", saysOwnAction]
            : ownAction ? ["you said what you did yourself.", saysOwnAction]
              : ["you gave a clear detail.", hasDigits];
    add("good", `What worked: ${what}`, sentences.find(where) ?? sentences[0]);
  }
  return { words, seconds, notes: reminder ? [...notes.slice(0, 2), reminder] : notes.slice(0, 3) };
}

function numberReminder(sentences: string[], input: { question: string; cvText: string | null; story?: string | null }): PracticeNote | null {
  if (!input.cvText?.trim()) return null;
  const known = valuesIn([input.cvText, input.question, input.story ?? ""].join("\n"));
  const missing: string[] = [];
  let sentence = "";
  for (const s of sentences) {
    for (const f of extractFigures(tensToDigits(s))) {
      // Years of experience are worked out from dates, so a CV rarely states them.
      if (/ yr$/.test(f.key) || [...valuesIn(f.text)].some((v) => known.has(v)) || missing.some((m) => m.toLowerCase() === f.text)) continue;
      const at = s.toLowerCase().indexOf(f.text);
      missing.push(at < 0 ? f.text : s.slice(at, at + f.text.length));
      sentence ||= s;
    }
  }
  if (!missing.length) return null;
  const list = missing.slice(0, 3).join(", ");
  return missing.length === 1
    ? { kind: "number", text: `This number is not in your CV: ${list}. Be ready to explain it.`, sentence }
    : { kind: "number", text: `These numbers are not in your CV: ${list}. Be ready to explain them.`, sentence };
}

// The end of a practice: the one note that came up most, and one thing to try.
const SUMMARY: [NoteKind, string, string][] = [
  ["result", "the result, or your answer, came late or was missing.", "open with how it ended. Then say how you got there."],
  ["detail", "your own part was hard to see.", "say one thing you did yourself, starting with \"I\". Add a number if you have one."],
  ["short", "your answers were short.", "say a little more about your part. Aim for about a minute."],
  ["long", "your answers were long.", "stop once you have said the result. Aim for 60 to 90 seconds."],
  ["filler", "filler words, like \"so basically\".", "pause for a moment before each sentence."],
];
export function practiceSummary(kinds: NoteKind[]): { note: string; count: number; next: string } {
  const counts = SUMMARY.map(([kind]) => kinds.filter((k) => k === kind).length);
  const count = Math.max(...counts);
  if (!count) return { note: "Nothing needs fixing first.", count, next: "say the same answers out loud, without reading them." };
  const [, note, next] = SUMMARY[counts.indexOf(count)];
  return { note, count, next };
}

function projectsToText(projects: unknown): string {
  if (typeof projects === "string") return projects;
  if (!projects || typeof projects !== "object") return "";
  return Object.entries(projects as Record<string, unknown>)
    .map(([name, bullets]) => {
      const lines = Array.isArray(bullets) ? bullets.filter((item): item is string => typeof item === "string") : [];
      return [name, ...lines].join("\n");
    })
    .join("\n");
}

// One tap on the result screen: questions from the CV and the job already on screen.
export function practiceQuestionsForResult(input: {
  jobDescription: string;
  experience: string;
  projects: unknown;
  company?: string;
}): FreeQuestion[] {
  return buildFreeQuestions({
    requirements: extractRequirements(input.jobDescription),
    bullets: parseBulletsFromText(input.experience),
    projectNames: extractProjectNames(projectsToText(input.projects)),
    company: input.company,
  });
}
