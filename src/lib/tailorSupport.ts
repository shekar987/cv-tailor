import { learningText, namesRequirement, skillKey, type ClaimsRegistry } from "./claims.ts";
import { impliedSkills } from "./defensibleSkills.ts";
import { addToolItem, parseSkillsBlock, toolItems } from "./skillsLines.ts";
import { SKILLS_SHAPE } from "./formatStyles/ids.ts";

export function jobTerms(input: unknown): string[] {
  const a = (input ?? {}) as Record<string, unknown>;
  const terms = [a.required_skills, a.top_15_ats_keywords, a.nice_to_have_skills]
    .flatMap(v => Array.isArray(v) ? v : [])
    .filter((v): v is string => typeof v === "string" && v.length <= 60 && !/[\n\r|<>]/.test(v))
    .map(v => v.trim()).filter(Boolean);
  return [...new Map(terms.map(t => [skillKey(t), t])).values()].slice(0,80);
}

export function supported(cv: string, registry: ClaimsRegistry | null, terms: string[]): string[] {
  const studying = learningText(cv);
  const skills = registry?.skills ?? [];
  const blocked = skills.filter(s => s.level === "learning").map(s => s.name);
  const safe = cv.split(/\r?\n/).filter(l => !studying.includes(l.trim()) &&
    !blocked.some(s => namesRequirement(l,s))).join("\n");
  const confirmed = skills.filter(s => s.confirmed && s.level !== "learning" && !namesRequirement(studying,s.name));
  const source = [safe,...confirmed.map(s=>s.name)].join("\n");
  const inferred = [...impliedSkills(source,blocked),...broaderTerms(source)];
  return terms.filter(t => !namesRequirement(studying,t) && !blocked.some(s => namesRequirement(t,s)) &&
    (namesRequirement(source,t) || inferred.some(i => skillKey(i) === skillKey(t))));
}

export function placeSkills(text: string, terms: string[], grouped: boolean) {
  const shape = grouped ? SKILLS_SHAPE.careerset : SKILLS_SHAPE.ukji;
  let out = text;
  if (terms.length && !parseSkillsBlock(out,shape).header) out = (out.trimEnd()+"\nTechnical Tools: ").trimStart();
  for (const t of terms) {
    const block = parseSkillsBlock(out,shape);
    if (!toolItems(block).some(i => skillKey(i) === skillKey(t))) out = addToolItem(block,t,null);
  }
  return out;
}

export function usage(text: string, terms: string[]) {
  return "used "+terms.filter(t => namesRequirement(text,t)).length+" of "+terms.length+" supported keywords";
}

export function confirmSkill(registry: ClaimsRegistry, name: string, level: ClaimsRegistry["skills"][number]["level"]) {
  const rest = registry.skills.filter(s => skillKey(s.name) !== skillKey(name));
  return {...registry, skills:[{name,level,confirmed:true,manual:true},...rest]};
}

export function plainLetterPrompt(prompt: string, projects: string[]) {
  return prompt.replace(/STRUCTURE — [^\n]*\n[\s\S]*?\nTRUTH:/,
    "STRUCTURE — Write 3 to 4 plain paragraphs, without headings, lists or a template introduction. "+
    "Open with the role, employer and strongest supported result. Give concrete evidence in the middle. "+
    "State an essential gap honestly if needed. Close with a short request and thanks. "+
    "Only mention projects in this CV list: "+JSON.stringify(projects)+".\n\nTRUTH:");
}

export function plainLetter(text: string, known: string[], selected: string[]) {
  const excluded = known.filter(n => n && !selected.some(s => skillKey(s) === skillKey(n)));
  return text.split(/\r?\n/).filter(line =>
    !/^\s*(?:Having read the job description|I have read the job description and feel)/i.test(line) &&
    !excluded.some(n => namesRequirement(line,n)))
    .map(line=>line.replace(/^\s*\d+[.)]\s+(?:[^:]{1,65}:\s*)?/,""))
    .join("\n").replace(/\n{3,}/g,"\n\n").trim();
}

export const basicGroups = {
  Office: ["Microsoft 365","Word","Excel","PowerPoint","Teams","Outlook","SharePoint"],
  Engineering: ["Git","Linux","unit testing","debugging","code review","REST","SQL","HTML","CSS","OOP","data structures","algorithms","system design"],
  "Ways of working": ["Agile","Scrum","documentation","stakeholder communication"],
  AI: ["prompt engineering","AI agents","tool calling","MCP","AI coding tools"]
};

export function suggestedBasics(cv: string) {
  const suggestions = supported(cv,null,Object.values(basicGroups).flat());
  if (/\b(?:MSc|BSc|degree).*(?:computing|computer science|software)/i.test(cv))
    suggestions.push("data structures","algorithms","OOP");
  if (/\bprojects?\b/i.test(cv)) suggestions.push("Git","debugging","documentation");
  return new Set(suggestions);
}

// Related wording can be searched in either direction. Only a concrete
// signal licenses a broader term, never the reverse or a sibling tool.
const closeTerms = [
  [["MCP","tool calling","Claude Code agents","n8n"],["AI agents","agentic workflows"]],
  [["LLM","LLMs","RAG"],["Generative AI"]],
  [["GitHub Actions"],["CI/CD"]],
  [["Docker"],["containers"]],
  [["Word","Excel","Teams"],["Microsoft 365"]]
] as const;

export function signalsFor(term: string): readonly string[] {
  return closeTerms.find(([,targets])=>targets.some(t=>skillKey(t)===skillKey(term)))?.[0] ?? [];
}

export function broaderTerms(source: string) {
  return closeTerms.flatMap(([signals,terms]) => signals.some(s =>
    ["Word","Excel","Teams"].includes(s)
      ? new RegExp("\\b"+s+"\\b").test(source) || namesRequirement(source,"Microsoft "+s)
      : namesRequirement(source,s)) ? [...terms] : []);
}
