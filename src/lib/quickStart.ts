import { extractionFlags } from "./extractionCheck.ts";
import type { Profile } from "./profile.ts";

type Value = {
  id: string;
  kind: "project" | "education" | "certification";
  label: string;
  value: string;
};

export type UncertainItem = Omit<Value, "kind"> & {
  kind: Value["kind"] | "section";
  reason: string;
  sourceLine: string | null;
};

// A kept or corrected value, an explicit drop (null), or no answer (absent).
export type Decisions = Record<string, string | null>;
export type ProfileSource = "saved" | "extracted";

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+[+#]*/gu) ?? [];
const years = (text: string) => text.match(/\b(?:19|20)\d{2}\b/g) ?? [];

function evidence(cvText: string) {
  const lines = cvText.split(/\r\n?|\n/).map((raw) => ({ raw, tokens: new Set(words(raw)) }));
  const printedYears = new Set(years(cvText));
  // Ignore separators, even inside a wrapped word, but never accept a
  // substring of a different word ("Java" in "JavaScript").
  const boundaries = new Set([0]);
  let text = "";
  for (const word of words(cvText)) {
    text += word;
    boundaries.add(text.length);
  }

  function printed(value: string) {
    const needle = words(value).join("");
    if (!needle) return false;
    for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
      if (boundaries.has(i) && boundaries.has(i + needle.length)) return true;
    }
    return false;
  }

  function closest(value: string, context = "") {
    const target = new Set(words(value));
    const hints = new Set(words(context));
    let best = 0;
    let source: string | null = null;
    for (const { raw, tokens } of lines) {
      let score = 0;
      for (const word of tokens) {
        if (target.has(word)) score += 2;
        if (hints.has(word)) score++;
      }
      if (score > best) {
        source = raw;
        best = score;
      }
    }
    return source;
  }

  return { printed, closest, missingYear: (value: string) => years(value).find((year) => !printedYears.has(year)) };
}

// Use the same walk to count, check and save. Ids always refer to the original
// indices, so dropping an earlier entry cannot shift another answer onto it.
function mapValues(profile: Profile, visit: (item: Value, context: string) => string): Profile {
  const projects = profile.projects.flatMap((p, i) => {
    const title = /^(.*?)\s*\|\s*([^|]*\b(?:19|20)\d{2}\b[^|]*)$/.exec(p.name);
    const base = title ? title[1] : p.name;
    const field = (key: string, label: string, value: string) =>
      value ? visit({ id: "project." + i + "." + key, kind: "project", label, value }, base) : "";
    const name = field("name", "Project", base);
    if (base && !name) return [];
    const date = title && field("date", "Project dates · " + base, title[2]);
    const tech = field("tech", "Tools · " + base, p.tech);
    const originalBullets = p.originalBullets.map((v, j) => field("bullet." + j, "Detail · " + base, v)).filter(Boolean);
    const links = p.links.flatMap((link, j) => {
      const original = link.url || link.text;
      const url = field("link." + j, "Link · " + base, original);
      if (!url) return [];
      return [url === original ? link : { ...link, url, text: url }];
    });
    const fullName = title && name === base && date === title[2] ? p.name : [name, date].filter(Boolean).join(" | ");
    return [{ ...p, name: fullName, tech, originalBullets, links }];
  });

  const education = profile.education.map((e, i) => {
    const field = (key: string, label: string, value: string) =>
      value ? visit({ id: "education." + i + "." + key, kind: "education", label, value }, e.degree + " " + e.institution) : "";
    const lines = e.note.split("\n");
    return {
      ...e,
      degree: field("degree", "Qualification", e.degree),
      institution: field("institution", "School or university", e.institution),
      dates: field("dates", "Education dates · " + (e.degree || e.institution), e.dates),
      // Remove dropped lines, preserving blank lines the user entered.
      note: lines.map((v, j) => field("note." + j, "Education detail", v)).filter((v, j) => v || !lines[j]).join("\n"),
    };
  }).filter((e) => e.degree || e.institution);

  const certifications = profile.certifications.map((value, i) =>
    visit({ id: "certification." + i, kind: "certification", label: "Certification", value }, "")
  ).filter(Boolean);
  return { ...profile, projects, education, certifications };
}

export function uncertainItems(cvText: string, profile: Profile): UncertainItem[] {
  const cv = evidence(cvText);
  const dates: UncertainItem[] = [];
  const rest: UncertainItem[] = [];
  mapValues(profile, (item, context) => {
    const missing = cv.missingYear(item.value);
    if (missing || !cv.printed(item.value)) {
      const group = missing || /\.dates?$/.test(item.id) ? dates : rest;
      if (group.length < 5) group.push({
        ...item,
        reason: missing ? "We couldn't find " + missing + " in your CV." : "We couldn't find these words in your CV.",
        sourceLine: cv.closest(item.value, context),
      });
    }
    return item.value;
  });

  const flags = extractionFlags(cvText, {
    projects: profile.projects.length, education: profile.education.length, certifications: profile.certifications.length,
  });
  for (const { section, label, expected, got } of flags) {
    const noun = section === "education" ? "education entries" : section;
    const what = expected > 1 ? noun : section === "education" ? "education entry" : noun.slice(0, -1);
    rest.push({
      id: "section." + section, kind: "section", label, value: label,
      reason: "Your CV looks like it has " + expected + " " + what + ". We read " + got + ".",
      sourceLine: cv.closest(label),
    });
  }
  return [...dates, ...rest].slice(0, 5);
}

export function keptCount(profile: Profile, uncertain: readonly UncertainItem[]): number {
  let count = [profile.name, profile.email, profile.phone, profile.location, profile.linkedin, profile.github, profile.website].filter(Boolean).length;
  mapValues(profile, ({ value }) => { count++; return value; });
  return count - uncertain.filter((item) => item.kind !== "section").length;
}

export function reviewedProfile(cvText: string, profile: Profile, source: ProfileSource, decisions: Decisions = {}) {
  // Saved profiles can contain manual edits even without a confirmation date.
  // Only an extraction from this visit needs evidence for unanswered cards.
  if (source === "saved" && !Object.keys(decisions).length) return { profile, omitted: 0 };
  const cv = source === "extracted" ? evidence(cvText) : null;
  let omitted = 0;
  // The five-card limit is for display only. Recheck every field on save.
  const saved = mapValues(profile, ({ id, value }) => {
    if (Object.hasOwn(decisions, id)) {
      const choice = decisions[id];
      return choice === value ? value : choice?.trim() ?? "";
    }
    if (!cv || (!cv.missingYear(value) && cv.printed(value))) return value;
    omitted++;
    return "";
  });
  return { profile: saved, omitted };
}
