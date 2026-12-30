import { asTown } from "./jobPlace.ts";
import { ROLE_NOUN_RE } from "./roleTitle.ts";

// Step 1 sometimes answers a missing company or role with a placeholder
// phrase ("Not specified", "Unknown", "N/A") instead of an empty string.
// Treat those as absent everywhere — a filename, the gate card, or a tracker
// row must never carry "Not_specified" as if it were a company.
const PLACEHOLDER_RE = /^(not\s+(specified|mentioned|provided|stated|available|found|given|applicable)|unspecified|unknown( company| role)?|n\/?a|none|null|undefined|nan|-+)$/i;
export function realValue(text: unknown): string {
  const t = typeof text === "string" ? text.trim() : "";
  return PLACEHOLDER_RE.test(t) ? "" : t;
}

function clean(value: unknown) {
  const name = realValue(value);
  if (name.length > 120 || /[\r\n]/.test(name)) return "";
  return realValue(name.replace(/\s*(?:\([^()]*\)|\[[^\]]*\])$/, ""));
}

function fromHeading(jd: string, role: unknown) {
  const first = jd.trim().split(/\r?\n/, 1)[0];
  const match = /^(.+?)(?:,\s+|\s+at\s+)([^,|:;!?]+)$/i.exec(first);
  if (!match || (!ROLE_NOUN_RE.test(match[1]) && match[1].toLowerCase() !== realValue(role).toLowerCase())) return "";
  if (/^(?:as|our|we|you|the successful)\b/i.test(match[1]) || /\b(?:you|will|must|should|we)\b/i.test(match[2])) return "";
  const name = clean(match[2]);
  if (asTown(name) || /^(?:UK|United Kingdom|England|Scotland|Wales|Northern Ireland|Remote|Hybrid|Full time|Part time)$/i.test(name)) return "";
  return name;
}

// Look at each mention separately. An employer can also describe its clients.
function employerMention(name: string, jd: string) {
  if (/\b(?:preferred services partner|certification)\b/i.test(name)) return false;
  const text = jd.toLowerCase(), key = name.toLowerCase();
  for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + key.length)) {
    const before = text.slice(Math.max(0,i-100),i);
    const after = text.slice(i+key.length,i+key.length+100).split(/\r?\n/,1)[0];
    if (/\w$/.test(before) || /^\w/.test(after)) continue;
    if (/\b(?:clients?|customers?|investors?|partners?|partnered|certification|certified)(?:\s+(?:is|include|including|with|by|from|at|for|of|called))*[:,\s]+$/i.test(before) ||
        /\b(?:clients|customers|investors|partners)\s+(?:include|are|including)\b[^.!?\n]*(?:,|\band)\s+$/i.test(before) ||
        /^\s+(?:(?:is|are|as|an?|our|preferred|services|official|technology|delivery|strategic|certified)\s+)*(?:partners?|clients?|customers?|investors?|certification|certified)\b/i.test(after)) {
      continue;
    }
    return true;
  }
  return false;
}

/** Only a board or a person's explicit choice outranks the advert. */
export function advertEmployer(given: unknown, detected: unknown, jd: string, role?: unknown): string {
  const supplied = clean(given);
  if (supplied) return supplied;
  const name = clean(detected);
  if (name && employerMention(name,jd)) return name;
  const heading = fromHeading(jd,role);
  return heading && employerMention(heading,jd) ? heading : "";
}
