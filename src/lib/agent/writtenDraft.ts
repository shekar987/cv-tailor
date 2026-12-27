// A place to start for a written answer (JH-115): the user's own CV lines that the question is
// about, in the first person. Nothing is made up. It is offered, never filled in by itself: the
// user presses, reads, changes. "Why us?" gets nothing, because no line of a CV answers that.
import { bulletToFirstPerson } from "../letterFromEvidence.ts";
import { tokens } from "../bulletIds.ts";

/** Health, checks, money and visas are never started for the user. */
const PRIVATE = /\b(?:disab\w*|adjustments?|health|medical|convict\w*|criminal|dbs|visa|sponsor\w*|right[- ]to[- ]work|salary|pay|notice|referr?(?:ed|al)?|referees?|references?|circumstances|suitability|equal\w*|ethnic\w*|gender)\b/i;
const INTEREST = /\b(?:why|motivat\w*|interest(?:s|ed)?|attract\w*|appeal\w*|excit\w*|dr(?:ew|aws?) you|what makes you|cover(?:ing)? letter|looking for)\b/i;
const PROJECT = /\bproject\b|\bproud\w*/i;
const WORK = /\b(?:experience|project|examples?|achiev\w*|describe|tell us|skills?|worked (?:on|with)|built|proud\w*|challeng\w*|problem|time when|situation|used?)\b/i;
const VERB = /^(?:[A-Z][a-z]+ed|Built|Wrote|Led|Made|Cut|Ran|Kept|Set|Won|Taught|Grew|Took|Gave|Held|Brought|Found|Began|Drove)\b/;
const SMALL = new Set("a an and are as at be by do for from have how in is it me of on or our tell that the this to us was we were what when which with you your please describe example examples experience most use used using regularly extent production worked work working core stack time team role system years do does into ".split(" "));

/** The limit the question names, in words. Characters count as about six to a word. */
export function wordLimit(label: string): number {
  const words = /\b(\d{2,4})\s*[- ]?words?\b/i.exec(label), letters = /\b(\d{3,5})\s*[- ]?char(?:acter)?s?\b/i.exec(label);
  return Math.min(words ? Number(words[1]) : letters ? Math.floor(Number(letters[1]) / 6.5) : 150, 300);
}
const count = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** Whole sentences only, as many as fit. */
function fit(sentences: string[], limit: number): string {
  const kept: string[] = [];
  for (const sentence of sentences) {
    if (count([...kept, sentence].join(" ")) > limit) break;
    kept.push(sentence);
  }
  return kept.join(" ");
}

const own = (words: Set<string>, line: string) => [...new Set(tokens(line))].filter((word) => words.has(word)).length;
const telling = (text: string) => new Set(tokens(text).filter((word) => word.length > 1 && !SMALL.has(word)));

/** `work`: the bullets of the finished CV that passed every check. `projects`: the same, project by project. */
export function writtenDraft(label: string, { work, projects, jobText }: { work: readonly string[]; projects: readonly (readonly string[])[]; jobText: string }): string | null {
  if (PRIVATE.test(label) || INTEREST.test(label)) return null;
  const limit = wordLimit(label), asked = telling(label), job = telling(jobText);
  const say = (lines: string[]) => { const text = fit(lines.map(bulletToFirstPerson), limit); return count(text) > 5 ? text : null; };
  if (PROJECT.test(label)) {
    // One project, told in its own order. Lines from several would not be a project.
    const best = projects.map((lines) => lines.filter((line) => VERB.test(line))).filter((lines) => lines.length > 1)
      .sort((a, b) => own(asked, b.join(" ")) * 4 + own(job, b.join(" ")) - own(asked, a.join(" ")) * 4 - own(job, a.join(" ")))[0];
    return best ? say(best.slice(0, 3)) : null;
  }
  if (!WORK.test(label)) return null;
  const fits = [...new Set([...work, ...projects.flat()])].filter((line) => VERB.test(line) && own(asked, line) > 0);
  return say(fits.map((line, i) => ({ line, i, score: own(asked, line) * 4 + own(job, line) })).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 3).map((row) => row.line));
}
