// Skill names that are also everyday words (JH-199, 2 Jan 2027): "helped it go live", "the rest of
// the team", "access to the building", a job at Next or at Tesco Express. Read as skills, each of
// these put "used in paid work" on a skill the person had only tried in a project, and the CV could
// then say "experienced with Go". So for these names a job counts only where the word is written as
// a name. When in doubt the answer is no: the person can raise the level with one press, and a false
// claim on a CV is worse than a modest one.
import { BULLET, DATE_RANGE, jobHeaderLines, tidyGlyph, TITLE, verbFirst } from "./cvLines.ts";

// The capital makes these a name inside a sentence ("Wrote Go services").
const BY_CAPITAL = "canvas chef cursor dart excel express flask gin go helm hive jest karma less make mocha nest node notion outlook phoenix pig postman puppet rails react render rest ruby rust sage salt sketch slack spark spring storm swift unity vault word zoom";
// Here even the capital is common ("Marketing Teams", "Access Management"), so they must be an item in a list.
const BY_LIST = "access beam dash drift flow glue jasmine keynote linear material meteor monday next numbers pages parcel relay robot segment teams";
const WORDS = new Map<string, "capital" | "list">([...BY_CAPITAL.split(" ").map((w) => [w, "capital"] as const), ...BY_LIST.split(" ").map((w) => [w, "list"] as const)]);

/** The everyday word behind a skill: "React.js", "REST APIs", "Go (Golang)", "MS Excel". Null for every other skill. */
export function everydayWord(skill: string): string | null {
  const word = skill.trim().toLowerCase().replace(/\s*\([^()]*\)$/, "").replace(/^(?:microsoft|ms|apache|adobe)\s+/, "")
    .replace(/(?:[\s.]?js|\s+(?:programming|language|framework|library|services))$/, "").replace(/^rest(?:ful)?(?:\s+(?!assured\b).*)?$/, "rest");
  return WORDS.has(word) ? word : null;
}

// What no everyday sentence says, in capitals or not.
const OWN_FORM: Record<string, string> = {
  access: "access\\s+databases?", excel: "excel\\s+(?:spreadsheets?|sheets?|workbooks?|formulas?|macros?|files?)", go: "golang", monday: "monday\\.com",
  react: "react\\s+(?:native|router|query|hooks?|components?)", rest: "restful|rest\\s+(?:apis?|endpoints?)", spring: "spring\\s+(?:boot|mvc|security|cloud|batch|framework)",
};
// The same capital, another thing: "in Spring 2024", "Tesco Express", "Go Live", "Kubernetes Node".
const NOT_AFTER: Record<string, RegExp> = {
  express: /\b(?:American|Tesco|National|Federal|Daily|Sunday|Virgin|Inn)\s+$/i, node: /\b(?:Kubernetes|K8s|worker|master|cluster)\s+$/i,
  spring: /\b(?:in|during|since|this|last|next|early|late|each|every|by|of|until|the)\s+$/i,
};
const NOT_BEFORE: Record<string, RegExp> = {
  excel: /^\s+(?:London|Centre)\b/, go: /^\s+(?:Live|To[ -]Market|Ahead|Outdoors|Compare|Global|Beyond)\b/i, make: /^\s+UK\b/, node: /^\s+Exporter\b/i,
  spring: /^\s+(?:\d{4}|(?:Week|Term|Break|Intake|Insight|Semester|Collection|Sale|Statement)\b)/i, word: /^\s+of\b/i,
};
// A shop and a day of the week: only "Next.js" and "monday.com" are the tools.
const ONLY_OWN_FORM = /^(?:monday|next)$/;
// SWIFT moves money and GO Outdoors sells tents.
const NEVER_IN_CAPITALS = /^(?:go|swift)$/;
// "React front end for bookings" opens a bullet with the tool. For the other names that shape is too often a sentence.
const OPENS_WITH_TOOL = /^(?:flask|go|node|rails|react|rust)$/;
const BUILT = /^\s+(?:front[- ]?ends?|back[- ]?ends?|full[- ]?stack|(?:micro-?)?services?|apis?|components?|apps?|applications?|server|codebase|dashboards?|pipelines?)\b/i;

const SEPARATOR = "[,|/·•;&+]";
// "Excel, Teams and Word", "Tools: Access, Excel": an item between two others, with a real separator on one side.
const ITEM_BEFORE = /(?:^|[:,|/·•;(&+]|\band|\bor)\s*$/;
const ITEM_AFTER = new RegExp(`^\\s*(?:v?\\d[\\d.]*\\+?\\s*)?(?:$|${SEPARATOR}|\\)|(?:and|or)\\s+[A-Z])`);
const SEPARATED_BEFORE = new RegExp(`${SEPARATOR}\\s*$`), SEPARATED_AFTER = new RegExp(`^\\s*(?:v?\\d[\\d.]*\\+?\\s*)?${SEPARATOR}`);

// The work itself: no line that only names the employer or the job title ("Shift Manager, Tesco Express", "Postman | Royal Mail").
// A line under the job title stays when it says what was done, or lists tools: with a label, or three items and no title.
let last = { text: "", lines: [] as string[] };
function workLines(text: string): string[] {
  if (last.text === text) return last.lines;
  const all = text.split(/\r?\n/).map((line) => tidyGlyph(line).trim());
  const header = jobHeaderLines(all);
  const lines = all.filter((line, i) => line && (BULLET.test(line) || verbFirst(line) || !(DATE_RANGE.test(line) || (header[i] && !/^[^:]{1,40}:/.test(line) && (TITLE.test(line) || line.split(/[,|·•;]/).length < 3)))))
    .map((line) => line.replace(BULLET, ""));
  last = { text, lines };
  return lines;
}

/** Does this text of paid work write the everyday word as the name of the tool? */
export function writtenAsName(text: string, word: string): boolean {
  const lines = workLines(text);
  const own = new RegExp(`\\b(?:(?:microsoft|ms|apache|adobe)\\s+${word}|${word}[\\s.]?js${OWN_FORM[word] ? "|" + OWN_FORM[word] : ""})\\b`, "i");
  if (lines.some((line) => own.test(line))) return true;
  if (ONLY_OWN_FORM.test(word)) return false;
  const forms = [...(word === "rest" ? [] : [word[0].toUpperCase() + word.slice(1)]), ...(NEVER_IN_CAPITALS.test(word) ? [] : [word.toUpperCase()])];
  const name = new RegExp(`(?<![\\w.+#-])(?:${forms.join("|")})(?![\\w+#]|['’]\\w|-(?!based\\b)\\w)`, "g");
  return lines.some((line) => [...line.matchAll(name)].some((m) => {
    const before = line.slice(0, m.index), after = line.slice(m.index + m[0].length);
    if (NOT_AFTER[word]?.test(before) || NOT_BEFORE[word]?.test(after)) return false;
    const item = ITEM_BEFORE.test(before) && ITEM_AFTER.test(after) && (SEPARATED_BEFORE.test(before) || SEPARATED_AFTER.test(after));
    // In a line of capitals the capital says nothing.
    if (WORDS.get(word) === "list" || !/[a-z]/.test(line)) return item;
    // The first word of a sentence has a capital anyway, so there a list or what was built must follow.
    const opens = !before.trim() || /[.!?:]\s*$/.test(before);
    return !opens || word === "rest" || /^-based\b/.test(after) || ITEM_AFTER.test(after) || (OPENS_WITH_TOOL.test(word) && BUILT.test(after));
  }));
}
