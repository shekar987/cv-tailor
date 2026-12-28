// Deterministic keyword-presence check — no LLM call. This is the ONE place
// a keyword is judged present or absent in a piece of CV text. It is used by
// the pre-tailoring gate (raw master CV), by reconcileAtsScore in /api/tailor
// (the rendered tailored text — the score users see), by the Fit Score's
// hard-skill component, and by the tracker when it stores an application.
//
// WHY TOKEN-BASED, NOT SUBSTRING-BASED:
// The JD analyzer returns descriptive PHRASES ("Microservices architecture",
// "Code review and mentoring"), not bare tokens. A whole-phrase substring test
// missed almost everything — a CV containing all of "code", "review" and
// "mentoring" still failed "Code review and mentoring" because the words were
// not contiguous. Raw substring matching was ALSO wrong in the other
// direction: "Java" matched a CV that only mentions "JavaScript". All
// comparisons here are on whole tokens, never substrings.
//
// WHY EVERY SPECIFIC TOKEN, WITHIN A WINDOW (the 2026-09 audit):
// An earlier version matched a multi-word keyword when ANY one of its specific
// tokens appeared, so "Machine learning" matched a CV that only said
// "continuous learning" and "React Native" matched any React CV. That is
// score inflation, and inflation tells someone an application is strong when
// it is not. A keyword now needs ALL of its specific tokens, close together.
// The matcher is deliberately conservative: an under-match is honest and
// actionable ("say it explicitly"); an over-match is a lie on a number.
//
// WHY A CANONICAL MAP: "C#" and "C++" normalised to the single letter "c"
// (dropped as noise) and so could never match; "Node.js"/"NodeJS"/"node js"
// never compared equal. The map below fixes spellings of the SAME thing only.

export type AtsMatchResult = {
  matched: number;
  total: number;
  matchedKeywords: string[];
  missedKeywords: string[];
};

// ── Canonical naming variants ────────────────────────────────────────────────
// Applied to BOTH sides, lowercased, BEFORE symbols are stripped. Every entry
// is a different spelling of the same thing — never a related concept. "ml"
// is not "machine learning", "ts" is not TypeScript, bare "node" is not
// Node.js (Kubernetes has nodes), "go"/"golang" is left alone: a generous map
// would re-create exactly the inflation this module exists to prevent. Order
// matters — the "*.js" framework rules run before the bare "js" rule.
const CANONICAL: [RegExp, string][] = [
  [/\bc#/g, "csharp "],
  [/\bc\+\+/g, "cplusplus "],
  [/\bcpp\b/g, "cplusplus"],
  [/\bobjective[\s-]?c\b/g, "objectivec"],
  [/\.net\b/g, " dotnet"],
  [/\bdot\s?net\b/g, "dotnet"],
  [/\bnode[\s.]?js\b/g, "nodejs"],
  [/\breact[\s.]?js\b/g, "react"],
  [/\bnext[\s.]?js\b/g, "nextjs"],
  [/\bvue[\s.]?js\b/g, "vue"],
  [/\bexpress[\s.]?js\b/g, "express"],
  [/\bjs\b/g, "javascript"],
  [/\bpostgres(?:ql)?\b/g, "postgresql"],
  [/\bmongo(?:\s?db)?\b/g, "mongodb"],
  [/\bk8s\b/g, "kubernetes"],
  // The acronym spelled out is the same skill — for scoring and for the
  // claims check (a rewrite must not keep a project-level RAG as prose).
  [/\bretrieval[\s-]augmented[\s-]generation\b/g, "rag"],
  [/\bamazon web services\b/g, "aws"],
  [/\bgoogle cloud(?: platform)?\b/g, "gcp"],
  [/\bmicrosoft azure\b/g, "azure"],
  [/\bci\s*[/-]?\s*cd\b/g, "cicd"],
  [/\bcontinuous (?:integration|delivery|deployment)\b/g, "cicd"],
  [/\brestful\b/g, "rest"],
  [/\bfront[\s-]?end\b/g, "frontend"],
  [/\bback[\s-]?end\b/g, "backend"],
  [/\bfull[\s-]?stack\b/g, "fullstack"],
  [/\bmicro[\s-]services?\b/g, "microservices"],
  [/\bdev[\s-]?ops\b/g, "devops"],
  [/\ba\/b\b/g, "ab"],
  [/\biac\b/g, "infrastructure as code"],
];

export function canonicalize(lower: string): string {
  let out = lower;
  for (const [re, to] of CANONICAL) out = out.replace(re, to);
  return out;
}

// Grammatical filler and requirement-speak — carries no signal about what
// someone can do. ("Hands-on experience required" is not a skill.)
const STOP_WORDS = [
  "and", "or", "the", "a", "an", "of", "for", "with", "in", "on", "to", "at", "by",
  "using", "used", "use", "strong", "good", "excellent", "solid", "proven",
  "experience", "experienced", "knowledge", "skills", "skill", "ability", "years",
  "year", "plus", "etc", "including", "such", "as", "e", "g", "eg", "ie",
  "expert", "expertise", "proficient", "proficiency", "familiar", "familiarity",
  "understanding", "background", "hands", "working", "work", "deep", "advanced",
  "basic", "senior", "junior", "commercial", "demonstrable", "demonstrated",
  "track", "record", "minimum", "least", "must", "have", "required", "preferred",
  "desirable", "bonus", "willingness", "able", "team", "teams",
];

// Structural nouns that describe the SHAPE of work, or ride beside a named
// technology, rather than naming a competency. "Docker containerization" is
// about Docker; "GraphQL APIs" is about GraphQL. A keyword matches on its
// non-generic terms; generic ones only count when the phrase is nothing but
// generic terms ("System design"). NOT here on purpose: "cloud", "testing",
// "security", "infrastructure" — those are the substance of real keywords.
const GENERIC_TERMS = [
  "system", "design", "development", "developing", "developer", "architecture",
  "management", "managing", "service", "pipeline", "orchestration", "optimization",
  "optimisation", "methodology", "methodologies", "practice", "principle", "tool",
  "tooling", "framework", "technology", "technologies", "platform", "solution",
  "environment", "application", "software", "engineering", "engineer", "control",
  "version", "based", "driven", "level", "stack", "process", "delivery", "support",
  "api", "apis", "database", "databases", "container", "containers",
  "containerization", "containerisation", "containerized", "library", "libraries",
  "automation", "automated", "automating", "programming", "implementation",
  "implement", "language", "languages", "technique", "techniques", "concept",
  "concepts", "fundamental", "fundamentals", "best", "modern", "caching",
  "deployment", "deploy", "deployed", "deploying", "monitoring", "integration",
  "integrations",
];

// Vendor prefixes that don't change what the thing is: "Apache Kafka" is
// Kafka. Cloud vendors are handled by the canonical map instead.
const QUALIFIER_TERMS = ["apache", "google", "amazon", "microsoft", "adobe", "oracle", "hashicorp", "atlassian"];

// Accents fold to the base letter FIRST. Without this "Zürich" tokenised as
// "z rich" and "São Paulo" as "s o paulo", so a non-ASCII name could never
// match its ASCII spelling in either direction — a systematic miss, not noise,
// in the matcher the whole product rests on. trackerSearch already folded.
function normalize(text: string): string {
  // Most adverts have no accents, and looking is far cheaper than taking them apart.
  const plain = /[^\x00-\x7f]/.test(text) ? text.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : text;
  return plain
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Light morphology so "tests"/"testing"/"tested" agree with "test" and
// "learning" with "learn". Deliberately not a real stemmer — both sides fold
// identically, which is all that matters ("spring" and "string" fold to "spr"
// and "str" on both sides and collide with nothing).
function dedouble(w: string): string {
  const n = w.length;
  if (n >= 2 && w[n - 1] === w[n - 2] && !"lsz".includes(w[n - 1])) return w.slice(0, -1);
  return w;
}
// British and American spellings fold to one token (30 Sep): "optimise" /
// "optimize", "behaviour" / "behavior", "analyse" / "analyze", "programme" /
// "program", "centre" / "center", "licence" / "license", "catalogue" /
// "catalog", "modelled" / "modeled". Every generated text is written in
// British English (lib/britishSpelling) whatever the posting's spelling, and
// a search term must match either way. Applied to both sides, so a
// collision ("rise" and "rize" both fold to "riz") costs nothing.
function spelling(w: string): string {
  return w
    .replace(/^programme/, "program")
    .replace(/(cent|lit|fib|theat|calib|met)re(s|d)?$/, "$1er$2")
    .replace(/(defen|licen|offen|preten)ce/, "$1se")
    .replace(/(catal|dial|anal|monol)ogue(s)?$/, "$1og$2")
    .replace(/(catal|dial|anal|monol)ogued$/, "$1oged")
    .replace(/(catal|dial|anal|monol)oguing$/, "$1oging")
    .replace(/ys(e|es|ed|ing|is|er|ers)$/, "yz$1")
    .replace(/(.{3,})is(e|es|ed|ing|ation|ations|er|ers|able)$/, "$1iz$2")
    .replace(/our(?=(?:s|ed|ing|ite|able|ism|ist|ful|less|ably|al)?$)/, "or")
    .replace(/(travel|cancel|model|label|signal|total|fuel|level|channel|counsel|marvel|rival|tunnel|panel|enrol|fulfil|instal)l(ed|ing|er|ers|ment|ments)$/, "$1$2");
}
// The same few thousand words come back in every advert and every CV, and one Jobs page folds
// over a million of them, so a word is worked out once. A word of over 40 letters is not kept.
const folded = new Map<string, string>();
function fold(token: string): string {
  const known = folded.get(token);
  if (known !== undefined) return known;
  const w = foldOnce(token);
  if (token.length <= 40) {
    if (folded.size >= 20_000) folded.clear();
    folded.set(token, w);
  }
  return w;
}
function foldOnce(token: string): string {
  let w = spelling(token);
  if (w.length >= 5 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.length >= 6 && w.endsWith("ing")) w = dedouble(w.slice(0, -3));
  else if (w.length >= 5 && w.endsWith("ed")) w = dedouble(w.slice(0, -2));
  if (w.length >= 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

/** One word folded the matcher's way (British/American spelling, plural, -ing/-ed): for lib/suggestionCheck's line trace. */
export function foldWord(token: string): string {
  return fold(token.toLowerCase());
}

const STOP_SET = new Set(STOP_WORDS.map(fold));
const GENERIC_SET = new Set(GENERIC_TERMS.map(fold));
const QUALIFIER_SET = new Set(QUALIFIER_TERMS.map(fold));

function foldedTokens(text: string): string[] {
  return normalize(text).split(" ").filter(Boolean).map(fold);
}

function meaningfulTokens(text: string): string[] {
  return foldedTokens(text).filter((t) => t.length > 1 && !STOP_SET.has(t));
}

// The CV, indexed once: every folded token's positions in the global token
// sequence (not per line — CVs are hard-wrapped, so phrases straddle lines).
type CvIndex = { padded: string; positions: Map<string, number[]> };

function indexCv(text: string): CvIndex {
  const tokens = foldedTokens(canonicalize((text || "").toLowerCase()));
  const positions = new Map<string, number[]>();
  tokens.forEach((t, i) => {
    const list = positions.get(t);
    if (list) list.push(i);
    else positions.set(t, [i]);
  });
  return { padded: ` ${tokens.join(" ")} `, positions };
}

// Every term present, and all of them inside `window` consecutive tokens.
// One filler token between terms is allowed ("machine and learning"); two
// mentions three lines apart ("state machine … continuous learning") are not.
function allWithinWindow(terms: string[], cv: CvIndex): boolean {
  const unique = [...new Set(terms)];
  const lists = unique.map((t) => cv.positions.get(t));
  if (lists.some((l) => !l)) return false;
  if (unique.length === 1) return true;
  const window = unique.length + 1;
  const [anchors, ...rest] = lists as number[][];
  return anchors.some((p) => {
    let lo = p;
    let hi = p;
    for (const list of rest) {
      let nearest = list[0];
      for (const q of list) {
        if (Math.abs(q - p) < Math.abs(nearest - p)) nearest = q;
        if (q >= p) break; // They stand in order: every later one is further away.
      }
      lo = Math.min(lo, nearest);
      hi = Math.max(hi, nearest);
    }
    return hi - lo < window;
  });
}

// ── "Automated tests" (12 Nov 2026) ─────────────────────────────────────────
// "automated" / "automation" are filler beside most nouns ("deployment
// automation" is about deployment), which is why they sit in GENERIC_TERMS.
// Beside "test" they are the claim itself. Read as filler, "Automated tests"
// was matched by the word "test" alone, so "Manual testing of releases",
// "usability testing sessions" and "A/B testing" each scored it as present:
// an over-match, on the number the product promises is honest.
//
// A term that pairs an automation word with a test word now also needs the CV
// to show AUTOMATED testing, one of two ways:
//   - an automation word right beside a test word ("test automation",
//     "automated regression tests", "tests are automated"): at most one word
//     between, so "automated deployments; manual testing" is not it;
//   - a kind of test, or a tool, that is automated by its nature: a unit or
//     integration test, an end-to-end test, a test suite or harness, test
//     coverage, test-driven development, or a named test framework.
// Left out on purpose, because each is often done by hand: regression,
// smoke, acceptance, exploratory, performance and load testing. Every other
// keyword, automation ones included ("CI/CD automation"), reads as before.
const AUTOMATION_SET = new Set(["automated", "automation", "automating", "automate"].map(fold));
const TEST_TOKEN = fold("test");
const AUTOMATED_BY_NATURE = [
  "unit test", "integration test", "end to end test", "e2e test", "test suite", "test harness",
  "test coverage", "test driven", "testing library", "tdd",
  "pytest", "unittest", "jest", "vitest", "mocha", "jasmine", "karma", "junit", "testng", "nunit",
  "xunit", "rspec", "phpunit", "cypress", "playwright", "selenium", "webdriver", "puppeteer",
  "appium", "cucumber", "testcontainers",
].map((p) => ` ${foldedTokens(canonicalize(p)).join(" ")} `);
// How many words may stand between an automation word and a test word. Grammatical
// filler ("the", "of", "and") is not counted: "automated the regression tests".
const WORDS_BETWEEN_AUTOMATION_AND_TEST = 1;

function pairsAutomationWithTest(tokens: readonly string[]): boolean {
  return tokens.includes(TEST_TOKEN) && tokens.some((t) => AUTOMATION_SET.has(t));
}

// The phrase somewhere it is not called manual ("manual test suites in a spreadsheet").
function namedAndNotManual(padded: string, phrase: string): boolean {
  for (let i = padded.indexOf(phrase); i >= 0; i = padded.indexOf(phrase, i + 1)) {
    if (!padded.slice(0, i).endsWith(" manual")) return true;
  }
  return false;
}

function showsAutomatedTesting(cv: CvIndex): boolean {
  if (AUTOMATED_BY_NATURE.some((p) => namedAndNotManual(cv.padded, p))) return true;
  const tests = cv.positions.get(TEST_TOKEN);
  if (!tests) return false;
  const words = cv.padded.trim().split(" ");
  for (const word of AUTOMATION_SET) {
    for (const at of cv.positions.get(word) ?? []) {
      for (const t of tests) {
        const between = words.slice(Math.min(at, t) + 1, Math.max(at, t)).filter((w) => w.length > 1 && !STOP_SET.has(w));
        if (between.length <= WORDS_BETWEEN_AUTOMATION_AND_TEST) return true;
      }
    }
  }
  return false;
}

// One alternative of a keyword ("Scrum" in "Agile/Scrum"). Already canonical.
function matchAlternative(alt: string, cv: CvIndex): boolean {
  const tokens = meaningfulTokens(alt);
  // A phrase made only of filler ("hands-on experience") can never be evidence
  // of a skill, however often those words appear in the CV.
  if (tokens.length === 0) return false;

  // 1. Whole phrase present as whole words, folded on both sides — unambiguous.
  //    Padded containment, so "java" cannot match inside "javascript".
  //    Each word first, which is quick: most keywords are not in most texts.
  const phrase = foldedTokens(alt);
  if (phrase.length && phrase.every((t) => cv.positions.has(t)) && (phrase.length === 1 || cv.padded.includes(` ${phrase.join(" ")} `))) return true;

  // "Automated tests": the test word alone is not it (see above). The CV must show
  // automated testing, which a tool's name does without the word "test" ("Selenium, Cypress"),
  // plus whatever else the term names ("Automated UI testing" still needs the UI).
  if (pairsAutomationWithTest(tokens)) {
    if (!showsAutomatedTesting(cv)) return false;
    const rest = tokens.filter((t) => t !== TEST_TOKEN && !GENERIC_SET.has(t) && !QUALIFIER_SET.has(t));
    return rest.length === 0 || allWithinWindow(rest, cv);
  }

  // 2. The phrase's SPECIFIC terms, ignoring structural filler and vendor
  //    prefixes, must ALL be present, close together.
  const specific = tokens.filter((t) => !GENERIC_SET.has(t) && !QUALIFIER_SET.has(t));
  if (specific.length > 0) return allWithinWindow(specific, cv);

  // 3. Nothing but generic terms ("System design"): every one of them, close
  //    together. A qualifier-only remainder ("Microsoft Teams") is a miss.
  const generic = tokens.filter((t) => GENERIC_SET.has(t));
  return generic.length > 0 && allWithinWindow(generic, cv);
}

// "Code review and mentoring" → both halves must hit; "Agile/Scrum",
// "AWS (Lambda, S3)", "Java or Kotlin" → any listed option hits. Splitting
// happens AFTER canonicalisation so "CI/CD" is never cut at its slash.
function matchKeyword(keyword: string, cv: CvIndex): boolean {
  const canon = canonicalize(keyword.toLowerCase());
  const conjuncts = canon.split(/\s+(?:and|&)\s+/).map((c) => c.trim()).filter(Boolean);
  if (conjuncts.length === 0) return false;
  return conjuncts.every((conjunct) => {
    const alternatives = conjunct
      .split(/\s*(?:\/|,|;|\(|\)|\bor\b)\s*/)
      .map((a) => a.trim())
      .filter(Boolean);
    return alternatives.length > 0 && alternatives.some((a) => matchAlternative(a, cv));
  });
}

// Examples count for scoring and visible evidence only. The writing and
// claims paths must still check what the CV actually names.
const examples: Record<string, RegExp> = {
  "infrastructure as code": /\b(?:terraform|cloudformation|pulumi)\b/i,
  "cloud infrastructure": /\b(?:AWS|Amazon Web Services|Azure|GCP|Google Cloud|EC2|SQS|DynamoDB|CloudFront|CloudWatch|BigQuery|Cloud Run)\b/i,
  "code testing": /\b(?:pytest|jest|playwright|unit[ -]tests?)\b/i,
  "api design": /\b(?:built|designed|implemented|developed|created|wrote|building|designing|implementing|developing)\s+(?:[\w-]+\s+){0,4}(?:REST(?:ful)?|GraphQL)\s+(?:API\s+)?endpoints?\b/i,
};

export function exampleLine(text: string, term: string): string | undefined {
  const key = term.trim().toLowerCase().replace(/[-\s]+/g," ").replace(/^iac$/, "infrastructure as code");
  if (!Object.hasOwn(examples, key)) return undefined;
  return text.split(/\r?\n/).find(line =>
    !/\b(?:learning|studying|no experience|never used|not used|want to learn)\b/i.test(line) &&
    examples[key].test(line));
}

// Only discard a term when every mention sits in unambiguous company prose.
// A requirement in the same paragraph, or unclear context, stays in the check.
export function withoutCompanyOnlyTerms(input: unknown, jd: string): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const company: string[] = [], other: string[] = [];
  let about = false;
  for (const raw of jd.split(/\r?\n/)) {
    const line = raw.replace(/^[#*\s]+/, "").trim();
    if (!line) { about = false; continue; }
    const header = /^(?:about us|about the company|who we are|company overview)(?::\s*|$)/i.exec(line);
    if (header) about = true;
    const rest = line.slice(header?.[0].length ?? 0);
    if (!rest) continue;
    const description = /^(?:we (?:are|build|develop|provide|specialise in|specialize in)|our (?:company|business|mission|platform|product)|[\w.-]+ is (?:an?|the))\b/i.test(rest);
    const requirement = /\b(?:you|your|candidate|experience|skills?|required?|requires|must|qualifications?|expertise|knowledge|familiarity|hiring|looking for|seeking|responsibilities)\b/i.test(rest);
    if (!description || requirement || !/\b(?:company|business|industry|sector|field|speciali[sz]e in)\b/i.test(rest)) about = false;
    (about && description ? company : other).push(rest.toLowerCase());
  }
  if (!company.length) return input;
  const out = {...input} as Record<string, unknown>;
  for (const key of ["required_skills","nice_to_have_skills","top_15_ats_keywords"]) {
    const terms = out[key];
    if (!Array.isArray(terms)) continue;
    out[key] = terms.filter(term => {
      if (typeof term !== "string" || !term.trim()) return true;
      const phrase = term.trim().toLowerCase();
      if (!phrase.includes(" ")) return true;
      return !company.some(line => line.includes(phrase)) || other.some(line => line.includes(phrase));
    });
  }
  return out;
}

export function matchAtsKeywords(cvText: string, keywords: unknown): AtsMatchResult {
  return matchKeywords(cvText, keywords, true);
}

export function matchNamedKeywords(cvText: string, keywords: unknown): AtsMatchResult {
  return matchKeywords(cvText, keywords, false);
}

function matchKeywords(cvText: string, keywords: unknown, examplesAllowed: boolean): AtsMatchResult {
  const list = Array.isArray(keywords)
    ? keywords.filter((k): k is string => typeof k === "string" && k.trim() !== "")
    : [];
  const cv = indexCv(cvText);

  const matchedKeywords: string[] = [];
  const missedKeywords: string[] = [];
  for (const keyword of list) {
    const found = matchKeyword(keyword, cv) || (examplesAllowed && exampleLine(cvText || "",keyword));
    (found ? matchedKeywords : missedKeywords).push(keyword);
  }
  return { matched: matchedKeywords.length, total: list.length, matchedKeywords, missedKeywords };
}

// The tailored document as one text, exactly as the scorer sees it: the
// three prose sections plus every project bullet. Shared by reconcileAtsScore
// (the score shown after a run) and the tracker (the score stored with an
// application), so the two can never compute from different text.
// `shape` (lib/formatStyles/ids SkillsShape, taken structurally so this
// module stays import-free): a grouped skills block's label-only "Technical
// Tools:" line and its group labels ("Databases:", "Testing:") are not the
// candidate's claims — they are dropped from the text the scorer and the
// claims check read, so a label alone can never match a posting term. The
// flat shape (UKJI) is the text exactly as before.
const LABEL_LINE_RE = /^(\s*\**\s*)([^:|•]{1,40}?)(\s*\**\s*:\s*\**\s*)(.*)$/;
function withoutGroupLabels(skills: string, groups: readonly string[]): string {
  const keys = new Set(groups.map((g) => g.trim().toLowerCase()));
  return skills
    .split("\n")
    .map((line) => {
      const m = LABEL_LINE_RE.exec(line);
      if (!m) return line;
      const label = m[2].trim().toLowerCase();
      if (label === "technical tools" && !m[4].trim()) return "";
      return keys.has(label) ? m[4] : line;
    })
    .filter((l) => l.trim() !== "")
    .join("\n");
}

export function tailoredSectionsText(
  sections: {
    summary?: unknown;
    skills?: unknown;
    experience?: unknown;
    projects?: unknown;
  },
  shape?: { grouped: boolean; groups: readonly string[] }
): string {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const skillsText = shape?.grouped ? withoutGroupLabels(str(sections.skills), shape.groups) : str(sections.skills);
  const projectText = Object.values(
    (sections.projects && typeof sections.projects === "object" ? sections.projects : {}) as Record<string, unknown>
  )
    .flatMap((v) => (Array.isArray(v) ? v.filter((b): b is string => typeof b === "string") : []))
    .join("\n");
  return [str(sections.summary), skillsText, str(sections.experience), projectText].filter(Boolean).join("\n");
}
