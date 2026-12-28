// Chooses the work a free cover letter tells: up to three of the applicant's own
// lines, each answering a duty in the advert. No AI. The advert decides what is
// chosen and never appears in the letter: two outside reviewers scored plain
// paragraphs above headings and above "you ask for ..." on 28 Dec.
import { TOPICS } from "./dutyRank.ts";

export type Proof = { id: string; text: string; paid: boolean; place: string };

const ITEM = /^\s*(?:[-*•·▪◦–]|\d{1,2}[.)])\s*/;
const OTHER_PART = /\b(?:benefits?|perks?|offer|rewards?|why|values|culture|interview|process|equal|equality|diversity|inclusion|inclusive|salary|compensation|package|apply|life at|get in return|about us|who we are|our (?:story|mission|team|company))\b/i;
const OPENS_WORK = /^(?:build|design|develop|write|maintain|own|deploy|test|debug|support|deliver|create|manage|lead|run|analy[sz]e|implement|improve|monitor|troubleshoot|investigate|collaborate|work|experience|knowledge)/i;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

const MAX_DUTIES = 80, MAX_PROOFS = 120; // a letter is made while the user waits
/** The advert's own duties and requirements, one per line, without its benefits or its story about itself. */
export function advertDuties(jd: string): string[] {
  const out: string[] = [];
  let skip = false;
  for (const raw of jd.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const text = line.slice(0, 400).replace(ITEM, "").replace(/\s+/g, " ").trim();
    if (out.length === MAX_DUTIES) break;
    if (!ITEM.test(line) && words(line) <= 9 && !/[.!,;]$/.test(line) && !(OPENS_WORK.test(line) && words(line) > 3)) {
      skip = OTHER_PART.test(line) && !/\byou(?:['’]ll| will| would)? (?:be )?(?:do|doing|bring|need|have)\b/i.test(line);
      continue;
    }
    if (!skip && (ITEM.test(line) || OPENS_WORK.test(line))) out.push(text);
  }
  return [...new Set(out)];
}

const NOT_A_TOOL = /^(?:an?|the|we|you|our|i|ai|ml|it|strong|good|experience|english|uk|eu|us|london|data|sales|apis?|rest|software|engineer(?:ing)?|cloud|web|product|build|msc|bsc)$/i;
const NAME = /[A-Z][\w.+#]*(?:\/[A-Z][\w.+#]*)*(?: [A-Z][\w.+#]*)*|\b(?:pandas|numpy|pytest|dbt|scikit-learn)\b/g;
/** Tools the advert's line and the work both name, written as names in both: "TypeScript", "CI/CD". */
export function sharedTools(duty: string, work: string): string[] {
  const has = (n: string) => new RegExp(`(?<![\\w.+#])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w+#])`, /^[a-z]/.test(n) ? "i" : "").test(work.replace(/^\S+/, ""));
  const said = duty.replace(/^\S+/, "").replace(/\((?:e\.g\.)?/g, ", ").match(NAME) ?? [];
  const named = said.map((n) => n.replace(/\.$/, "")).flatMap((n) => (has(n) ? [n] : n.split(/[ /]/).filter(has)));
  return [...new Set(named)].filter((n) => n.length > 1 && !NOT_A_TOOL.test(n));
}

const COMMON = new Set("the and for with from that this into our your their its are was were has have will can all any new more most other high highly across within using use used work working build built building team teams role project projects product products software system systems solution solutions service services develop developed developing development support ensure help make key full time every each also over under per through while where which who what when how not but both either them they than such including".split(" "));
const stem = (w: string) => w.replace(/(?:ations?|ings?|ed|es|s|ers?|or|ity|ities|e)$/, "");
const contents = new Map<string, Set<string>>();
function content(s: string): Set<string> {
  const known = contents.get(s);
  if (known) return known;
  if (contents.size > 500) contents.clear();
  const found = contentOf(s);
  contents.set(s, found);
  return found;
}
const contentOf = (s: string) => new Set((s.toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/g) ?? []).map((w) => w.replace(/[.-]+$/, "")).filter((w) => !COMMON.has(w)).map(stem).filter((w) => w.length > 2));

const AI = 2, PEOPLE = 8; // from PEOPLE on: documents, stakeholders, leading. Only at work, never a project's features.

// One noun in common is not the same work: "customer portal", "document generation", "test users".
const DONE_AS: Record<number, RegExp> = {
  5: /\b(?:tests?(?! (?:users?|scores?|results?|data))|testing|tested|pytest|playwright|qa)\b/i,
  8: /\b(?:wrote|written|document(?:ed|ing)|authored|specified|specifications?|acceptance criteria)\b/i,
  9: /\b(?:demonstrat\w*|present\w*|train\w*|advis\w*|support(?:ed|ing)|serve[ds]?|work\w* with|met|meetings?|gather\w*|answer\w*|founder|stakeholders?)\b/i,
  10: /\b(?:led|lead|leading|mentor\w*|coach\w*|managed|supervised)\b/i,
};
// In an advert these words are too wide to name the topic alone: "quality", "components".
const ASKS: Record<number, RegExp> = {
  4: /\b(?:front[ -]?end|react|ui|user interfaces?|dashboards?|design systems?)\b/i,
  5: /\b(?:tests?|testing|tested|qa|pytest|playwright)\b/i,
  8: /\b(?:document(?:s|ed|ing|ation)|specifications?|acceptance criteria|(?:business|technical) requirements)\b/i,
};
const CODING_TOOL = /\b(?:agentic|copilot|cursor|codex|claude|(?:ai|coding)[- ](?:assisted|coding|tools?|tooling|assistants?|agents?))\b/i;
const MODELS = /\b(?:llms?|rag|gen(?:erative )?ai|machine learning|ml|language models?|ai (?:services?|features?|systems?|pipelines?))\b/i;
const asks = (topic: number) => ASKS[topic] ?? TOPICS[topic];
const shares = (topic: number, duty: string, proof: Proof) => asks(topic).test(duty) && TOPICS[topic].test(proof.text)
  && (!DONE_AS[topic] || DONE_AS[topic].test(proof.text)) && (proof.paid || topic < PEOPLE)
  // Writing code with an assistant answers an advert about such tools, not one about building AI.
  && (topic !== AI || MODELS.test(proof.text) || CODING_TOOL.test(duty));

/** How closely this work answers this duty. Zero means it does not. */
export function fits(duty: string, proof: Proof): number {
  // What the duty names first is what it is about; the rest is its setting.
  const asked = TOPICS.map((_, i) => ({ i, at: duty.search(asks(i)) })).filter((t) => t.at !== -1).sort((a, b) => a.at - b.at);
  const topics = asked.reduce((sum, { i }, order) => sum + (shares(i, duty, proof)
    ? (order ? 2 : 4) + Number((proof.text.match(new RegExp(TOPICS[i].source, "gi")) ?? []).length > 1) : 0), 0);
  const have = content(proof.text);
  const shared = [...content(duty)].filter((w) => have.has(w)).length;
  const close = topics + Math.min(sharedTools(duty, proof.text).length, 3) * 3 + Math.min(shared, 3) * 2;
  return close >= 5 ? close : 0;
}

// Work that shows a skill or a named tool. A till job is honest work, but it does not open a letter for a developer.
const skilled = (proof: Proof) => TOPICS.slice(0, PEOPLE).some((t, i) => (DONE_AS[i] ?? t).test(proof.text)) || (proof.text.replace(/^\S+/, "").match(NAME) ?? []).some((n) => !NOT_A_TOOL.test(n));
// A result with a number and paid work persuade more; a very long line does less.
const strength = (proof: Proof) => (skilled(proof) ? 5 : 0) + Number(/\d/.test(proof.text)) * 3 + Number(proof.paid) * 3 - Math.max(0, Math.ceil((words(proof.text) - 26) / 8));
const paidFirst = (a: Proof, b: Proof) => Number(b.paid && skilled(b)) - Number(a.paid && skilled(a)) || Number(skilled(b)) - Number(skilled(a));
// Work the job title itself names comes first: Python and back-end work for a "Backend Engineer (Python)".
const titled = (role: string, proof: Proof) => Number(TOPICS.some((_, i) => shares(i, role, proof))) * 2 + Number(sharedTools(`x ${role}`, proof.text).length > 0) * 3;

/** Up to three lines, each for a different duty: paid work first, then the strongest. */
export function letterPoints<P extends Proof>(jd: string, all: readonly P[], role = "", max = 3): P[] {
  const proofs = all.slice(0, MAX_PROOFS);
  const pairs = advertDuties(jd).flatMap((duty, at) => proofs.flatMap((proof) => {
    const close = fits(duty, proof);
    // What an advert says first counts a little more.
    return close ? [{ at, proof, score: close + strength(proof) + titled(role, proof) - at * 0.15 }] : [];
  }));
  const chosen: typeof pairs = [];
  while (chosen.length < max) {
    const open = pairs.filter((pair) => !chosen.some((c) => c.at === pair.at || c.proof.id === pair.proof.id
      // One project once: its second line would only repeat its name.
      || (!pair.proof.paid && c.proof.place === pair.proof.place)));
    // Three lines from one place say less than work in two.
    const worth = (pair: (typeof pairs)[number]) => pair.score - 3 * chosen.filter((c) => c.proof.place === pair.proof.place).length;
    const best = open.reduce<(typeof pairs)[number] | undefined>((top, pair) => (!top || worth(pair) > worth(top) ? pair : top), undefined);
    if (!best) break;
    chosen.push(best);
  }
  return chosen.map(({ proof }) => proof).sort(paidFirst);
}

/** When the advert lists nothing the work answers: the two strongest lines, nearest to the advert's own words. */
export function bestWork<P extends Proof>(jd: string, all: readonly P[], role = ""): P[] {
  const proofs = all.slice(0, MAX_PROOFS), asked = content(jd.slice(0, 30_000));
  // A project the advert has nothing in common with only stands in for missing paid work of that kind.
  const enough = proofs.some((proof) => proof.paid && skilled(proof));
  // For a developer or an analyst, two pieces of such work leave no room for a till job.
  const craft = /\b(?:engineer|developer|programmer|software|data|scientist|designer|analyst)/i.test(role) && new Set(proofs.filter(skilled).map((proof) => proof.place)).size > 1;
  const ranked = proofs.filter((proof) => !craft || skilled(proof)).map((proof) => ({ proof, near: [...content(proof.text)].filter((w) => asked.has(w)).length }))
    .filter(({ proof, near }) => proof.paid || near > 0 || (!enough && skilled(proof)))
    .map(({ proof, near }) => ({ proof, score: near * 2 + strength(proof) + titled(role, proof) })).sort((a, b) => b.score - a.score).map(({ proof }) => proof);
  const [first] = ranked;
  const second = ranked.find((proof) => first && proof.id !== first.id && (proof.paid || proof.place !== first.place));
  return [first, second].filter((proof) => !!proof).sort(paidFirst);
}
