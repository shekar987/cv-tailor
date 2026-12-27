import { learningText, skillKey, type ClaimsRegistry } from "./claims.ts";
import { parseLabelLine, splitItems } from "./skillsLines.ts";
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
): T {
  const has = proof(cv, claims);
  const offered = new Set<string>();
  for (const match of jd.matchAll(lists)) {
    const parts = alternatives(match[0]);
    if (parts.length > 1) for (const part of parts) offered.add(skillKey(part));
  }
  const keep = (term: string) => {
    const parts = alternatives(term);
    if (parts.length === 1)
      return !offered.has(skillKey(term)) || has(term) ? term : "";
    const kept = parts.filter(has);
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

  function prose(text: string) {
    return text
      .split("\n")
      .map((line) => {
        if (
          cv.includes(line.trim()) ||
          !/\/|\bor\b/i.test(line) ||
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
                parts.length < 2 ||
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
            return omit ? "" : cleaned;
          })
          .filter(Boolean)
          .join(" ");
        return changed ? revised : line;
      })
      .join("\n");
  }
  const out = { ...sections, skills };
  for (const key of [
    "headline",
    "summary",
    "experience",
    "coverLetter",
  ] as const)
    if (sections[key]) out[key] = prose(sections[key]);
  if (sections.projects)
    out.projects = Object.fromEntries(
      Object.entries(sections.projects).map(([key, lines]) => [
        key,
        lines.map(prose).filter(Boolean),
      ]),
    );
  return out;
}
