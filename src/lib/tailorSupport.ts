import { alternatives } from "./finishEvidence.ts";
import { splitSentences } from "./speechText.ts";
import { finishLetter, letterIsComplete } from "./letterReady.ts";
export { letterIsComplete } from "./letterReady.ts";
import { buildLetterFromEvidence, roleNames, type LetterFromEvidenceInput } from "./letterFromEvidence.ts";
import { finishWording, type RetiredClaim } from "./retiredClaims.ts";
import { isPracticePhrase } from "./formatRules.ts";
import { sectionsOf, learningText, namesRequirement, skillKey, type ClaimsRegistry } from "./claims.ts";
import { impliedSkills } from "./defensibleSkills.ts";
import { BULLET_RE, projectFacts } from "./evidenceMap.ts";
import { parseMasterExperience } from "./bulletIds.ts";
import type { RepairSections } from "./claimRepair.ts";
import { groupFor, keepToolItems, addToolItem, parseSkillsBlock, toolItems } from "./skillsLines.ts";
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
  return [...new Set(terms.flatMap(alternatives))].filter(t => !namesRequirement(studying,t) && !blocked.some(s => namesRequirement(t,s)) &&
    (namesRequirement(source,t) || inferred.some(i => skillKey(i) === skillKey(t))));
}

const jobLabel = /\b(?:engineer|developer|programmer|architect|analyst|manager|consultant|designer|specialist|officer|lead|intern|scientist)$|^(?:software|full[ -]?stack|front[ -]?end|back[ -]?end|web|application|mobile) (?:engineering|development)$/i;
export const otherTool = /^(?:C[+#]+|F#|\.NET|Microsoft (?:365|Office|Teams|Excel|Word|PowerPoint)|Visual Studio(?: Code)?|VS Code|Office 365|Excel|Word|PowerPoint|Teams|Outlook|SharePoint|Power BI|Tableau|Figma|Jira|Confluence|Slack|Notion|GitHub|GitLab|Bitbucket|Vim|IntelliJ IDEA|n8n|Zapier|Salesforce|SAP|MATLAB|R|(?:Apache )?(?:Kafka|Spark|Airflow)|RabbitMQ)$/i;

function addGroupedTerm(text: string, term: string, masterTools: Set<string>) {
  const block = parseSkillsBlock(text, SKILLS_SHAPE.careerset);
  const parts = term.split(/\s+(?:and|&)\s+/i).map(p => p.replace(/\s+practices?$/i, ""));
  const present = [...toolItems(block), ...(block.competencies?.items ?? [])].map(skillKey);
  if (jobLabel.test(term) || parts.every(p => present.includes(skillKey(p)))) return text;

  const group = groupFor(term, block.shape.groups);
  if (isPracticePhrase(term) || /\bcommunication$/i.test(term) || parts.length > 1 ||
      (group === "Other" && !otherTool.test(term) && !masterTools.has(skillKey(term)))) {
    if (!block.competencies) return ("Functional Competencies: " + term + "\n" + text).trimEnd();
    const lines = [...block.lines];
    const {index, prefix, items} = block.competencies;
    lines[index] = prefix + [...items,term].join(" | ");
    return lines.join("\n");
  }
  const withHeader = block.header ? block : parseSkillsBlock((text.trimEnd()+"\nTechnical Tools:").trimStart(),block.shape);
  return addToolItem(withHeader, term, group);
}


export function placeSkills(text: string, terms: string[], grouped: boolean, masterCv = "") {
  const shape = grouped ? SKILLS_SHAPE.careerset : SKILLS_SHAPE.ukji;
  let out = text;
  const original = parseSkillsBlock(text,shape);
  if (grouped && toolItems(original).some(i=>/^sql$/i.test(i))) {
    out = keepToolItems(original,new Set(toolItems(original).filter(i=>!/^sql$/i.test(i))));
    terms = ["SQL",...terms.filter(t=>!/^sql$/i.test(t))];
  }
  if (grouped) {
    const tools = sectionsOf(masterCv).skills.filter(l => !/competenc/i.test(l))
      .flatMap(l => l.replace(/^.*?:/, "").split(/[,|;]/)).map(t => skillKey(t.trim()));
    const masterTools = new Set(tools);
    const compound = (term: string) => Number(/\s+(?:and|&)\s+/i.test(term));
    for (const term of [...terms].sort((a,b) => compound(a) - compound(b))) out = addGroupedTerm(out, term, masterTools);
    return out;
  }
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
  return text.split(/\r?\n/).map(line => {
    const body = line.replace(/^\s*\d+[.)]\s+(?:[^:]{1,65}:\s*)?/,"");
    return splitSentences(body).filter(sentence =>
      !/^(?:Having read the job description|I have read the job description and feel)/i.test(sentence) &&
      !excluded.some(n => namesRequirement(sentence,n))).join(" ");
  }).join("\n").replace(/\n{3,}/g,"\n\n").trim();
}

export function recoverLetter(sections: Parameters<typeof finishWording>[0], input: Omit<LetterFromEvidenceInput, "evidence"> & {
  known: string[]; selected?: string[]; rules: readonly RetiredClaim[];
  evidence?: LetterFromEvidenceInput["evidence"];
  keepPlacementNames?: boolean;
  checkLetter?: (letter: string) => string;
}) {
  const finish = (value: typeof sections) => {
    const coverLetter = input.checkLetter ? input.checkLetter(value.coverLetter ?? "") : value.coverLetter;
    const checked = finishWording({...value, coverLetter}, input.rules);
    checked.coverLetter = finishLetter(checked.coverLetter, input.whyCompany, value.coverLetter, !input.keepPlacementNames);
    return checked;
  };
  const draft = finish(sections);
  if (letterIsComplete(draft.coverLetter, input.whyCompany) || !input.roleTitle || !input.companyName) return draft;
  const evidence = (input.evidence ?? parseMasterExperience(input.cvText).flatMap(role =>
    role.bullets.map(b => ({id:b.id, bulletText:b.text, roleTitle:roleNames(role.header).title, employer:roleNames(role.header).employer}))
  )).filter(b => plainLetter(b.bulletText, input.known, input.selected ?? []));
  if (!evidence.length) return draft;
  const built = buildLetterFromEvidence({...input, evidence}, true);
  if (!built.sentences.some(s => s.kind === "evidence")) return draft;
  let filtered = plainLetter(built.letter, input.known, input.selected ?? []);
  const reason = input.whyCompany?.trim();
  if (reason && draft.coverLetter.split("\n").includes(reason) && !filtered.split("\n").includes(reason)) {
    const paragraphs = filtered.split("\n\n");
    paragraphs.splice(2, 0, reason);
    filtered = paragraphs.join("\n\n");
  }
  const retry = finish({...sections, coverLetter:filtered});
  return letterIsComplete(retry.coverLetter, input.whyCompany) ? retry : draft;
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
  if (/\bprojects?\b/i.test(cv)) suggestions.push("debugging","documentation");
  return new Set(suggestions);
}

// Related wording can be searched in either direction. Only a concrete
// signal licenses a broader term, never the reverse or a sibling tool.
const closeTerms = [
  [["MCP","tool calling","Claude Code agents","n8n"],["AI agents","agentic workflows"]],
  [["LLM","LLMs","RAG"],["Generative AI"]],
  [["GitHub Actions"],["CI/CD"]],
  [["Docker"],["containers"]],
  [["Word","Excel","Teams","Outlook"],["Microsoft 365"]]
] as const;

export function signalsFor(term: string): readonly string[] {
  return closeTerms.find(([,targets])=>targets.some(t=>skillKey(t)===skillKey(term)))?.[0] ?? [];
}

export function broaderTerms(source: string) {
  return closeTerms.flatMap(([signals,terms]) => signals.some(s =>
    namesRequirement(source,s)) ? [...terms] : []);
}

const key = (s:string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
const bullet = /^\s*[-•*]\s+/;

// Keep adjacent header lines together even when the dates come first.
function jobBlocks(text:string) {
  const blocks: {header:string[], lines:string[]}[] = [];
  for (const line of text.split("\n")) {
    let current = blocks.at(-1);
    if (!current || (current.lines.length && line.trim() && !bullet.test(line))) {
      current = {header:[],lines:[]};
      blocks.push(current);
    }
    (bullet.test(line) || current.lines.length ? current.lines : current.header).push(line);
  }
  return blocks;
}

function roleScore(header:string, master:string) {
  if (key(header) === key(master)) return 4;
  const dates = (s:string) => s.match(/\b(?:19|20)\d\d\b|present/gi)?.join("").toLowerCase();
  const parts = header.replace(/\*\*/g,"").replace(/\b(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d\d\b|\bpresent\b/gi,"|").split(/[|,\t\n]|\s+[-–—]\s+|\s+at\s+/i)
    .map(p=>p.trim()).filter(p=>key(p));
  const words = (s:string) => " "+s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()+" ";
  const shared = parts.filter(p=>words(master).includes(words(p)));
  const sameDates = dates(header) && dates(header) === dates(master);
  // A shared title and dates alone cannot identify an employer.
  const title = /\b(engineer|developer|manager|analyst|consultant|designer|intern|lead|assistant|architect|scientist|director|officer|specialist)\b/i;
  if (!shared.some(p=>!title.test(p))) return 0;
  return shared.length >= 2 || sameDates ? shared.length + Number(!!sameDates) : 0;
}

// Keep unknown layouts available as a last resort without treating a
// skills list, qualification or personal statement as work evidence.
function anchorSources(cv:string, names:string[]) {
  const parts = { work:[] as string[], projects:[] as string[], profile:[] as string[], other:[] as string[] };
  let section: keyof typeof parts | "skip" = "other";
  const lines = cv.split(/\r?\n/);
  for (const [index,raw] of lines.entries()) {
    const line = raw.replace(/\*\*/g,"").trim();
    const heading = line.replace(/:$/,"").trim();
    if (/^(?:(?:work|professional|employment|relevant) )?experience$|^(?:work|employment|employment history|work history|career(?: history)?|professional background|roles|placements?(?: and work)?|internships?)$/i.test(heading)) {
      section="work";
      continue;
    }
    if (/^(?:(?:personal|selected|key|side) )?projects?$|^(?:side builds|portfolio)$/i.test(heading)) {
      section="projects";
      continue;
    }
    const profile = /^(?:(?:professional|career|personal) )?(?:summary|profile|objective|about me)(?:\s*:\s*(.*)|$)/i.exec(line);
    if (profile) {
      section="profile";
      if (profile[1]) parts.profile.push(profile[1]);
      continue;
    }
    if (/^(?:(?:technical|key|core|professional|soft|hard) )?(?:skills|technologies|tools|competencies|technical stack|tech stack|education|academic background|qualifications|certifications?|interests|(?:currently )?(?:learning|studying))\s*(?::|$)/i.test(line)) {
      section="skip";
      continue;
    }
    // Unknown headings need no title dictionary. A comma-separated job
    // followed by bullets can carry its dates on the next line or omit them.
    if (section!=="projects" && !bullet.test(line) &&
        !/\b(?:degree|university|college|bsc|msc|phd|beng|meng|diploma)\b/i.test(line)) {
      const year = /\b(?:19|20)\d\d\b/;
      const datedRole = year.test(line) &&
        (/\|.*\|/.test(line) || /\b(?:engineer|developer|analyst|manager|intern|consultant)\b/i.test(line));
      const commaHeader = /^[^,]+,\s*\S/.test(line) && !/[.!?]$/.test(line);
      if (commaHeader) {
        const next = lines.slice(index+1,index+6).filter(l=>l.trim());
        const datesBelow = year.test(next[0] ?? "") && !bullet.test(next[0]);
        if (bullet.test(next[datesBelow ? 1 : 0] ?? "") &&
            (year.test(line) || datesBelow || index>0 && !/skills\s*:?$/i.test(lines[index-1].trim()))) {
          section="work";
        }
      }
      if (datedRole) section="work";
    }
    // Any dated block that leads into bullets is a job, whatever its title,
    // layout or heading. Education blocks are the exception.
    if (section!=="projects" && section!=="work" && line && !bullet.test(line) && !/[.!?]$/.test(line)) {
      const ahead = lines.slice(index,index+7).filter(l=>l.trim());
      const first = ahead.findIndex(l=>bullet.test(l));
      const block = first>0 ? ahead.slice(0,first).join("\n") : "";
      if (/\b(?:19|20)\d\d\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? '?\d\d\b/i.test(block) &&
          !/\b(?:degree|university|college|school|academy|bsc|ba|msc|ma|mba|phd|beng|meng|diploma|btec|gcses?|a[- ]levels?|certificat\w*|course|bootcamp)\b/i.test(block)) section="work";
    }
    if (section==="skip" || learningText(line)) continue;
    if (section==="projects") {
      const [label] = line.split(/:\s+/);
      const name = names.find(n=>n && key(n)===key(label));
      if (name) {
        parts.projects.push("",line);
        continue;
      }
    }
    parts[section].push(raw);
  }
  return {
    work:parts.work.join("\n").replace(/\*\*/g,""),
    projects:parts.projects.join("\n"),
    profile:parts.profile.map(l=>l.replace(bullet,"").trim()).filter(Boolean).join(" "),
    other:parts.other.join("\n")
  };
}

export function anchor(cv:string, registry:ClaimsRegistry|null, terms:string[], names:string[], sections:RepairSections, pool=""):RepairSections {
  const sources = anchorSources(cv,names);
  const normalized = "EXPERIENCE\n"+sources.work+"\nPROJECTS\n"+sources.projects;
  const facts = projectFacts(normalized,pool);
  // Short unadorned titles can look like section headings to the general parser.
  const projectLines = normalized.split(/^PROJECTS$/m)[1]?.split("\n") ?? [];
  // Evidence text also includes descriptions and pool entries. Only marked
  // bullets from the CV itself are eligible for restoration.
  const cvBullets = new Map<string,string[]>();
  let owner = "";
  for (const line of projectLines) {
    const heading = line.replace(/\*\*/g,"").trim();
    const [prefix,...detail] = heading.split(/:\s+/);
    const label = prefix.split(/\s[—–|·]\s|\s\(|\s{2,}/)[0];
    const title = names.find(n=>n && key(n)===key(heading))
      ?? names.find(n=>n && key(n)===key(label));
    if (title) {
      owner=title;
      // Inline descriptions support claims but are not original bullets.
      if (detail.length) {
        const entry = facts.projects.find(p=>key(p.name)===key(owner));
        const text = detail.join(": ");
        if (entry) entry.text+="\n"+text;
        else facts.projects.push({name:owner,text});
      }
      continue;
    }
    if (!line.trim()) continue;
    if (!BULLET_RE.test(heading)) { owner=""; continue; }
    if (!owner) continue;
    const original = heading.replace(BULLET_RE,"").trim();
    if (!original) continue;
    const list = cvBullets.get(key(owner)) ?? [];
    list.push(original);
    cvBullets.set(key(owner),list);
    let entry = facts.projects.find(p=>key(p.name)===key(owner));
    if (!entry) { entry={name:owner,text:""}; facts.projects.push(entry); }
    entry.text+="\n"+line;
  }
  const work = sources.work;
  const marked = jobBlocks(work).filter(b=>b.lines.length).map(b=>({
    header:b.header.filter(l=>l.trim()).slice(-3).join("\n"),
    lines:b.lines.filter(l=>bullet.test(l))
  }));
  const roles = marked.length ? marked : parseMasterExperience(normalized).map(r=>({
    header:r.header, lines:r.bullets.map(b=>"- "+b.text)
  }));
  const paid = roles.map(r=>r.lines.join("\n")).join("\n") || facts.paidWork;
  const allProjects = facts.projects.map(p=>p.text).join("\n");
  const fallback = paid.trim() || allProjects.trim() ? "" : [sources.other,work,sources.projects].join("\n");
  const manual = registry?.skills.filter(s=>s.manual || s.level==="familiar").map(s=>s.name) ?? [];
  const watched = [...new Set([...terms,...manual])];
  const supportedBy = (source:string) => {
    const allowed = new Set(source.trim() ? supported(source,null,watched) : []);
    return (line:string) => watched.every(t=>allowed.has(t) || !namesRequirement(line,t));
  };
  const evidence = [paid,allProjects,fallback].join("\n");
  const acceptsSummary = supportedBy(evidence);
  const sentences = sections.summary.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  let summary = sentences.filter(acceptsSummary).join(" ");
  if (!summary) {
    summary = sources.profile;
    // A rejected qualifier can leave a complete role description.
    for (const sentence of sentences) {
      if (summary) break;
      const role = sentence.match(/^(.+?\b(?:engineer|developer|analyst|manager|consultant|designer|graduate|specialist))\s+(?:with|using|experienced in|specialising in)\b/i)?.[1];
      if (role && acceptsSummary(role)) summary = role+".";
    }
    if (!summary) {
      const original = evidence.split("\n").find(l=>bullet.test(l) && acceptsSummary(l));
      const prose = evidence.split("\n").find(l=>/\w+\s+\w+/.test(l) &&
        !/@|https?:|www\.|\d[\d ()+-]{7,}/i.test(l) && acceptsSummary(l));
      const line = original || prose || roles[0]?.header.split(/[|,\n]/)[0];
      if (line) summary = line.replace(bullet,"").trim().replace(/([^.!?])$/,"$1.");
      // A skills-only CV supports a list, never a claim of work experience.
      const listed = cv.replace(/\*\*/g,"").trim().match(/^(?:technical\s+)?skills\s*(?::\s*|\r?\n)([^\r\n]+)$/i)?.[1]?.trim();
      if (!summary && listed) summary = "Skills include "+listed.replace(/[.]+$/,"")+".";
    }
  }
  const experience = jobBlocks(sections.experience).flatMap(({header,lines})=>{
    const label = header.filter(l=>l.trim()).slice(-3).join("\n");
    const scores = roles.map(r=>roleScore(label,r.header));
    const best = Math.max(0,...scores);
    const matches = roles.filter((_,i)=>best && scores[i]===best);
    const own = matches.length===1 ? matches[0].lines : undefined;
    const source = own?.join("\n") || paid || fallback;
    const accepts = supportedBy(source);
    const kept = lines.filter(l=>!bullet.test(l) || accepts(l));
    // Replace rejected transfers with unused original bullets before claimRepair.
    const originals = own?.filter(l=>!kept.some(k=>key(k)===key(l))) ?? [];
    return [...header,...kept,...originals.slice(0,lines.length-kept.length)];
  }).join("\n");
  const projects: Record<string,string[]> = {};
  for (const [id,bullets] of Object.entries(sections.projects)) {
    const name = names[Number(id)];
    const matches = facts.projects.filter(p=>name && key(p.name)===key(name));
    const own = matches.length===1 ? matches[0] : undefined;
    const other = facts.projects.filter(p=>p!==own); // Never borrow another project's bullet.
    const allowed = supportedBy(own?.text ?? (allProjects || fallback));
    const kept = bullets.filter(b=>allowed(b) && (!own || !other.some(p=>
      p.text.toLowerCase().includes(b.toLowerCase()) && !own.text.toLowerCase().includes(b.toLowerCase()))));
    projects[id] = bullets.length && !kept.length && name
      ? (cvBullets.get(key(name)) ?? []).slice(0,bullets.length)
      : kept;
  }
  return {...sections,summary,experience,projects};
}
