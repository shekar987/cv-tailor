// Orders work bullets by the advert's main duties. Reorders only: no bullet is
// added, dropped or reworded, and jobs stay in date order.

const DUTIES = /^\W*(?:(?:key |main |core |your )?(?:responsibilities|duties)|what you(?:['’]ll| will)(?: be)? (?:do|doing|work on)|the role|about the role|role overview|your role|(?:in )?this role|day[ -]to[ -]day|a typical (?:day|week)|you will|you['’]ll)\W*$/i;
const HEADING = /^\W*[A-Z][^.!?]{1,60}:?\W*$/;
const ITEM = /^\s*[-*•·▪◦–]\s*/;

// The same work under its different names.
export const TOPICS: readonly RegExp[] = [
  /\b(?:incidents?|outages?|root[ -]causes?|troubleshoot\w*|diagnos\w*|debug\w*|triag\w*|investigat\w*|faults?|bugs?|(?:production|technical) (?:issues?|problems?|support)|health checks?)\b/i,
  /\b(?:databases?|(?<!(?:clients?|customers?|users?|guests?|patients?|general|incoming|inbound|first[- ]line)['’]? )quer(?:y|ies)|sql|postgres\w*|mysql|index(?:es|ing)|schemas?)\b/i,
  /\b(?:llms?|gen(?:erative )?ai|rag|prompts?|language models?|agents?|agentic|ai (?:tools?|tooling|coding|assistants?|models?|features?|systems?)|claude|copilot|codex|machine learning|ml)\b/i,
  /\b(?:apis?|microservices?|back[ -]?end|integrations?|webhooks?)\b/i,
  /\b(?:front[ -]?end|react|ui|user interfaces?|components?|dashboards?)\b/i,
  /\b(?:tests?|testing|tested|quality|qa|pytest|playwright)\b/i,
  /\b(?:ci\/cd|deploy\w*|releases?|pipelines?|infrastructure|terraform|docker|kubernetes)\b/i,
  /\b(?:security|secur(?:e|ed|ing)|auth\w*|encrypt\w*|access control)\b/i,
  /\b(?:document\w*|specifications?|requirements|acceptance criteria)\b/i,
  /\b(?:customers?|clients?|stakeholders?|founders?)\b/i,
  /\b(?:lead|led|leading|mentor\w*|coach\w*)\b/i,
];

const AI = 2;
const PEOPLE = 8; // documents, customers, leading

/** The advert's first five duties, in its own order; [] when it lists none. */
export function mainDuties(jd: string): string[] {
  const lines = jd.split(/\r?\n/).map((l) => l.trim());
  const start = lines.findIndex((l) => DUTIES.test(l));
  if (start === -1) return [];
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line) continue;
    if (!ITEM.test(line) && HEADING.test(line) && line.split(/\s+/).length <= 7 && out.length > 0) break;
    out.push(line.replace(ITEM, ""));
    if (out.length === 5) break;
  }
  return out;
}

// "AI" as work, not as the end of a product's name ("FraudGuard AI").
const about = (topic: number, text: string) =>
  text.search(TOPICS[topic]) !== -1 ? text.search(TOPICS[topic])
    : topic === AI ? text.search(/(?<!\b[A-Z][A-Za-z]+ )\bAI\b/) : -1;

/** How well a bullet answers the duties: what the advert says first counts most. */
export function dutyScore(text: string, duties: readonly string[], engineeringOnly = false): number {
  const advert = duties.join("\n");
  const order = TOPICS.map((_, i) => ({ i, at: about(i, advert) })).filter((t) => t.at !== -1 && !(engineeringOnly && t.i >= PEOPLE))
    // Engineering duties come before working with people, which most adverts open with.
    .sort((a, b) => Number(a.i >= PEOPLE) - Number(b.i >= PEOPLE) || a.at - b.at);
  const best = order.findIndex((t) => about(t.i, text) !== -1);
  return best === -1 ? 0 : order.length - best;
}

/** Each run of bullets, best duty first; equal bullets keep their order. */
export function rankByDuties(experience: string, jd: string): string {
  const duties = mainDuties(jd);
  if (!duties.length) return experience;
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    out.push(...run.map((line, i) => ({ line, i, s: dutyScore(line, duties) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.line));
    run = [];
  };
  const lines = experience.split("\n");
  // A wrapped bullet would lose its second line, so that text keeps its order.
  if (lines.some((l, i) => i > 0 && /^\s*[-*•]/.test(lines[i - 1]) && l.trim() && !/^\s*[-*•]/.test(l) && !/\||\b(?:19|20)\d\d\b/.test(l) && /^[\sa-z(]/.test(l))) return experience;
  for (const line of lines) {
    if (/^\s*[-*•]\s/.test(line)) run.push(line);
    else { flush(); out.push(line); }
  }
  flush();
  return out.join("\n");
}

export function projectOrder(rows: readonly {
  name?: string; tech?: string; bullets?: string[]; pinned?: boolean;
}[], jd: string): number[] {
  const duties = mainDuties(jd);
  return rows.map((row, i) => ({
    i, pinned: Number(!!row.pinned),
    score: dutyScore([row.name, row.tech, ...(row.bullets ?? [])].join(" "), duties, true), // A "customer portal" is not work with customers.
  })).sort((a,b) => b.pinned - a.pinned || b.score - a.score || a.i - b.i).map(row => row.i);
}
