// What we REPORT as covered: the match score, the missing list, the gap questions and the
// fit read. Never what may be WRITTEN on a CV or in a letter.
//
// lib/atsMatch answers "does this text name the term?" and the honesty guards rest on it
// (claims, evidenceMap, jdCopyGuard, suggestionCheck, letterLint ...). This file adds what a
// reader would accept as an answer to the advert, on top of it:
//   1. two names for one thing: "LLM" and "large language models";
//   2. a named tool that proves a general requirement: PostgreSQL proves "SQL". One way only:
//      "SQL" never proves PostgreSQL, and one tool never proves another (AWS is not Azure);
//   3. a list with a choice: "one or more of the following: Python, Java" needs one of them.
// So NO guard and no writing path may import this file (tests/coverage.test.ts holds the list).
// If PostgreSQL is on the CV we may say the SQL requirement is covered. We may not start
// writing "relational databases" because of it.
import { matchAtsKeywords, matchNamedKeywords, type AtsMatchResult } from "./atsMatch.ts";
import { learningText, skillKey, type ClaimsRegistry } from "./claims.ts";
import { evidenceLines, type EvidenceMap, type EvidenceStatus, type SourceLine } from "./evidenceMap.ts";

/** `coveredBy`: for a term met by another name or a tool, what the CV says: { SQL: "PostgreSQL" }. */
export type Coverage = AtsMatchResult & { coveredBy: Record<string, string> };

// ── What proves what ─────────────────────────────────────────────────────────
// Patterns are case-sensitive where the lower-case word is ordinary English
// ("react to incidents", "in jest"), and leave out the other thing of the same name.
type Tool = readonly [name: string, re: RegExp];
type Rule = { asks: readonly string[]; tools: readonly Tool[] };

const NOT_A_PLACE = String.raw`(?!\s+(?:Avenue|Road|Street|Close|Court|Drive|Way|House|Gardens?|Lane|Trees?)\b)`;
const POSTGRES: Tool = ["PostgreSQL", /\bpostgres(?:ql)?\b/i];
const GITHUB: Tool = ["GitHub", /\bGitHub\b(?!\s+Copilot)/i];
const GITLAB: Tool = ["GitLab", /\bGitLab\b/i];
const BITBUCKET: Tool = ["Bitbucket", /\bBitbucket\b/i];
const PYTEST: Tool = ["pytest", /\bpytest\b/i];
const JEST: Tool = ["Jest", /\bJest\b/];
const JUNIT: Tool = ["JUnit", /\bJUnit\b/i];
const VITEST: Tool = ["Vitest", /\bVitest\b/i];
const NUNIT: Tool = ["NUnit", /\bNUnit\b/i];
const PLAYWRIGHT: Tool = ["Playwright", /\bPlaywright\b/];
const CYPRESS: Tool = ["Cypress", new RegExp(String.raw`\bCypress\b(?!,? (?:Hill|Texas|TX)\b)${NOT_A_PLACE}`)];
const SELENIUM: Tool = ["Selenium", /\bSelenium\b(?!,? (?:supplement|level|deficien|intake|content|toxicity|zinc|iron|magnesium|vitamin))/i];
const KUBERNETES: Tool = ["Kubernetes", /\b(?:Kubernetes|k8s)\b/i];

const RULES: readonly Rule[] = [
  {
    asks: ["sql", "sql database", "sql databases", "sql query", "sql queries", "sql querying", "writing sql", "writing sql queries", "rdbms",
      "relational database", "relational databases", "relational database management"],
    tools: [POSTGRES, ["MySQL", /\bMySQL\b/i], ["MariaDB", /\bMariaDB\b/i], ["SQLite", /\bSQLite\b/i],
      ["SQL Server", /\b(?:SQL Server|MSSQL)\b/i], ["T-SQL", /\bT-SQL\b/i], ["PL/SQL", /\bPL\/?SQL\b/i], ["Oracle Database", /\bOracle (?:Database|DB)\b/i]],
  },
  {
    asks: ["nosql", "nosql database", "nosql databases", "non relational database", "non relational databases"],
    tools: [["MongoDB", /\bMongo(?:DB)?\b/i], ["DynamoDB", /\bDynamoDB\b/i], ["Cassandra", /\b(?:Apache )?Cassandra\b(?=\s*(?:[,|/;).]|$|\b(?:cluster|database|DB)))/],
      ["CouchDB", /\bCouchDB\b/i], ["Firestore", /\bFirestore\b/i], ["Redis", /\bRedis\b/i]],
  },
  {
    asks: ["version control", "source control", "source code control", "source code management", "source code version control", "revision control", "code versioning"],
    tools: [["Git", /\bGit\b/i], GITHUB, GITLAB, BITBUCKET, ["Subversion", /\b(?:Subversion|SVN)\b/i], ["Mercurial", /\bMercurial\b/]],
  },
  { asks: ["git"], tools: [GITHUB, GITLAB, BITBUCKET] },
  {
    asks: ["infrastructure as code", "iac"],
    tools: [["Terraform", /\bTerraform\b/i], ["CloudFormation", /\bCloudFormation\b/i], ["Pulumi", /\bPulumi\b/i], ["OpenTofu", /\bOpenTofu\b/i], ["AWS CDK", /\bAWS CDK\b/i]],
  },
  {
    asks: ["cloud", "cloud platform", "cloud platforms", "cloud infrastructure", "cloud service", "cloud services", "cloud provider", "cloud providers",
      "cloud computing", "cloud environment", "cloud environments", "public cloud", "public cloud platform", "public cloud platforms"],
    tools: [["AWS", /\b(?:AWS|Amazon Web Services)\b/i], ["Azure", /(?<!\b(?:Hotel|Bar|Club|Villa)\s)\bAzure\b(?!\s+(?:DevOps|Boards|Repos|Blue|Hotel|Bar|Club|Nightclub|Spa|Coast)\b)/i], ["Google Cloud", /\b(?:GCP|Google Cloud)\b/i]],
  },
  {
    asks: ["testing", "software testing", "software tests", "code testing", "code tests", "automated testing", "automated tests", "automated software testing",
      "test automation", "writing tests", "writing automated tests"],
    tools: [PYTEST, JEST, JUNIT, VITEST, NUNIT, PLAYWRIGHT, CYPRESS, SELENIUM],
  },
  { asks: ["unit testing", "unit tests", "unit test", "writing unit tests"], tools: [PYTEST, JEST, JUNIT, VITEST, NUNIT] },
  { asks: ["end to end testing", "end to end tests", "e2e testing", "e2e tests"], tools: [PLAYWRIGHT, CYPRESS] },
  {
    asks: ["javascript framework", "javascript frameworks", "js framework", "js frameworks", "frontend framework", "frontend frameworks",
      "front end framework", "front end frameworks", "frontend javascript framework", "frontend javascript frameworks",
      "front end javascript framework", "front end javascript frameworks", "javascript library", "javascript libraries"],
    tools: [["React", /\bR(?:eact|EACT)\b(?!\s+(?:Native|to|quickly|fast|well|calmly|under)\b)/], ["Vue", /\bV(?:ue|UE)\b(?!\s+(?:Cinemas?|Entertainment|International)\b)/],
      ["Angular", /\bAngular\b(?!\s+(?:cheilitis|momentum|velocity|acceleration|displacement|motion|frequency|resolution|position|deformity|gyrus)\b)/], ["Svelte", /\bSvelte\b/], ["Next.js", /\bNext\.?js\b/i]],
  },
  {
    asks: ["containers", "container", "containerisation", "containerization"],
    tools: [["Docker", /\bDocker\b(?!\s+at\b)/], KUBERNETES, ["Podman", /\bPodman\b/i]],
  },
  { asks: ["container orchestration"], tools: [KUBERNETES, ["Docker Swarm", /\bDocker Swarm\b/i]] },
  {
    asks: ["cicd", "cicd pipeline", "cicd pipelines", "ci", "ci pipeline", "ci pipelines", "continuous integration", "continuous delivery", "continuous deployment"],
    tools: [["GitHub Actions", /\bGitHub Actions\b/i], ["GitLab CI", /\bGitLab CI\b/i], ["CircleCI", /\bCircleCI\b/i], ["Travis CI", /\bTravis CI\b/i], ["TeamCity", /\bTeamCity\b/i],
      ["Azure Pipelines", /\bAzure Pipelines\b/i],
      // Also a surname: "Sarah Jenkins" is no pipeline.
      ["Jenkins", /\bJenkins(?=\s+(?:CI|pipelines?|jobs?|builds?|servers?)\b)|(?<=(?:[,:|/(]|\b(?:using|with|via|used))\s?)Jenkins(?=\s*(?:[,|/).;]|$))/]],
  },
  {
    asks: ["llm", "llms", "large language model", "large language models", "llm api", "llm apis", "large language model api", "large language model apis"],
    tools: [["Claude API", /\b(?:Anthropic|Claude)(?: Claude)? API\b/i], ["OpenAI API", /\bOpenAI (?:API|SDK)\b/i], ["Gemini API", /\bGemini API\b/i]],
  },
];

// Model makers, for a list that lost its commas on the way ("Claude OpenAI Gemini"). With the
// commas the matcher already takes any one of them. A first name or a star sign is not one.
const MAKERS: readonly { words: readonly string[]; tool: Tool }[] = [
  { words: ["claude", "anthropic"], tool: ["Claude", /\bAnthropic\b|\bClaude (?:API|SDK|Opus|Sonnet|Haiku|\d)|(?<=[,:|/(]\s?)Claude(?=\s*[,|/)])/] },
  { words: ["openai", "gpt"], tool: ["OpenAI", /\bOpenAI\b/i] },
  { words: ["gemini"], tool: ["Gemini", /\b(?:Google Gemini|Gemini (?:API|Pro|Flash|\d))/i] },
  { words: ["mistral"], tool: ["Mistral", /\bMistral (?:AI|API|\d)/i] },
  { words: ["llama"], tool: ["Llama", /\bLlama[ -]?\d/i] },
];
const MAKER_FILLER = new Set(["api", "apis", "sdk", "sdks", "model", "models", "llm", "llms", "or"]);

// ── The CV's side: lines that say the person has it ──────────────────────────
const NOT_HELD_RE =
  /\b(?:learning|studying|to\s+learn|to\s+develop|self-teaching|teaching\s+myself|(?:currently|now)\s+exploring|working\s+towards|would\s+(?:like|love)\s+to|beginner|(?:little|limited|minimal|basic)\s+(?:experience|exposure|knowledge|awareness|understanding|familiarity)|no\s+(?:\w+\s+)?experience|never\s+used|not\s+(?:yet|used|familiar)|haven't|have\s+not|unfamiliar|yet\s+to|lack|want(?:ing)?\s+to|hop(?:e|ing)\s+to|plan(?:ning)?\s+to|keen\s+to|eager\s+to|interested\s+in)\b/i;
const FIELD_OF_LEARNING_RE = /\b(?:machine|deep|reinforcement|supervised|unsupervised|federated|transfer|online)[ -]learning\b|\be-?learning\b/gi;
const DENIED_RE = /\b(?:no|not|non|never|except|excluding|aspiring|away from)[\s-]{1,3}$/i;
// "No AWS or Azure", "I don't use Docker", "never worked with AWS": the denial reaches past the next word.
const DENIAL_RE = /^(?:no|not|never|nor|neither|without|except|excluding|cannot|\w{2,8}n't)$/;
const DENIAL_ENDS_RE = /^(?:but|using|via|by|on|through|while|thanks|when|after|during)$/;
// "Not only AWS", "no downtime across Terraform changes": the tool was used.
const NOT_A_DENIAL_RE = /^(?:only|just|downtime|outages?|data|errors?|incidents?|loss|losses|manual|extra|additional|missed|failed|breaks?|disruption)\b/i;
// The other thing of the same name, told by the words around it.
const CINEMA_RE = /\b(?:cinemas?|films?|box office)\b/i;
const STAGE_RE = /\b(?:theatres?|theaters?|drama|directors?|award-winning|royal court)\b/i;
const PERSON_RE = /\b(?:referees?|references?|managers?|supervisors?)\b/i;
const LEARNING_HEADING_RE = /^\W*(?:currently |now )?(?:(?:learning|studying)(?: goals?| next| now)?|(?:next |skills )?to (?:learn|develop))\W*$/i;
const LINK_WORDS = new Set(["github", "gitlab", "bitbucket", "linkedin", "live", "demo", "link", "links", "repo", "repository", "code", "source", "website", "portfolio", "url", "and"]);
const HOSTS = new Set(["GitHub", "GitLab", "Bitbucket"]);

type Clause = { text: string; line: string; contact: boolean };

const isUrl = (word: string) => word.includes("://") || /\bwww\./i.test(word) || /\.(?:com|io|dev|org|net|app|me|co\.uk)(?:\/|\W*$)/i.test(word.slice(0, 200));

/** The clause without what it denies: "Python, no AWS or Azure" is "Python,". */
function withoutDenied(clause: string): string {
  let denied = false;
  const kept: string[] = [];
  const words = clause.split(" ");
  words.forEach((w, i) => {
    const word = w.toLowerCase().replace(/’/g, "'").replace(/^[(["']/, "").replace(/[,:)\]]$/, "");
    if (DENIAL_ENDS_RE.test(word)) denied = false;
    else if (DENIAL_RE.test(word) && !NOT_A_DENIAL_RE.test(words[i + 1] ?? "")) denied = true;
    if (!denied) kept.push(w);
    if (w.endsWith(")") || w.endsWith("),")) denied = false;
  });
  return kept.join(" ");
}

function clausesOf(text: string): Clause[] {
  const learnt = new Set(learningText(text).split("\n").map((l) => l.trim()).filter(Boolean));
  const out: Clause[] = [];
  let studying = false; // The line under a "Currently learning" heading, a single word included.
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const under = studying;
    studying = line.length < 60 && LEARNING_HEADING_RE.test(line);
    if (under || studying || learnt.has(line) || /^\W{0,5}(?:currently )?(?:learning|studying) /i.test(line)) continue;
    const all = line.replace(/\*\*/g, "").split(/\s+/);
    const words = all.filter((w) => !isUrl(w));
    const contact = words.length < all.length || words.some((w) => w.includes("@") || /^linkedin\W*$/i.test(w));
    let from = 0;
    words.forEach((w, i) => {
      if (i < words.length - 1 && !/[.!?;]$/.test(w)) return;
      const clause = words.slice(from, i + 1).join(" ");
      from = i + 1;
      if (!NOT_HELD_RE.test(clause.replace(FIELD_OF_LEARNING_RE, " "))) out.push({ text: withoutDenied(clause), line, contact });
    });
  }
  return out;
}

// "GitHub" at the end of a contact row or a project title is a link, not a skill.
function isLinkLabel(c: Clause): boolean {
  if (c.contact || /[—–(-]\s?(?:GitHub|GitLab|Bitbucket)\)?$/i.test(c.text)) return true;
  return c.text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).every((w) => LINK_WORDS.has(w));
}

function has([name, re]: Tool, clauses: readonly Clause[]): boolean {
  if (name === "Vue" && clauses.some((c) => CINEMA_RE.test(c.line))) return false;
  return clauses.some((c) => {
    // A browser driven to collect pages is not a test.
    if ((name === "Playwright" || name === "Selenium") && /\b(?:scrap(?:e|ed|er|ers|ing)|crawl\w*)\b/i.test(c.text)) return false;
    if (name === "Playwright" && STAGE_RE.test(c.line)) return false;
    if ((name === "Jenkins" || name === "Cassandra") && PERSON_RE.test(c.line)) return false;
    for (const m of c.text.matchAll(new RegExp(re.source, `${re.flags}g`))) {
      if (DENIED_RE.test(c.text.slice(Math.max(0, m.index - 12), m.index))) continue;
      if (HOSTS.has(name) && isLinkLabel(c)) continue;
      return true;
    }
    return false;
  });
}

// ── The advert's side ────────────────────────────────────────────────────────
// "advanced" and "expert" stay in the phrase on purpose: a tool's name does not show how well.
const LEAD = new Set(["strong", "solid", "good", "proven", "excellent", "experience", "experienced", "knowledge", "understanding", "familiarity", "familiar",
  "proficiency", "proficient", "expertise", "exposure", "working", "practical", "commercial", "hands", "on", "with", "of", "in", "using", "use", "a", "an", "the", "modern", "any", "based"]);
const TAIL = new Set(["experience", "skill", "skills", "knowledge", "tool", "tools", "tooling", "technology", "technologies", "system", "systems", "software",
  "expertise", "proficiency", "required", "essential", "preferred", "desirable"]);

function bare(phrase: string): string {
  const words = phrase.toLowerCase().split(/[^a-z0-9+#]+/).filter(Boolean);
  let from = 0;
  let to = words.length;
  // "Experience Cloud" is a Salesforce product, not experience of the cloud.
  while (from < to && LEAD.has(words[from]) && words.slice(from, to).join(" ") !== "experience cloud") from++;
  while (to > from && TAIL.has(words[to - 1])) to--;
  return words.slice(from, to).join(" ");
}

const names = (re: RegExp, text: string) => new RegExp(re.source, "i").test(text);

const OPEN_RE = /\b(?:such as|e\.?g\b|for example|like|etc)/i;

/** "SQL (Oracle)", "CI/CD (Bamboo)": the advert names its own tool in brackets, so no other tool answers it. */
function namesItsOwn(whole: string): boolean {
  if (OPEN_RE.test(whole)) return false;
  return whole.split("(").slice(1).some((part) => {
    const inside = part.split(")")[0];
    return /[A-Z]/.test(inside) && !inside.split(/[,/]|\b(?:and|or)\b/).some((x) => RULES.some((r) => r.asks.includes(bare(x))));
  });
}

/** The tool that proves one general phrase, or null. `whole` is the advert's full term. */
function provenBy(phrase: string, whole: string, clauses: readonly Clause[]): string | null {
  // "cloud platforms such as Azure": Azure is an example, any platform answers it.
  const open = OPEN_RE.test(whole);
  const text = phrase.split(/\b(?:such as|e\.?g\b|for example)/i)[0];
  for (const rule of RULES) {
    const asked = rule.tools.filter(([, re]) => names(re, whole));
    let ask = bare(text);
    // "AWS cloud infrastructure", "Git-based source control": the general part, for that tool.
    if (!rule.asks.includes(ask) && asked.length) ask = bare(asked.reduce((s, [, re]) => s.replace(new RegExp(re.source, "gi"), " "), text));
    if (!rule.asks.includes(ask)) continue;
    if (asked.length === 0 && namesItsOwn(whole)) continue;
    // "Cloud platforms (Azure)" asks for Azure, and AWS is not Azure. A Git host is Git.
    const pool = open || asked.length === 0 ? rule.tools : asked.some(([n]) => n === "Git") ? [...asked, GITHUB, GITLAB, BITBUCKET] : asked;
    const tool = pool.find((t) => has(t, clauses));
    if (tool) return tool[0];
  }
  return null;
}

const SPELLED_LLM_RE = /\blarge[ -]language[ -]models?\b/gi;
// "LLM" is also a law degree. It is a language model beside a word of that trade, or on a CV
// that has nothing to do with law or a degree on the same line.
const AI_RE = /\b(?:AI|RAG|prompt\w*|agents?|API|models?|fine-?tun\w*|LangChain|LlamaIndex|GPT\w*|OpenAI|Anthropic|Claude|Gemini|Python|chatbots?|embeddings?|inference)\b/i;
const LAW_RE = /\b(?:laws?|llb|solicitors?|barristers?|paralegal)\b/i;
const DEGREE_RE = /\b(?:LLM (?:in )?(?:international|corporate|commercial|human|european|tax|intellectual|maritime|banking)|master'?s?|universit\w*|college|distinction|merit)\b/i;

function sameThing(term: string, clauses: readonly Clause[]): string | null {
  const spelled = term.search(SPELLED_LLM_RE) >= 0;
  if (!spelled && !/\bllms?\b/i.test(term)) return null;
  const lawyer = clauses.some((c) => LAW_RE.test(c.line));
  const text = clauses
    .map((c) => (AI_RE.test(c.text) || !(lawyer || DEGREE_RE.test(c.line)) ? c.text : c.text.replace(/\bLLM\b/g, " ")).replace(SPELLED_LLM_RE, "LLM"))
    .join("\n");
  return matchNamedKeywords(text, [term.replace(SPELLED_LLM_RE, "LLM")]).matched ? (spelled ? "LLM" : "large language models") : null;
}

function anyMaker(term: string, clauses: readonly Clause[]): string | null {
  const words = term.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !MAKER_FILLER.has(w));
  const makers = MAKERS.filter((m) => m.words.some((w) => words.includes(w)));
  if (makers.length < 2 || !words.every((w) => MAKERS.some((m) => m.words.includes(w)))) return null;
  return makers.find((m) => has(m.tool, clauses))?.tool[0] ?? null;
}

const CHOICE_RE = /\b(?:(?:at least )?one(?: or more)? of|any(?: one)? of|(?:at least )?one or more)\b(?! (?:years?|months?|the (?:first|few|best|largest|leading|top))\b)/i;
const OR_SIMILAR_RE = /[,(]? ?\b(?:or|and) (?:similar|equivalent|comparable)(?: \w+){0,2}\)?$/i;
const MAX_TERM = 300;
// A list read option by option is a short term. In a sentence, "cloud" may be what is sold or audited.
const MAX_LIST_WORDS = 12;
const ABOUT_IT_RE = /\b(?:selling|sales|marketing|recruiting|auditing|vulnerabilities)\b/i;
const ONE_WORD_ASKS = new Set(["cloud", "testing", "container", "containers"]);

const tidy = (term: string) =>
  noBlobs(term).split(/\s+/).filter(Boolean).join(" ").replace(/\bCI ?\/ ?CD\b/gi, "cicd").replace(/\bA ?\/ ?B(?: ?\/ ?n)?\b/gi, "AB").replace(/\bPL\/SQL\b/gi, "PLSQL").replace(OR_SIMILAR_RE, "").replace(/^either /i, "").trim();

// Where the choice stops and a second requirement starts: "(Python, Bash) and Linux", "Python or Java, and Kafka".
const SECOND_RE = /\)[,;]? (?:and|plus|with)\b|;|\b(?:plus|with|as well as|along with|and (?:with|willingness|experience|knowledge|strong|good))\b/i;

const WISH_RE = /\b(?:ideally|preferably|bonus|nice to have)\b/i;

function readChoice(term: string): { options: string[]; second: string } | null {
  const t = tidy(term);
  const m = CHOICE_RE.exec(t);
  if (!m || bare(t.slice(0, m.index))) return null;
  const rest = t.slice(m.index + m[0].length);
  const all = rest.includes(":") ? rest.slice(rest.indexOf(":") + 1) : rest.replace(/^ ?(?:the following|the|these)\b/i, "");
  const list = all.split(WISH_RE)[0]; // What follows "ideally" is a wish, not a requirement.
  const either = list.search(/\bor\b/i);
  const and = either < 0 ? -1 : list.slice(either).search(/[,)]? and\b/i);
  const marked = list.search(SECOND_RE);
  const cuts = [marked, and < 0 ? -1 : either + and].filter((n) => n >= 0);
  const cut = cuts.length ? Math.min(...cuts) : list.length;
  const second = list.slice(cut).replace(/^[\s,;)]*(?:(?:and|plus|with|as well as|along with)\b\s*)*/i, "").trim();
  const options = list.slice(0, cut).split(/[,;/()]|\b(?:or|and)\b|&/i).map((o) => o.trim()).filter((o) => o && !/^(?:etc\.?|similar|others?|more|equivalent)$/i.test(o));
  return options.length ? { options, second } : null;
}

/** "One or more of the following: Python, Java and Go" → its options; null when it is no such list, or asks for more than the choice. */
export function choicesIn(term: string): string[] | null {
  const choice = readChoice(term);
  return choice && !choice.second ? choice.options : null;
}

/** null: not covered. "": named on the CV. Otherwise the name that covers it. */
function cover(term: string, whole: string, cv: string, clauses: () => readonly Clause[]): string | null {
  if (matchNamedKeywords(cv, [term]).matched) return "";
  const one = sameThing(term, clauses()) ?? anyMaker(term, clauses()) ?? provenBy(term, whole, clauses());
  if (one) return one;
  // The matcher's own examples (exampleLine), where no tool above is the reason: only on lines that say the person has it.
  const held = clauses().map((c) => c.text.replace(/\b(?:no|not|non|never|except|excluding)[ -]\S+/gi, " ")).join("\n");
  if (matchAtsKeywords(held, [term]).matched) return "";
  if (term.split(" ").length > MAX_LIST_WORDS) return null;
  // The matcher's own reading of a phrase: every half of an "and", any option of an "or".
  const halves = term.split(/ (?:and|&) /i).map((text) => ({ text, options: text.split(/[/,;()]|\bor\b/i).map((o) => o.trim()).filter(Boolean) })).filter((h) => h.options.length);
  if (halves.length < 2 && (halves[0]?.options.length ?? 0) < 2) return null;
  if (ABOUT_IT_RE.test(term)) return null;
  const own = namesItsOwn(whole);
  const by: string[] = [];
  for (const { text, options } of halves) {
    if (matchNamedKeywords(held, options).matched || (!own && matchAtsKeywords(held, options).matched)) continue;
    // "AWS and Azure cloud platforms" asks for both: a half is met by a tool it names itself.
    const asked = whole.includes("(") || OPEN_RE.test(whole) ? whole : text;
    // "Cloud or network security" is about security: one word before a longer option may lean on it.
    const leans = options.some((o) => o.split(" ").length > 2) || options[options.length - 1].includes(" ");
    let tool: string | null = null;
    for (const o of options) {
      if (options.length > 1 && leans && ONE_WORD_ASKS.has(o.toLowerCase())) continue;
      if ((tool = sameThing(o, clauses()) ?? provenBy(o, asked, clauses()))) break;
    }
    if (!tool) return null;
    if (!by.includes(tool)) by.push(tool);
  }
  return by.join(" and ");
}

// 100 letters in a row are no word (pasted code, a broken file), and the matcher is slow on them.
function noBlobs(text: string): string {
  return text.replace(/[A-Za-z0-9]{100,}/g, " ");
}

/** The report's match: every term lands in one list, in order, as in matchAtsKeywords. */
export function matchCoverage(cvText: string, keywords: unknown): Coverage {
  const cv = noBlobs(cvText || "");
  let read: Clause[] | null = null;
  const clauses = () => (read ??= clausesOf(cv));
  // Spaces are folded first: the matcher's own splitting is slow on a very long run of them.
  const flat = (k: string) => noBlobs(k).split(/\s+/).filter(Boolean).join(" ");
  const list = Array.isArray(keywords) ? keywords.filter((k): k is string => typeof k === "string" && k.trim() !== "") : [];
  const known = new Set(matchNamedKeywords(cv, list.map(flat)).matchedKeywords);
  const matchedKeywords: string[] = [];
  const missedKeywords: string[] = [];
  const by: [string, string][] = [];
  for (const k of list) {
    let tool: string | null = known.has(flat(k)) ? "" : null;
    if (flat(k).length > MAX_TERM) tool = matchAtsKeywords(cv, [flat(k)]).matched ? "" : null;
    else {
      const choice = readChoice(k);
      const term = tidy(k);
      // A choice is read by its options alone: the words "one or more" on a CV prove nothing.
      if (choice) {
        tool = null;
        for (const o of choice.options) if ((tool = cover(o, k, cv, clauses)) !== null) break;
        const second = tool !== null && choice.second ? cover(choice.second, choice.second, cv, clauses) : "";
        if (second === null) tool = null;
        else if (second && second !== tool) tool = tool ? `${tool} and ${second}` : second;
      } else if (tool === null || term !== flat(k)) tool = term ? cover(term, term, cv, clauses) : null;
    }
    (tool === null ? missedKeywords : matchedKeywords).push(k);
    if (tool) by.push([k, tool]);
  }
  return { matched: matchedKeywords.length, total: list.length, matchedKeywords, missedKeywords, coveredBy: Object.fromEntries(by) };
}

/** What covers a term the text does not name itself ("PostgreSQL" for "SQL"), or null. */
export function coveredByTool(text: string, term: string): string | null {
  const { coveredBy } = matchCoverage(text, [term]);
  return Object.hasOwn(coveredBy, term) ? coveredBy[term] : null;
}

/**
 * The evidence map as the free check SHOWS it: a "gap" that a tool on the CV covers is shown with
 * that line. For the screen only. The map the writing steps and the claims check read is
 * buildEvidenceMap's own, where the term stays a gap and may not be written.
 */
export function shownEvidence(map: EvidenceMap, cv: string, pool: string | null | undefined, registry: ClaimsRegistry | null | undefined): EvidenceMap {
  if (!map.items.some((i) => i.status === "gap")) return map;
  const { experience, projects, listed } = evidenceLines(cv, pool);
  // A line under "Currently learning" reads as a plain list by itself, so it is looked up in the whole text.
  const plain = (line: string) => line.replace(/\*\*/g, "").split(/\s+/).filter(Boolean).join(" ");
  const held = clausesOf(noBlobs([cv, pool ?? ""].join("\n"))).map((c) => plain(c.line)).join("\n");
  const level = (tool: string) => registry?.skills.find((s) => skillKey(s.name) === skillKey(tool))?.level;
  const places: [EvidenceStatus, SourceLine[]][] = [["experience", experience], ["project", projects], ["listed", listed]];
  const items = map.items.map((i) => {
    if (i.status !== "gap") return i;
    for (const [place, lines] of places) {
      for (const l of lines) {
        const tool = held.includes(plain(l.text)) ? coveredByTool(l.text, i.term) : null;
        const known = tool ? level(tool) : undefined;
        if (!tool || known === "learning") continue;
        const status: EvidenceStatus = place === "experience" && (known === "project" || known === "familiar") ? "project" : place;
        const text = l.text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
        return { ...i, status, evidence: text.length > 160 ? `${text.slice(0, 159)}…` : text, where: l.where };
      }
    }
    return i;
  });
  return { items };
}
