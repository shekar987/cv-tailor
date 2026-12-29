// One rule, one person (JH-151). The advert rules in jd/rules.ts and triage/jdTriage.ts say what an
// advert asks. This file says what that means for the person reading it, from their own answers on
// My CV. The rules used to be one person's: "3+ years" stopped somebody with six.
// Null: nothing against them. "skip": their own answer rules it out. "stretch": they decide.
// Not answered is never a yes and never a silent no: it is a question.
// Import-free but for types, so the browser and the server read the same words.
import type { Eligibility, EmploymentType } from "./knockouts.ts";

/** ask: this rule used to stop everybody, so a tick made before the reason was shown is not a yes. */
export type Judged = { level: "skip" | "stretch"; reason: string; ask?: true } | null;

const stop = (reason: string): Judged => ({ level: "skip", reason });
const ask = (reason: string): Judged => ({ level: "stretch", reason, ask: true });

// ── Security clearance ───────────────────────────────────────────────────────

const HELD = { unknown: 0, none: 0, bpss: 1, ctc: 2, sc: 3, dv: 4 } as const;
const CLEAR = "(?:clear(?:ance|ed)|vett(?:ing|ed)|SC\\b|DV\\b)";
// "Eligible for SC", "able to obtain clearance", "clearance, or the ability to get it".
const CAN_GET = new RegExp(
  `\\b(?:eligib\\w*|willing\\w*|able|ability|capable|obtain\\w*|undergo\\w*|subject to|sponsor\\w*)\\b[^.;]{0,60}${CLEAR}|${CLEAR}[^.;]{0,30}\\b(?:or|can be|will be)\\b[^.;]{0,30}\\b(?:eligib|abilit|able|willing|obtain|undergo|sponsor)`, "i");
const HOLD_NOW = /\b(?:active|current|currently|existing|live|valid|already|holder)\b/i;
const NOT_NEEDED = /\bno (?:security |SC |DV )?(?:clearance|vetting)\b[^.?!]{0,15}\b(?:required|needed|necessary)\b|\b(?:clearance|vetting) (?:is |are )?not (?:required|needed|necessary)\b|\b(?:do not|don['’]t|won['’]t) need (?:any |security |SC |DV )*(?:clearance|vetting)\b/i;
const WOULD_HELP = /\b(?:beneficial|desirable|advantage\w*|preferred|nice to have|bonus|a plus|not (?:essential|required|necessary|needed)|ideally)\b/i;
// "We work with security-cleared partners" is about them.
const OTHERS_CLEARED = /\bsecurity[\s-]+cleared\s+(?:partners?|teams?|clients?|customers?|colleagues?|environments?|sites?|facilit\w+)\b/i;
const DOMESTIC = /\b(?:domestic|abuse|violence|safeguarding|survivors?|victims?|perpetrators?)\b/i;
// "High-level clearance" may be more than SC.
const HIGH = /\bhigh(?:er|est)?[\s-]+level\b/i;
const ABROAD = /\b(?:German|French|Dutch|Italian|Spanish|Swedish|Polish|Australian|Canadian|US|U\.S\.|American|NATO|TS\/SCI)\b/;

export const ASK_CLEARANCE = "The advert mentions security clearance. Do you have it, or could you get it?";

/** One sentence that names a clearance, read for this person. */
export function judgeClearance(sentence: string, mine: Eligibility["clearance"]): Judged {
  if (NOT_NEEDED.test(sentence)) return null;
  // "DV" is also domestic violence, in care and charity work.
  if (DOMESTIC.test(sentence) && !/clear|vett|\bSC\b/i.test(sentence)) return null;
  if (ABROAD.test(sentence) && !/\b(?:UK|British)\b/.test(sentence)) return ask(ASK_CLEARANCE);
  const sc = /\bSC\b/.test(sentence);
  const dv = !sc && /\bDV\b|developed\s+vetting/i.test(sentence);
  const need = dv ? HELD.dv : sc ? HELD.sc : /\bCTC\b/.test(sentence) ? HELD.ctc : /\bBPSS\b/.test(sentence) ? HELD.bpss : HELD.sc;
  if (HELD[mine.held] >= need) return HIGH.test(sentence) && need < HELD.dv && mine.held !== "dv" ? ask(ASK_CLEARANCE) : null;
  const others = OTHERS_CLEARED.test(sentence);
  const canGet = others || (CAN_GET.test(sentence) && (!HOLD_NOW.test(sentence) || /\bor\b/i.test(sentence)));
  // The answer on My CV is about the usual check. DV asks for more, so there it stays a question.
  if (canGet && mine.eligible === true && !dv) return null;
  if (others) return ask(ASK_CLEARANCE);
  const no = canGet ? mine.eligible === false : mine.held !== "unknown" || mine.eligible === false;
  if (!no) return ask(ASK_CLEARANCE);
  if (WOULD_HELP.test(sentence) && !/\bmust\b/i.test(sentence)) return ask("Security clearance would help here, and you do not have it.");
  return stop(canGet ? "It asks for security clearance, and you said you cannot get it." : "It asks for security clearance, which you do not have.");
}

const HOW_MANY = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const COUNT = `(\\d{1,2}|${HOW_MANY.slice(1).join("|")})`;
const IN_UK = "(?:UK|U\\.K\\.|United\\s+Kingdom)";
// "Resided in the UK for the past five years", "5 years' UK residency", "5 years of UK address history".
const RESIDENCE = new RegExp(
  `\\b(?:lived|living|resid(?:e|ed|ing|ents?))\\s+(?:\\w+ly\\s+)?(?:with)?in\\s+(?:the\\s+)?${IN_UK}(?![\\w])[^.;\\n]{0,60}?\\b${COUNT}\\s*\\+?\\s*(?:consecutive\\s+|continuous\\s+|full\\s+)?years?\\b` +
  `|\\b${COUNT}\\s*\\+?[\\s-]*years?['’]?\\s+(?:of\\s+)?(?:(?:continuous|full|checkable|verifiable)\\s+)?(?:${IN_UK}\\s+(?:residen(?:ce|cy)|address\\s+history)|residen(?:ce|cy)\\b)`, "gi");

export type Residence = { phrase: string; at: number; years: number };
/** Every "so many years of living in the UK" in a text. They are not years of work. */
export function residenceIn(text: string): Residence[] {
  return [...text.matchAll(RESIDENCE)].map((m) => {
    const said = (m[1] ?? m[2]).toLowerCase();
    return { phrase: m[0], at: m.index, years: Number(said) || HOW_MANY.indexOf(said) };
  }).filter(({ years }) => years > 0);
}

/** Years of living in the UK. My CV asks it together with clearance: "Eligible to be cleared (e.g. 5 years UK residency)". */
export function judgeResidence(mine: Eligibility["clearance"], years = 5): Judged {
  const asked = `It asks for ${years === 1 ? "1 year" : `${years} years`} of living in the UK`;
  // The answer on My CV is about five years: it settles fewer with a yes, and more with a no.
  if (years <= 5 && (mine.eligible === true || HELD[mine.held] >= HELD.sc)) return null;
  if (years >= 5 && mine.eligible === false) return stop(`${asked}, and you said you cannot be cleared for that.`);
  return ask(`${asked}. Have you lived here that long?`);
}

// ── Contract type ────────────────────────────────────────────────────────────

/** Contract, day-rate or self-employed work. No contract types ticked on My CV means nobody asked them. */
export function judgeContract(phrase: string, wanted: readonly EmploymentType[]): Judged {
  const own = /freelance|self[\s-]?employed/i.test(phrase);
  const kind = own ? "self-employed work" : "contract or day-rate work";
  if (wanted.includes("contract") && !own) return null;
  // Someone who takes contracts or fixed terms may still not want to work for commission.
  if (!wanted.length || wanted.includes("contract") || wanted.includes("fixed_term")) return ask(`This is ${kind}. Is that right for you?`);
  return stop(`This is ${kind}, which you did not ask for.`);
}

export function judgeFixedTerm(wanted: readonly EmploymentType[]): Judged {
  if (wanted.includes("fixed_term")) return null;
  return { level: "stretch", reason: wanted.length ? "This is a fixed-term contract, which you did not ask for." : "This is a fixed-term contract. Is that right for you?" };
}

// ── Sponsorship and years ────────────────────────────────────────────────────

export function judgeSponsorship(phrase: string, status: string | null | undefined): Judged {
  if (status === "full") return null;
  if (status === "needs_sponsorship") return stop("This employer does not sponsor visas, and you need sponsorship.");
  if (status !== "time_limited") return ask("This employer does not sponsor visas. Do you need sponsorship?");
  return /\bfuture\b|\bany\s+(?:time|point)\b|\bever\b/i.test(phrase)
    ? stop("This employer will not sponsor visas later, and your right to work has an end date.")
    : ask("You can start without sponsorship, but this employer does not sponsor visas and you will need it later.");
}

export function judgeYears(phrase: string, least: number, mine: number | null | undefined): Judged {
  const asked = `It asks for ${phrase.replace(/\s+/g, " ").trim()}`;
  if (typeof mine !== "number") return ask(`${asked}. Do you have that much experience?`);
  return mine >= least ? null : stop(`${asked}, and you have ${mine}.`);
}
