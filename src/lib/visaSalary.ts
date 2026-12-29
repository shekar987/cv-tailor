// The pay an advert states, against the least a Skilled Worker visa usually needs (JH-142).
// Imports nothing. We are not lawyers: these are GOV.UK's numbers, the day we read them and where.
// Nothing here says a person will or will not get a visa.

/** The usual least a year. The job's own going rate counts instead when it is higher: we cannot tell that. */
export const VISA_PAY = 41_700;
/** The least for the people who can be paid less: under 26, on a Student or Graduate visa, in professional training. */
export const VISA_PAY_LESS = 33_400;
export const VISA_PAY_READ_ON = "28 December 2026";
export const VISA_PAY_URL = "https://www.gov.uk/skilled-worker-visa/your-job";
export const VISA_PAY_LESS_URL = "https://www.gov.uk/skilled-worker-visa/when-you-can-be-paid-less";

const pounds = (n: number) => "£" + n.toLocaleString("en-GB");
const under = (what: string) => `${what} under ${pounds(VISA_PAY_LESS)}. A Skilled Worker visa usually needs more. Ask the employer first.`;
const forSome = (what: string) => `${what} is enough for a Skilled Worker visa only for some people, such as those on a Student or Graduate visa.`;
export const PAY_UNDER = under("This job pays");
export const PAY_FOR_SOME = forSome("This salary");
// Bonus and commission do not count for the visa (Immigration Rules, SW 14.2), and with them the job may pay more.
export const BASIC_UNDER = under("The basic pay is");
export const BASIC_FOR_SOME = forSome("The basic pay");

/** Pounds a year. low is null for "up to £35,000"; high is null when the top is not certain:
 *  "from £30,000", "£30,000+", or a total with commission that we cannot split.
 *  basic: bonus or commission comes on top of it. */
export type StatedSalary = { low: number | null; high: number | null; partTime: boolean; basic: boolean };

// ── Reading the figures ──────────────────────────────────────────────────────

const AMOUNT = String.raw`(\d{2,3} 000(?![\w%])|\d(?:[\d,.]{0,12}\d)?)( ?k\b)?( ?(?:mn?|mm|million|bn?|billion|tn|trillion)\b)?`;
const YEARLY = String.raw`(?: ?(?:GBP\b|gross\b|(?:per|a|\/) ?(?:annum|year)\b|p\.?\/? ?a\b\.?))`;
const JOIN = String.raw` ?(-|–|—|−|to|up to|rising to|and) ?`;
const MONEY = new RegExp(
  String.raw`(?:£|(?<!\w)GBP ?£?) ?${AMOUNT}(?:${YEARLY}?${JOIN}(£|GBP ?£?)? ?${AMOUNT})?` +
  String.raw`|(?<![\w.,£$€₹])${AMOUNT}(?: ?(?:-|–|—|to) ?${AMOUNT})? ?(?:GBP|pounds)\b`, "gi");

const PAY = /\b(?:salar(?:y|ies)|pay(?:s|ing)?|(?:be|get|are) paid|wages?|remuneration|compensation|comp|basic|base|package|offer(?:s|ing)?|grade|band(?:s|ing|ings)?|scale)\b/gi;
// Money, but not what the job pays.
const OTHER = String.raw`bonus(?:es)?|commissions?|premium|sign[- ]?on|equity|options?|shares?|stock|allowances?|budgets?|fund(?:s|ing|ed)?|rais(?:e|ed|ing)|revenues?|turnover|sales?|deals?|worth|value[ds]?|pric(?:e|es|ed|ing)|fees?|prizes?|win|won|grants?|loans?|invest\w*|sav(?:e|es|ed|ing|ings)|discounts?|vouchers?|donat\w+|relocation|costs?|training|learning|stipends?|bursar(?:y|ies)|assets?|portfolios?|quotas?|targets?|pension|insurance|assurance|cover(?:age)?|spend(?:ing)?|transactions?|invoices?|referrals?|projects?|contracts?|profits?|debts?|mortgages?|property|properties|customers?|clients?|generat\w+|charit\w+|weighting|sacrifice|charg(?:e|es|ed|ing)|ARR|ACV|TCV`;
const OTHER_BEFORE = new RegExp(String.raw`\b(?:${OTHER})\b`, "gi");
// "£12,000 annual bonus", not "£28,000 Bonus: 10%", where the word starts the next item.
const OTHER_AFTER = new RegExp(String.raw`^ ?(?:in |of )?(?:(?!after|during|once|inc|for )[\w&-]{1,20} ){0,2}?(?:${OTHER})\b(?! ?(?:[:£\d]|up to))`, "i");
// The whole of what somebody might earn, with bonus and commission in it. A visa counts the basic pay only.
const TOTAL = /\bOTE\b|\bon[- ]target\b|\b(?:total|first[- ]year)\b.{0,30}\b(?:compensation|comp|cash|earnings|package|salary|pay|rewards?|remuneration)\b/i;
const TOTAL_AFTER = /^\+? ?(?:[\w-]{1,15} ){0,2}?(?:OTE|on[- ]target|earnings)\b|^ ?\+? ?(?:earning )?potential\b|^.{0,20}\binc(?:l\w*)?\.? (?:of )?(?:bonus|commission|overtime|shift)/i;
// Somebody else's pay, or a rule about pay: "a visa needs a minimum salary of £38,700", "customers on incomes under £30,000".
const NOT_THIS_JOB = /\b(?:thresholds?|contributions?|incomes?|repay\w*|if your? (?:earn|salary))\b|\b(?:visas?|skilled worker|sponsor\w*|immigration|home office)\b.{0,80}\b(?:minimum|requir\w+|needs?|at least|earn\w*|meets?)\b|\b(?:customers?|clients?|members?|people|anyone|those) (?:who (?:are )?)?(?:earn\w*|on|with|whose)\b/i;
const NOT_THIS_JOB_AFTER = /^ ?(?:[\w-]{1,15} ){0,6}?(?:thresholds?|skilled worker|(?:for|get|an?|your) visa)\b/i;
const ONLY_COMMISSION = /\bcommission[- ]only\b/i;
const ON_TOP = /\b(?:commissions?|bonus(?:es)?|OTE|on[- ]target)\b/i;
const BASIC = /\b(?:base|basic)\b/i;
const EARN = /\bearn(?:s|ed|ing|ings)?\b(?!.*\b(?:salary|basic|base)\b)/i;

const RATE_AFTER = /^ ?(?:GBP |gross |net )?(?:(?:(?:per|an?|each|every|in an?(?: single)?) |\/ ?|p[./]? ?)(?:hour|hr|h|day|d|week|wk|w|(?:calendar )?month|mth|mo|cm|m|shift|night|sale)\b|(?:hourly|daily|weekly|monthly)\b)/i;
const RATE_BEFORE = /\b(?:hourly|daily|weekly|monthly|day rate|per (?:hour|day|week|month))\b/i;
const PAY_AFTER = /^ ?(?:DOE|FTE|(?:[\w-]{1,15} ){0,2}?(?:salary|basic|base|package|wage)\b)/i;
// "£30,000 a year" on its own is also what a platform costs, so a longer sentence has to be about the job.
const YEAR_AFTER = new RegExp(String.raw`^${YEARLY}|^ ?(?:annually|yearly|pro[- ]?rata|depending|dependent)\b`, "i");
const ABOUT_JOB = /\b(?:receive|role|job|position|post|candidate)\b/i;

const FROM = /\b(?:from|starting at|starts? at|at least|over|above|more than|(?:no|not) less than|excess of|upwards of|min\.?|minimum(?: [a-z]{1,12}){0,3}:?) ?$/i;
const UP_TO = /\b(?:up to|max\.?|maximum(?: [a-z]{1,12}){0,3}:?|as much as|no more than) ?$/i;
// "£28,000+" has no top. "£28,000 + bonus" has.
const AND_MORE = /^\+|^ \+ ?(?:$|[.,;)|])|^ ?(?:GBP |per annum |p\.?a\.? |a year )?(?:and (?:above|up|over|upwards)|or (?:more|above|over)|upwards|minimum|min\b|plus ?(?:$|[.,;)|]|DOE|depending))/i;
const LONDON_EXTRA = /\blondon (?:weighting|allowance|supplement|uplift)\b/i;
const INCLUDES_LONDON = /\binc(?:l\w*)?\.? (?:of |the |an? )*(?:\S{1,10} )?(?:inner |outer )?london\b/i;
const PART_TIME = /\bpro[- ]?rata\b|\bpart[- ]time\b|\bFTE\b|\bfull[- ]time equivalent\b|(?<![\d.])(?:[1-9]|[12]\d|3[0-2])(?:\.\d+)? ?(?:h|hrs?|hours?)(?: per| a| \/)? ?week\b/i;

const SENTENCE_END = /(?<!\b(?:c|ca|approx|min|max|p\.? ?a|e\.g|i\.e|inc|incl))[.!?] |[|•·;]/g;
const CLAUSE_START = /[,(+:]| \/ |\b(?:plus|and|with)\b/gi;
const CLAUSE_END = /[,()+.;|£]|\b(?:plus|and|with)\b/i;

function lastEnd(re: RegExp, text: string): number {
  let end = -1;
  for (const found of text.matchAll(re)) end = found.index + found[0].length;
  return end;
}

/** "28,000" · "28.5" · "30 000". NaN for a slip such as "100,00", so nothing is built on it. */
function amount(text: string, thousands: boolean): number {
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d{2,3} 000|\d+)(?:\.\d{1,2})?$/.test(text)) return NaN;
  return Number(text.replace(/[, ]/g, "")) * (thousands ? 1000 : 1);
}

// Text with more money in it than this is a price list, not an advert.
const MOST_FIGURES = 300;

type Figure = { low: number; high: number | null; start: number; end: number };

/** The figure or range at one match, or where to look next when it is not one. */
function figureAt(line: string, m: RegExpExecArray): Figure | { next: number } {
  const [first, k1, big1] = m[1] ? [m[1], m[2], m[3]] : [m[9], m[10], m[11]];
  const [joiner, sign, second, k2, big2] = m[1] ? [m[4], m[5], m[6], m[7], m[8]] : ["-", "", m[12], m[13], m[14]];
  const start = m.index;
  const firstEnd = start + m[0].indexOf(first) + first.length + (k1?.length ?? 0) + (big1?.length ?? 0);
  const end = start + m[0].length;
  if (big1 || (second && big2)) return { next: end };
  const alone = (high: number | null = null, at = firstEnd): Figure => ({ low: amount(first, !!k1), high, start, end: at });
  if (!second) { const one = alone(null, end); return { ...one, high: one.low }; }
  const plain = amount(first, false);
  const low = amount(first, !!k1 || (!!k2 && plain < 1000)); // "£28-32k"
  const high = amount(second, !!k2);
  if (joiner.toLowerCase() === "and" && !/\bbetween ?$/i.test(line.slice(Math.max(0, start - 12), start))) return { ...alone(), high: alone().low };
  if (Number.isNaN(high)) return { low, high: null, start, end };
  // "£28k - 40 hours a week" is one figure. "£28k-32" may be a range, so the top is not certain.
  if (!sign && !k2 && high < 1000 && low >= 1000)
    return { ...alone(), high: k1 && high > plain && !/^ ?(?:%|(?:hours?|hrs?|days?|weeks?|months?)\b)/i.test(line.slice(end, end + 8)) ? null : low };
  if (high < low) return { ...alone(), high: low };
  // "deals from £20k to £200k"
  return high > low * 4 ? { next: end } : { low, high, start, end };
}

type Read = { kind: "pay"; low: number | null; high: number | null; partTime: boolean; labelled: boolean; onTop: boolean } | { kind: "total" };

/** What one figure is: the job's yearly pay, a total with commission in it, or neither (null). */
function readFigure(line: string, at: Figure, previousEnd: number, underPay: boolean, underOther: boolean, inPaySentence: boolean): Read | null {
  if (!(at.low >= 10_000 && at.low < 1_000_000)) return null;
  const before = line.slice(Math.max(0, at.start - 200), at.start);
  const sentence = before.slice(Math.max(0, lastEnd(SENTENCE_END, before)));
  const lead = sentence.slice(Math.max(0, sentence.length - (at.start - previousEnd))); // since the figure before
  const clause = lead.slice(Math.max(0, lastEnd(CLAUSE_START, lead.replace(/: ?$/, " "))));
  const after = line.slice(at.end, at.end + 80).replace(/^ ?GBP\b/i, "");
  const cut = after.search(CLAUSE_END);
  const next = cut < 0 ? after : after.slice(0, cut);
  if (RATE_AFTER.test(after) || RATE_BEFORE.test(clause)) return null;

  const payWord = lastEnd(PAY, clause);
  if (NOT_THIS_JOB.test(sentence) || NOT_THIS_JOB_AFTER.test(after)) return null;
  const otherWord = lastEnd(OTHER_BEFORE, clause.replace(/\bon[- ]target\b/gi, ""));
  if (otherWord > payWord || OTHER_AFTER.test(cut < 0 ? after : after.slice(0, cut + 1))) return null;
  if (ONLY_COMMISSION.test(line) || TOTAL.test(clause) || TOTAL_AFTER.test(after) || EARN.test(clause)) return { kind: "total" };

  // A line that is only the figure, or a place and the figure: "£28,000 - £32,000 + Benefits", "London £40k".
  const words = lead.match(/[a-z][a-z'&-]*/gi)?.length ?? 0;
  const bare = !underOther && words <= 3 && /^ ?(?:$|[-–—+,(|;)•·]|plus\b|and\b|with\b|or\b|inc(?:l\w*)?\b|DOE\b)/i.test(after);
  const yearly = YEAR_AFTER.test(after) && (words <= 3 || ABOUT_JOB.test(sentence) || ABOUT_JOB.test(next));
  if (!inPaySentence && !underPay && !bare && !yearly && !PAY_AFTER.test(after) && lastEnd(PAY, sentence) < 0) return null;

  const near = line.slice(Math.max(0, at.start - 60), at.end + 60);
  const open = AND_MORE.test(after) || (at.high === at.low && FROM.test(before)) || (LONDON_EXTRA.test(after) && !INCLUDES_LONDON.test(after));
  return {
    kind: "pay",
    low: at.high === at.low && UP_TO.test(before) ? null : at.low,
    high: open ? null : at.high,
    partTime: PART_TIME.test(near),
    labelled: BASIC.test(clause) || BASIC.test(next),
    onTop: ON_TOP.test(near),
  };
}

/** The yearly pay in pounds that an advert states: the highest, when it names several jobs or cities. Null when it states none. */
export function statedSalary(text: string): StatedSalary | null {
  const pay: Extract<Read, { kind: "pay" }>[] = [];
  let total = false;
  let partTime = false;
  let figures = 0;
  let underPay = false; // The lines under a "Salary" heading.
  let underOther = false; // The line under "Referral bonus".
  for (const raw of String(text ?? "").split(/[\r\n]+/)) {
    const line = raw.replace(/[\s\u200b]+/g, " ").trim();
    if (!line) continue;
    if (line.length < 60 && /\bpart[- ]time\b/i.test(line) && !/\bfull[- ]time\b/i.test(line)) partTime = true;
    let found = false;
    let previousEnd = 0;
    MONEY.lastIndex = 0;
    for (let m = MONEY.exec(line); m; m = MONEY.exec(line)) {
      if (++figures > MOST_FIGURES) return null;
      const at = figureAt(line, m);
      if ("next" in at) { MONEY.lastIndex = at.next; continue; }
      MONEY.lastIndex = at.end;
      const read = readFigure(line, at, previousEnd, underPay, underOther, found && !/[.!?] /.test(line.slice(previousEnd, at.start)));
      previousEnd = at.end;
      if (!read) continue;
      if (read.kind === "total") total = true;
      else { pay.push(read); found = true; }
    }
    const heading = !found && line.length <= 60 && !/\d/.test(line);
    underPay = heading ? lastEnd(PAY, line) >= 0 : underPay && found;
    underOther = heading && !underPay && lastEnd(OTHER_BEFORE, line) >= 0;
  }
  if (!pay.length) return null;
  const known = pay.filter((p) => p.high !== null).sort((a, b) => b.high! - a.high! || Number(b.labelled) - Number(a.labelled));
  // "From £30,000" is answered by "£30,000 to £35,000" elsewhere in the advert, and by nothing else.
  const open = pay.filter((p) => p.high === null && !known.some((k) => p.low !== null && (k.low ?? 0) <= p.low && k.high! > p.low));
  const top = known[0] ?? open.sort((a, b) => (b.low ?? 0) - (a.low ?? 0))[0];
  // Beside a total such as "OTE £45,000", only a figure the advert calls the basic pay is certain.
  const certain = !open.length && (!total || top.labelled);
  if (!certain && top.low === null) return null;
  return { low: top.low, high: certain ? top.high : null, partTime: partTime || top.partTime, basic: total || top.onTop };
}

// ── Against the visa ─────────────────────────────────────────────────────────

// National pay scales, or prison officers: GOV.UK has other rules for them.
const OTHER_RULES_TITLE = /\b(?:nurs(?:e|es|ing|ery)|midwi\w+|teach(?:er|ers|ing)|head ?teacher|lecturer|professor|tutor|carers?|caregiver|care (?:assistant|worker|home|support)|support worker|social worker|health ?care|doctors?|physicians?|surgeon|GP|dentist|dental|paramedic|pharmac\w+|physio\w*|therapists?|radiograph\w+|psycholog\w+|psychiatr\w+|clinical (?:lead|nurse|fellow|specialist|scientist|manager)|clinician|medical|prison)\b/i;
const OTHER_RULES_COMPANY = /\b(?:NHS|hospitals?|hospice|health ?care|health board|care|schools?|colleges?|universit(?:y|ies)|academ(?:y|ies)|nurser(?:y|ies)|surgery|medical cent(?:re|er)|prisons?)\b/i;
const OTHER_RULES_TEXT = /\b(?:agenda for change|NHS (?:foundation )?trust|health board|academy trust|our (?:school|college|university|care homes?|nursery|hospital|hospice|pupils))\b/i;

export type VisaSalary = { under: boolean; text: string; url: string };

/** What the stated pay means for a person who needs a sponsor now or will need one later. Null when there is nothing certain to say. */
export function visaSalary(text: string, title: string, company: string, status: string | null | undefined): VisaSalary | null {
  if (status !== "needs_sponsorship" && status !== "time_limited") return null;
  if (OTHER_RULES_TITLE.test(title) || OTHER_RULES_COMPANY.test(company) || OTHER_RULES_TEXT.test(text)) return null;
  const pay = statedSalary(title + "\n" + text);
  if (!pay || pay.high === null) return null;
  if (pay.high < VISA_PAY_LESS) return { under: true, text: pay.basic ? BASIC_UNDER : PAY_UNDER, url: VISA_PAY_URL };
  // Part-time pay is often written as the full-time amount, so what this job pays is not certain.
  return pay.high < VISA_PAY && !pay.partTime ? { under: false, text: pay.basic ? BASIC_FOR_SOME : PAY_FOR_SOME, url: VISA_PAY_LESS_URL } : null;
}

/** Why low pay makes a job a stretch: only for a person who needs a sponsor now. Never a skip, because pay may be negotiable. */
export function visaStretch(...job: Parameters<typeof visaSalary>): string | null {
  const pay = job[3] === "needs_sponsorship" ? visaSalary(...job) : null;
  return pay?.under ? pay.text : null;
}
