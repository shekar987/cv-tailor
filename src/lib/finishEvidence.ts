import { learningText, sectionsOf, skillKey, type ClaimsRegistry } from "./claims.ts";
import { CAREERSET_TOOL_GROUPS } from "./formatStyles/ids.ts";
import { groupFor, parseLabelLine, splitItems } from "./skillsLines.ts";
import { coreTitle } from "./roleTitle.ts";
import { splitSentences } from "./speechText.ts";

// A match for one branch of a requirement is enough to score the job, but
// never enough to print the entire list as a skill.
const compound =
  /^(?:ci\s*\/\s*cd|tcp\s*\/\s*ip|a\s*\/\s*b(?: testing| tests?)?|i\/o|ui\/ux)$/i;
const separator = /\s*(?:,\s*(?:or\s+)?|\band\/or\b|\bor\b|\/)\s*/i;
const option = String.raw`(?:Amazon Web Services|Google Cloud(?: Platform)?|Microsoft Azure|SQL Server|Power BI|CI\/CD|TCP\/IP|A\/B testing|\.?[A-Za-z][\w+#-]*(?:\.[\w+#-]+)*)`;
const lists = new RegExp(
  String.raw`(?<![\w/])${option}(?:[ \t]*,[ \t]*${option}){0,8}(?:[ \t]*(?:\/|,?[ \t]+(?:and\/or|or)\b)[ \t]*${option})+(?![\w/])`,
  "gi",
);

export function alternatives(value: string) {
  const term = value
    .replace(
      /^(?:familiarity with|experience (?:in|with)|knowledge of|proficiency in)\s+/i,
      "",
    )
    .trim();
  if (compound.test(term) || !/\/|\bor\b/i.test(term)) return [term];
  return term
    .replace(/\b(?:CI\/CD|TCP\/IP|A\/B testing)\b/gi, (m) =>
      m.replace("/", "∕"),
    )
    .split(separator)
    .map((t) => t.replaceAll("∕", "/").trim())
    .filter(Boolean);
}

function proof(cv: string, claims: ClaimsRegistry | null) {
  const learning = learningText(cv);
  const source = cv
    .split(/\r?\n/)
    .filter((l) => !learning.includes(l.trim()))
    .join("\n");
  const known = new Map(claims?.skills.map((s) => [skillKey(s.name), s]));
  return (name: string) => {
    const skill = known.get(skillKey(name));
    if (skill?.level === "learning") return false;
    if (skill?.confirmed) return true;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(
      "(?<![\\w+#])" + escaped + "(?![\\w+#])",
      /^(Go|R|C)$/i.test(name) ? "" : "i",
    ).test(source);
  };
}

// Prefer the original actions. A number alone is not enough to select a CV line.
function separateResults(sentence: string, cv: string) {
  if (!/\brespectively\b/i.test(sentence)) return sentence;
  const figures = sentence.match(/\b\d+(?:\.\d+)?%?/g) ?? [];
  const prefix = sentence.match(/^\s*(?:[-•*]\s+)?/)?.[0] ?? "";
  // The CV's own bullets first: its summary often holds both figures in one sentence.
  const all = cv.split(/\r?\n/);
  for (const from of [all.filter(l => /^\s*[-•*]\s+/.test(l)), all]) {
    const lines = from.flatMap(splitSentences)
      .map(s => s.replace(/^[-•*]\s+/, "").trim())
      .filter(s => !/\brespectively\b/i.test(s));
    const matches = figures.map(value => lines.filter(line =>
      line.match(/\b\d+(?:\.\d+)?%?/g)?.includes(value) &&
      line.toLowerCase().match(/[a-z]{4,}/g)?.some(w => sentence.toLowerCase().includes(w))));
    if (matches.length >= 2 && matches.every(group => group.length === 1)) {
      const chosen = lines.filter(line => matches.some(group => group[0] === line));
      return prefix + chosen.map(s => s.replace(/([^.!?])$/, "$1.")).join(" ");
    }
  }
  // Only expand an explicit parallel pair when the source says it that way.
  const body = sentence.slice(prefix.length);
  const pair = /^(Cut|Increased|Reduced|Improved|Raised|Lowered) (.+?) and (.+?) (by|to) ([\d.]+%?) and ([\d.]+%?),? respectively([.!?]?)$/i.exec(body);
  if (!pair || !cv.includes(body.replace(/[.!?]$/, ""))) return "";
  const [,verb,a,b,by,x,y,end] = pair;
  return prefix + verb+" "+a+" "+by+" "+x+" and "+verb.toLowerCase()+" "+b+" "+by+" "+y+end;
}

// Only restore a noun when the figure and action identify one source phrase.
function measuredWords(cv: string) {
  const metric = /\b(cut|reduced|improved|increased|lowered|raised|saved|grew|decreased|shortened)\s+([\w-]+(?: [\w-]+){0,4}) (by|to|from) ([\d,.]+%?)(?!\w)/gi;
  const count = /\b(served|supported|processed|saved|handled|delivered|built|resolved) ([\d,]+) ([a-z-]+)/gi;
  const originals = new Map<string, string | null>();
  // For passive phrasing and verb changes, require the same figure and noun
  // head. Two distinct time measurements with the same figure are ambiguous.
  const phrases = new Map<string, string | null>();
  const keyOf = (value: string, number: string) =>
    number.replace(/[.,]$/, "") + " " + value.toLowerCase().split(" ").at(-1);
  for (const line of cv.split(/\r?\n/)) {
    if (/\brespectively\b/i.test(line)) continue;
    for (const [, , phrase, , number] of line.matchAll(metric)) {
      const key = keyOf(phrase, number);
      phrases.set(key, phrases.has(key) && phrases.get(key) !== phrase ? null : phrase);
    }
  }
  function visit(text: string, collect: boolean) {
    function noun(key: string, value: string) {
      key = key.toLowerCase();
      if (collect) originals.set(key, originals.has(key) && originals.get(key) !== value ? null : value);
      return originals.get(key) ?? value;
    }
    return text.replace(metric, (_, verb, what, prep, number) => {
      const exact = noun([verb, prep, number.replace(/[.,]$/, "")].join(" "), what);
      const measured = phrases.get(keyOf(what, number)) ?? exact;
      return [verb, measured, prep, number].join(" ");
    }).replace(/(\d+(?:\.\d+)?%) (reduction|improvement|increase|decrease) in ((?:[\w-]+ ){0,3}(?:time|latency|errors|costs|throughput|speed))\b/gi,
      (_, number, change, what) => number+" "+change+" in "+(phrases.get(keyOf(what, number)) ?? what))
      .replace(count, (_, verb, number, what) => [verb, number, noun(verb+" "+number, what)].join(" "));
  }
  visit(splitSentences(cv).filter(s => !/\brespectively\b/i.test(s)).join("\n"), true);
  return (line: string) => /\d/.test(line) ? visit(line, false) : line;
}

function limitSummary(text: string) {
  const kept: string[] = [];
  let words = 0, results = 0;
  for (const sentence of splitSentences(text)) {
    words += sentence.split(/\s+/).length;
    // "2 years' experience", "3-person team" and "2027" are not results; "from 8s to 1s" is one.
    results += sentence.replace(/\b(?:19|20)\d\d\b|\b\d+\+?(?: |-)?(?:years?|yrs?|person|people|strong)\b/gi, "")
      .replace(/\bfrom (\S+) to \S+/gi, "$1").match(/\b\d+(?:[.,]\d+)*/g)?.length ?? 0;
    // Never an empty summary: the opening sentence stays, whatever it holds.
    if (kept.length && (words > 80 || results > 3)) return kept.join(" ");
    kept.push(sentence);
  }
  return text;
}

type Text = {
  skills: string;
  headline?: string;
  summary?: string;
  experience?: string;
  projects?: Record<string, string[]>;
  coverLetter?: string;
};
export function finishEvidence<T extends Text>(
  sections: T,
  cv: string,
  claims: ClaimsRegistry | null,
  jd: string,
  advertTitle = "",
): T {
  const has = proof(cv, claims);
  const tool = (part: string) =>
    (groupFor(part, CAREERSET_TOOL_GROUPS) !== "Other" || /^(?:C[+#]+|Kafka|Scrum|Agile|Excel|Tableau|Power BI|Figma|Jira)$/i.test(part))
    && !/^(?:Go|Express|Spring|Word|Teams)$/i.test(part);
  const offered = new Set<string>();
  const unsupported = new Set<string>();
  for (const match of jd.matchAll(lists)) {
    const parts = alternatives(match[0]);
    if (parts.length < 2) continue;
    for (const part of parts) {
      offered.add(skillKey(part));
      // Ordinary alternatives such as "remote or hybrid" are not tools.
      if (tool(part) && !has(part)) {
        unsupported.add(part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      }
    }
  }
  const unclaimed = unsupported.size
    ? new RegExp("(?<![\\w+#])(?:" + [...unsupported].join("|") + ")(?![\\w+#])", "i")
    : null;
  // A held job is not a skills entry. Only the main CV's actual skills
  // list can make an exception, never a match in work history or the JD.
  const own = new Set(sectionsOf(cv).skills.flatMap(line =>
    splitItems(parseLabelLine(line)?.body ?? line, true)).map(itemKey));
  const titles = new Set([advertTitle, coreTitle(advertTitle)].map(itemKey).filter(Boolean));
  const isRole = (item: string) => {
    const key = itemKey(item);
    return titles.has(key) || (jobTitle.test(key) && !namedTool.test(key));
  };
  const keep = (term: string) => {
    if (isRole(term)) return own.has(itemKey(term)) ? term : "";
    const parts = alternatives(term);
    if (parts.length === 1)
      return unclaimed?.test(term) || (offered.has(skillKey(term)) && !has(term)) ? "" : term;
    const kept = parts.filter(part => isRole(part) ? own.has(itemKey(part)) : has(part));
    return kept.length === parts.length && !/\bor\b/i.test(term)
      ? term
      : kept.join("/");
  };
  const skills = sections.skills
    .split("\n")
    .map((line) => {
      const label = parseLabelLine(line);
      const body = label?.body ?? line;
      if (!body.trim()) return line;
      const cleaned = body
        .replace(lists, (raw) =>
          /\bor\b/i.test(raw) && alternatives(raw).length > 1 ? keep(raw) : raw,
        )
        .split("|")
        .map((chunk) =>
          splitItems(chunk, true)
            .map((s) => keep(s.replace(/^or\s+/i, "")))
            .filter(Boolean)
            .join(", "),
        )
        .filter(Boolean);
      return cleaned.length ? (label?.prefix ?? "") + cleaned.join(" | ") : "";
    })
    .filter(Boolean)
    .join("\n");

  const preserve = measuredWords(cv);
  function prose(text: string) {
    return text
      .split("\n")
      .map((line) => {
        if (/\brespectively\b/i.test(line)) {
          // A line that is nothing but this sentence stays as it is: it must not vanish.
          line = splitSentences(line).map(s => separateResults(s, cv)).filter(Boolean).join(" ") || line;
        }
        // Two results in one phrase: putting one noun back would make the other false.
        if (!/\brespectively\b/i.test(line)) line = preserve(line);
        if (
          cv.includes(line.trim()) ||
          (!/\/|\bor\b/i.test(line) && !unclaimed?.test(line)) ||
          /https?:|\|.*(?:19|20)\d\d/.test(line)
        )
          return line;
        let changed = false;
        const revised = splitSentences(line)
          .map((sentence) => {
            let omit = false;
            const cleaned = sentence.replace(lists, (raw) => {
              const parts = alternatives(raw);
              if (
                parts.length < 2 || !parts.some(tool) ||
                !parts.every(
                  (p) => offered.has(skillKey(p)) || /^[A-Z]/.test(p),
                )
              )
                return raw;
              const replacement = keep(raw);
              if (replacement !== raw) changed = true;
              if (!replacement) omit = true;
              return replacement;
            });
            if (unclaimed?.test(cleaned)) {
              changed = true;
              return "";
            }
            return omit ? "" : cleaned;
          })
          .filter(Boolean)
          .join(" ");
        return changed ? revised : line;
      })
      .join("\n");
  }
  const out = { ...sections, skills: cleanSkills(skills, own) };
  for (const key of [
    "headline",
    "summary",
    "experience",
    "coverLetter",
  ] as const)
    if (sections[key]) out[key] = prose(sections[key]);
  if (out.summary) out.summary = limitSummary(out.summary);
  if (sections.projects)
    out.projects = Object.fromEntries(
      Object.entries(sections.projects).map(([key, lines]) => [
        key,
        lines.map(prose).filter(Boolean),
      ]),
    );
  return out;
}

const itemKey = (item: string) => item.replace(/\*\*/g, "").trim().replace(/\s+/g," ").toLowerCase();
// Match a job noun, not a discipline such as Data Engineering or a tool
// such as SQL Server. The grade can follow the noun as well as precede it.
const jobTitle = /\b(?:engineer|developer|programmer|architect|analyst|manager|consultant|designer|specialist|officer|lead|intern|scientist|assistant|administrator|director|technician|tester|researcher|accountant|executive|advis[eo]r|co-?ordinator|supervisor|apprentice|representative|recruiter|teacher|nurse)(?: in test)?(?:[ -]+(?:junior|graduate|associate|entry[ -]level|mid[ -]level|intermediate|trainee|senior|lead|i{1,3}|iv))?$/i;

const namedTool = /^(?:google tag manager|microsoft configuration manager|azure resource manager|aws secrets manager|sql developer|oracle sql developer|power automate desktop designer|adobe experience manager)$/i;

// Compare across lines before writing any of them. Prefer specific evidence
// already present in the draft, without upgrading a general skill by inference.
function cleanSkills(text: string, own: ReadonlySet<string>) {
  const rows = text.split("\n").map((line) => {
    const label = parseLabelLine(line);
    return {
      label,
      items: splitItems(label?.body ?? line, true),
      separator: line.includes("|") ? " | " : ", ",
    };
  });
  const all = rows.flatMap((row) => row.items);
  const rest = all.some((t) => /^REST(?:ful)? API design$/i.test(t));
  const optimised = all.some((t) =>
    /^database query optimi[sz]ation$/i.test(t),
  );
  const seen = new Set<string>();
  const groups = new Map<
    string,
    { prefix: string; separator: string; items: string[] }
  >();
  for (const { label, items, separator } of rows) {
    for (const item of items) {
      if (
        !(own.has(item.toLowerCase()) && /^security$/i.test(item)) &&
        /^(?:APIs?|security|technical support\b.*|triage experience|(?:prior|relevant|proven) .+ experience|(?:familiarity with|knowledge of|experience with) .+)$/i.test(
          item,
        )
      )
        continue;
      if (rest && /^API design$/i.test(item)) continue;
      if (optimised && /^database quer(?:y|ies)$/i.test(item)) continue;
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const original = label?.label ?? "";
      const capability =
        /^(?:(?:REST(?:ful)? )?API design|database quer(?:y|ies)(?: optimi[sz]ation)?)$/i.test(
          item,
        );
      const target = /^other$/i.test(original)
        ? capability
          ? "Functional Competencies"
          : groupFor(item, CAREERSET_TOOL_GROUPS)
        : original;
      const prefix =
        target === original ? (label?.prefix ?? "") : target + ": ";
      const group = groups.get(target.toLowerCase()) ?? {
        prefix,
        separator,
        items: [] as string[],
      };
      group.items.push(item);
      groups.set(target.toLowerCase(), group);
    }
  }
  return Array.from(
    groups.values(),
    (g) => g.prefix + g.items.join(g.separator),
  ).join("\n");
}
