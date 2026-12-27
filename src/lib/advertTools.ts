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
