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

export function advertTools(jd: string, title: string, terms: string[]) {
  const hits: {tool: string; at: number}[] = [];
  const named = terms.filter(t => otherTool.test(t)).map(toolPattern);
  const candidates = [...patterns, ...named].sort((a,b) => b.tool.length-a.tool.length);
  for (const {tool,pattern} of candidates) {
    if (pattern.test(title)) continue;
    const at = jd.search(pattern);
    if (at < 0 || hits.some(h => h.at <= at && at < h.at+h.tool.length)) continue;
    if (/^(Go|React|Express|Spring|Swift|Rust|Spark|Notion|Cursor|REST)$/i.test(tool) &&
        !terms.some(t => skillKey(t) === skillKey(tool))) continue;
    hits.push({tool,at});
  }
  return hits.sort((a,b) => a.at-b.at).map(h => h.tool);
}
