// Deterministic label → field-key matcher for Greenhouse (and similar) application forms.
// Import-free, pure — no DOM access — so it runs in tests with no browser.
//
// Matching priority:
//   1. Exact normalised string match against EXACT_MAP
//   2. First keyword in KEYWORD_MAP that the normalised label contains
//   3. "unknown"

import type { FieldKey, FieldMatch } from "./types.ts";

// Normalise: lowercase, collapse whitespace, strip punctuation except / and -
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s\-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Exact normalised label → field key (highest confidence)
const EXACT_MAP: Record<string, FieldKey> = {
  "first name": "first_name",
  "first": "first_name",
  "given name": "first_name",
  "forename": "first_name",
  "last name": "last_name",
  "surname": "last_name",
  "family name": "last_name",
  "last": "last_name",
  "email": "email",
  "email address": "email",
  "e-mail": "email",
  "phone": "phone",
  "phone number": "phone",
  "mobile number": "phone",
  "mobile": "phone",
  "telephone": "phone",
  "contact number": "phone",
  "resume": "resume",
  "cv": "resume",
  "curriculum vitae": "resume",
  "upload resume": "resume",
  "upload cv": "resume",
  "attach resume": "resume",
  "cover letter": "cover_letter",
  "covering letter": "cover_letter",
  "upload cover letter": "cover_letter",
  "linkedin": "linkedin",
  "linkedin profile": "linkedin",
  "linkedin url": "linkedin",
  "linkedin profile url": "linkedin",
  "website": "website",
  "personal website": "website",
  "portfolio": "portfolio",
  "portfolio url": "portfolio",
  "portfolio website": "portfolio",
  "portfolio/website": "portfolio",
  "github": "github",
  "github url": "github",
  "github profile": "github",
  "location": "location",
  "city": "location",
  "current location": "location",
  "where are you based": "location",
  "pronouns": "pronouns",
  "preferred pronouns": "pronouns",
  "notice period": "notice_period",
  "notice": "notice_period",
  "how much notice": "notice_period",
  "notice required": "notice_period",
};

// Keyword → field key (medium confidence — checked when no exact match)
// Order matters: first match wins.
const KEYWORD_MAP: Array<[string, FieldKey]> = [
  ["first name", "first_name"],
  ["given name", "first_name"],
  ["forename", "first_name"],
  ["last name", "last_name"],
  ["surname", "last_name"],
  ["family name", "last_name"],
  ["email address", "email"],
  ["e-mail", "email"],
  ["email", "email"],
  ["phone number", "phone"],
  ["phone", "phone"],
  ["mobile", "phone"],
  ["telephone", "phone"],
  ["curriculum vitae", "resume"],
  ["upload resume", "resume"],
  ["upload cv", "resume"],
  ["attach resume", "resume"],
  ["attach cv", "resume"],
  ["resume", "resume"],
  [" cv ", "resume"],
  ["cover letter", "cover_letter"],
  ["covering letter", "cover_letter"],
  ["linkedin", "linkedin"],
  ["github", "github"],
  ["portfolio", "portfolio"],
  ["personal website", "website"],
  ["website", "website"],
  ["current location", "location"],
  ["based in", "location"],
  ["location", "location"],
  ["city", "location"],
  ["pronouns", "pronouns"],
  ["notice period", "notice_period"],
  ["notice required", "notice_period"],
  ["how much notice", "notice_period"],
];

export function matchFieldLabel(label: string): FieldMatch {
  const n = norm(label);

  // 1. Exact
  const exact = EXACT_MAP[n];
  if (exact) return { key: exact, confidence: "exact" };

  // 2. Keyword, whole words only ("capacity" is not "city", "receive" is not "cv")
  const padded = " " + n.replace(/[/-]/g, " ") + " ";
  for (const [kw, key] of KEYWORD_MAP) {
    if (padded.includes(" " + kw.trim().replace(/-/g, " ") + " ")) return { key, confidence: "high" };
  }

  // 3. Unknown
  return { key: "unknown", confidence: "low" };
}

/** Returns true when the label almost certainly maps to a known key. */
export function isKnownLabel(label: string): boolean {
  return matchFieldLabel(label).key !== "unknown";
}
