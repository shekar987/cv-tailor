import { BULLET } from "./cvLines.ts";
import { optionList, withoutLearning } from "./triage/jdTriage.ts";
import { TOOLS_LIST } from "./jd/rules.ts";
import { otherTool } from "./tailorSupport.ts";
import { skillKey } from "./claims.ts";

const tools = [...TOOLS_LIST, "Claude Code", "Cursor", "Copilot", "GitHub Copilot", "Power BI", "Excel", "Tableau",
  "CloudFormation", "Pulumi", "Datadog", "Grafana", "Postman", "Jupyter", "Snowflake", "dbt", "MCP", "Vercel", "Supabase"];
function toolPattern(tool: string) {
  return {
  tool, pattern: new RegExp("(?<![\\w+#])"+tool.replace(/[.*+?^$()|[\]\\]/g, "\\$&")+"(?![\\w+#])","i")
  };
}
const patterns = tools.map(toolPattern);

const choices = [...patterns, ...["Codex","Google Cloud"].map(toolPattern)];

const ordinaryWords = ["Go","Excel","Spring","Swift","Rust","Spark","Notion","Express","Cursor","React"];
export function advertQuote(text: string, tool: string) {
  const word = ordinaryWords.find(name => name.toLowerCase() === tool.toLowerCase());
  const pattern = word ? new RegExp(toolPattern(word).pattern.source) : toolPattern(tool).pattern;
  const line = text.split(/\r?\n/).map(line => line.replace(BULLET, "")).find(line => pattern.test(line) && !(word === "Go" && /^\s*Go the extra mile\b/i.test(line)))?.trim() ?? "";
  const from = Math.max(0, Math.min(line.search(pattern) - 60, line.length - 160));
  return line.slice(from, from + 160);
}

/** Every mention must allow an alternative. A separate requirement still needs an answer. */
export function coveredOption(text: string, tool: string, cv: string, supported: string[]) {
  const {pattern} = toolPattern(tool);
  const clauses = text.split(/[;\n]|[.!?](?=\s|$)/).filter(line => pattern.test(line));
  if (!clauses.length) return false;
  const own = withoutLearning(cv)+"\n"+supported.join("\n");
  return clauses.every(clause => {
    const line = clause.replace(/\bMicrosoft\s+Azure\b/gi,"Azure")
      .replace(/\(preferred\)/gi," ").replace(/\band\s*\/\s*or\b/gi,"or");
    if (!optionList(line) && !/\bor similar\b/i.test(line)) return false;
    const names = choices.flatMap(item => {
      const match = item.pattern.exec(line);
      return match ? [{...item, start:match.index,end:match.index+match[0].length}] : [];
    }).sort((a,b)=>a.start-b.start || b.end-a.end);
    const distinct = names.filter((item,i) => !i || item.start >= names[i-1].end);
    // A comma before "or" continues a list. A comma after it starts a new requirement.
    let start = 0;
    let choice = false;
    for (let i=0; i<distinct.length; i++) {
      const end = distinct[i].end;
      const gap = line.slice(end, distinct[i+1]?.start).trim();
      if (i+1 < distinct.length) {
        if (/^,?\s*(?:or|\/)$/i.test(gap)) { choice = true; continue; }
        if (gap === "," && !choice) continue;
      }
      const group = distinct.slice(start,i+1);
      if (group.some(item => pattern.test(item.tool))) {
        return (choice || /^,?\s*or similar\b/i.test(gap)) && group.some(item => item.pattern.test(own));
      }
      start = i+1;
      choice = false;
    }
    return false;
  });
}

/** At most this many "Have you used it?" questions for one job. */
export const MAX_TOOL_QUESTIONS = 2;

export function advertTools(jd: string, title: string, terms: string[], employer = "") {
  const hits: {tool: string; at: number}[] = [];
  const named = terms.filter(t => otherTool.test(t)).map(toolPattern);
  const candidates = [...patterns, ...named].sort((a,b) => b.tool.length-a.tool.length);
  for (const {tool,pattern} of candidates) {
    // The employer's own name or product is not a skill to ask about.
    if (pattern.test(title) || (employer && pattern.test(employer))) continue;
    const at = jd.search(pattern);
    if (at < 0 || hits.some(h => h.at <= at && at < h.at+h.tool.length)) continue;
    if (/^(Go|React|Express|Spring|Swift|Rust|Spark|Notion|Cursor|REST)$/i.test(tool) &&
        !terms.some(t => skillKey(t) === skillKey(tool))) continue;
    hits.push({tool,at});
  }
  return hits.sort((a,b) => a.at-b.at).map(h => h.tool);
}

// Tools the user said "Not yet" to, kept in this browser so the next advert does not ask again.
// They can add one at any time on My CV. A browser that blocks storage just asks again.
const NOT_YET = "jobhuntz:not-yet-tools";
export function notYetTools(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(NOT_YET) ?? "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(-200) : [];
  } catch { return []; }
}
export function rememberNotYet(tool: string) {
  try { localStorage.setItem(NOT_YET, JSON.stringify([...new Set([...notYetTools(), skillKey(tool)])].slice(-200))); } catch {}
}

/** What is left to ask for this job: never more than the limit, however many the advert names. */
export function toolQuestions(open: string[], answered: number): string[] {
  return open.slice(0, Math.max(0, MAX_TOOL_QUESTIONS - answered));
}
