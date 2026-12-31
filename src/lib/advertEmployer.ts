import { TOOLS_LIST } from "./jd/rules.ts";
import { asTown } from "./jobPlace.ts";
import { ROLE_NOUN_RE } from "./roleTitle.ts";

// Step 1 sometimes answers a missing company or role with a placeholder
// phrase ("Not specified", "Unknown", "N/A") instead of an empty string.
// Treat those as absent everywhere — a filename, the gate card, or a tracker
// row must never carry "Not_specified" as if it were a company.
const PLACEHOLDER_RE = /^(not\s+(disclosed|specified|mentioned|provided|stated|available|found|given|applicable)|undisclosed|confidential(?: company| client(?: ltd)?)?|our client|(?:a )?leading (?:fintech|bank)|(?:a|an) (?:[a-z-]+ ){0,3}(?:startup|start-up|company|business|firm)|unspecified|unknown( company| role)?|n\/?a|none|null|undefined|nan|-+)\.?$/i;
export function realValue(text: unknown): string {
  const t = typeof text === "string" ? text.trim() : "";
  return PLACEHOLDER_RE.test(t) ? "" : t;
}

function clean(value: unknown) {
  const name = realValue(value);
  if (name.length > 120 || /[\r\n]/.test(name)) return "";
  if (/\(UK\)$/i.test(name)) return name;
  return realValue(name.replace(/\s*(?:\([^()]*\)|\[[^\]]*\])$/, ""));
}

function fromHeading(jd: string, role: unknown) {
  const first = jd.trim().split(/\r?\n/, 1)[0];
  // Locate the separator once. Retrying a whitespace match at each space is quadratic.
  const match = /^(.+?)(, | at )([^,|:;!?]+)$/i.exec(first.replace(/\s+/g," "));
  if (!match || (!ROLE_NOUN_RE.test(match[1]) && match[1].toLowerCase() !== realValue(role).toLowerCase())) return "";
  if (/^(?:as|our|we|you|the successful)\b/i.test(match[1]) || /\b(?:you|will|must|should|we)\b/i.test(match[3])) return "";
  const name = clean(match[3]);
  if (match[2] !== ", ") {
    if (/\b(?:good|great|strong|skilled|excellent|brilliant|proficient|adept|talented|capable|expert|experienced)$/i.test(match[1])) return "";
    if (/^(?:scale|heart|home|work|speed|pace)$/i.test(name)) return "";
    // These are languages and frameworks. A product name can also be an employer.
    if (/^(?:Python|JavaScript|TypeScript|Java|C#|C\+\+|C|Go|Golang|Rust|Kotlin|PHP|Swift|Ruby|Scala|Haskell|SQL|R|React(?:\.js)?|Vue(?:\.js)?|Angular|Next\.js|Svelte|Nuxt|Node\.js|Express|Django|Flask|FastAPI|Spring(?: Boot)?|Rails|\.NET|ASP\.NET|Laravel)$/i.test(name)) return "";
  }
  if (asTown(name) || /^(?:UK|United Kingdom|England|Scotland|Wales|Northern Ireland|Remote|Hybrid|Full time|Part time)$/i.test(name)) return "";
  if (match[2] === ", ") {
    if (!name || TOOLS_LIST.some(tool => tool.toLowerCase() === name.toLowerCase())) return "";
    if (employerMention(name, jd.trim().slice(first.length)) !== "employer") return "";
  }
  return name;
}

// Compare mentions without rewriting the display name. A missing literal match
// is not evidence that the employer is somebody else's client.
function comparable(text: string) {
  return text.toLowerCase().replace(/[’‘]/g,"'").replace(/&/g," and ")
    .replace(/[^\S\n]+/g," ").replace(/,? (?:ltd|limited|plc|inc|llp)\b\.?/g,"");
}

function employerMention(name: string, jd: string) {
  const text = comparable(jd), key = comparable(name);
  if (!key) return "absent";
  let seen = false;
  for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + key.length)) {
    const before = text.slice(Math.max(0,i-100),i).split("\n").pop()!;
    const after = text.slice(i+key.length,i+key.length+100).split("\n",1)[0];
    if (/\w$/.test(before) || /^\w/.test(after)) continue;
    seen = true;
    if (/\b(?:our |a |the )?(?:clients?|customers?|investors?|partners?|partnered|certification)(?: (?:is|include|including|with|by|from|for|of|called))*[:, ]+$/.test(before) ||
        /\b(?:clients|customers|investors|partners) (?:include|are|including)\b[^.!?]*(?:,|\band) $/.test(before) ||
        /^ (?:preferred services partners?|certifications?|(?:is|are) (?:an? |our )(?:partner|client|customer|investor)|partner of)\b/.test(after)) continue;
    return "employer";
  }
  return seen ? "third party" : "absent";
}

/** Only a board or a person's explicit choice outranks the advert. */
export function advertEmployer(given: unknown, detected: unknown, jd: string, role?: unknown, fromAddress = false): string {
  const supplied = clean(given);
  if (supplied && !fromAddress) return supplied;
  const name = clean(detected);
  if (name && !/\bpreferred services partners?$/i.test(name) && employerMention(name,jd) !== "third party") return name;
  if (supplied) return supplied;
  const heading = fromHeading(jd,role);
  return heading && employerMention(heading,jd) === "employer" ? heading : "";
}
