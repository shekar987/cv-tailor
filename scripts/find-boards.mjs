// A helper for growing src/lib/agent/employers.ts. The site never runs it. It asks each board's
// public address, as the daily refresh does, and says how many UK jobs it has and of what kind.
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/find-boards.mjs boards.txt
// One board a line: greenhouse|lever|ashby, its name in the address, then the company's name.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readBoard } from "../src/lib/agent/feed.ts";
import { ukOnly } from "../src/lib/agent/feedMatch.ts";

// The first line that fits decides, so a title counts once. A rough guide for choosing
// employers, never shown to a user.
const KINDS = [
  ["hr", /\b(?:recruit(?:er|ment|ing)|talent acquisition)\b/i],
  ["qa", /\b(?:QA|quality assurance|quality engineer|test(?:er| engineer| analyst| automation)|engineer in test|SDET)\b/i],
  ["sales", /\b(?:sales|pre-?sales|account (?:executive|manager|director)|business develop(?:ment|er)|partnerships?|[SB]DR|revenue (?:operations|enablement|manager))\b/i],
  ["support", /\b(?:customer (?:support|service|care|success|experience|operations)|client services?|support (?:engineer|specialist|agent|analyst|advisor|associate|executive|assistant)|help ?desk|service desk|contact centre)\b/i],
  ["software", /\b(?:software|developer|programmer|dev ?ops|SRE|full[- ]?stack|front[- ]?end|back[- ]?end|machine learning|(?:platform|infrastructure|cloud|security|network|systems|site reliability|ML|AI|mobile|iOS|Android|web|product|founding|forward deployed|solutions) (?:engineer|architect))\b/i],
  ["hr", /\b(?:HR|human resources|talent|people (?:partner|operations|ops|advisor|manager|team|coordinator|assistant|director|lead)|head of people|learning (?:and|&) development)\b/i],
  ["legal", /\b(?:legal|counsel|solicitor|paralegal|lawyer|barrister|company secretar(?:y|ial)|data protection)\b/i],
  ["design", /\b(?:designer|UX|UI|user research(?:er)?|art director|creative director|illustrator|animator|design (?:lead|director|manager))\b/i],
  ["marketing", /\b(?:marketing|SEO|PPC|social media|content|copywriter|communications|PR|public relations|brand|campaigns?|community manager|CRM|influencer)\b/i],
  ["finance", /\b(?:financ(?:e|ial)|account(?:ant|ing|s)|audit(?:or)?|tax|treasury|payroll|bookkeeper|FP&A|credit|actuar(?:y|ial)|investments?|billing)\b/i],
  ["data", /\b(?:data|analytics|business intelligence|BI|statistic(?:s|al|ian)|insights?)\b/i],
  ["product", /\bproduct (?:manager|owner|management|analyst|lead|director|operations|specialist|executive|assistant)\b|\bhead of product\b/i],
  ["health", /\b(?:nurse|nursing|clinical|clinician|doctor|GP|physician|pharmac(?:y|ist)|therapist|psycholog(?:y|ist)|medical|dent(?:al|ist)|midwife|healthcare|care (?:worker|assistant|coordinator)|physiotherapist|paramedic|veterinary|vet)\b/i],
  ["operations", /\b(?:operations|ops|logistics|supply chain|warehouse|procurement|buyer|merchandiser|planner|project (?:manager|coordinator|officer)|program(?:me)? (?:manager|coordinator|officer)|office manager|administrator|executive assistant|facilities)\b/i],
];

/** "Product Manager, Finance" is about product: what comes after a comma or a dash counts only when the start says nothing. */
export function kindOf(title) {
  for (const part of [title.split(/[,(|:]| [-–—] /)[0], title]) {
    const found = KINDS.find(([, words]) => words.test(part));
    if (found) return found[0];
  }
  return "";
}

/** UK jobs in a board's answer, and how many of their titles are about each kind of work. */
export function countBoard(postings) {
  const jobs = ukOnly(postings);
  const kinds = Object.fromEntries(["data", "product", "marketing", "design", "finance", "hr", "operations", "support", "sales", "qa", "health", "legal", "software"].map((kind) => [kind, 0]));
  for (const kind of jobs.map((job) => kindOf(job.title))) if (kind) kinds[kind]++;
  return { uk: jobs.length, kinds };
}

export function readLines(text) {
  const boards = [], unread = [];
  for (const line of text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"))) {
    const [source, slug, ...name] = line.split(/\s+/);
    if (["greenhouse", "lever", "ashby"].includes(source) && name.length) boards.push({ source, slug, company: name.join(" ") });
    else unread.push(line);
  }
  return { boards, unread };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { boards, unread } = readLines(readFileSync(process.argv[2], "utf8"));
  for (const line of unread) console.log(`Not a board: ${line}`);
  for (const [i, board] of boards.entries()) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 300));
    const name = `${board.source} ${board.slug} ${board.company}`;
    try {
      const { uk, kinds } = countBoard(await readBoard(board));
      console.log(`${name}: ${uk} UK jobs. ${Object.entries(kinds).map(([kind, n]) => `${kind} ${n}`).join(", ")}`);
    } catch (error) {
      console.log(`${name}: not read (${error.message})`);
    }
  }
}
