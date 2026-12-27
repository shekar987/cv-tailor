// The application form, read before a CV is made (JH-86, 27 Dec 2026). A
// Greenhouse posting is imported with its form's own questions; checkForm()
// puts each beside the user's saved Eligibility answers. No model, no credit,
// no network.
//
// The states, and which way they lean: a wrong "stop" costs the user a job
// they could have had, so a stop needs a required, closed list on which every
// choice is plainly untrue for them, or a choice that says the employer does
// not sponsor when they need it to start. A choice we cannot read, a list that
// may only lack the user's own visa, and any text box are a "risk" or
// "you_answer". An answer the user has not saved is never guessed.
//
// Which stored answer a question asks for is lib/answerBank's to say
// (matchQuestion). What is added here is what a closed list needs on top:
// questions turned round ("… without sponsorship?"), other countries, and
// which of the choices the saved answer makes true.
//
// Consent, criminal-record and diversity questions are dropped by
// formQuestions() before anything reads them, on the server and here.
import { answerNote, buildAnswerBank, matchQuestion, type AnswerKey } from "./answerBank.ts";
import { decodeEntities } from "./importJob/text.ts";
import { normalizeCountry, type Eligibility } from "./knockouts.ts";

/** Greenhouse's question, cut to what is read here. */
export type FormQuestion = { label: string; required: boolean; /** Never answered from what is saved. */ own?: boolean; fields: { type: string; values: { label: string }[] }[] };
export type FormState = "fine" | "risk" | "stop" | "you_answer";
export type FormItem = {
  question: string;
  required: boolean;
  yourAnswer: string | null;
  state: FormState;
  /** One plain sentence for a stop or a risk. */
  reason: string | null;
  /** What the question screens on, as "about …"; null for the rest. */
  topic: "your right to work" | "office days" | "your nationality" | "full-time work" | null;
};

const MAX_QUESTIONS = 80;
const MAX_OPTIONS = 300;
const MAX_LABEL = 400;

const VISA_TOPIC_RE = /\bright\s+to\s+(?:live\s+and\s+)?work\b|\bsponsor|\bvisas?\b|\bwork\s+permit\b/i;
const DIVERSITY_RE =
  /\bgender\b|\bpronouns?\b|\bethnic|\brac(?:e|ial)\b|\bsexual(?:ity)?\b|\btransgender\b|\bdisab(?:led|ilit)|\bneurodiver|\breligio|\bmarital\b|\bpregnan|\bveteran\b|\bdate\s+of\s+birth\b|\bage\s+(?:group|range|bracket)\b|\bhow\s+old\b|\bsocio-?\s?economic|\bfree\s+school\s+meals\b|\bparent\w*\b[^?]*\b(?:occupation|job|work|education|qualif\w*|degree|university)\b|\bhousehold\s+earner|\bdiversity\b|\bequal\s+opportunit|\bdemographic/i;
const ACKNOWLEDGE_RE = /\backnowledg|\bagree\b|\baccept\b|\bconfirm\b|\bconsent\b|\bunderstand\b/i;

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const text = (v: unknown): string => (typeof v === "string" ? decodeEntities(v).replace(/<[^<>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) : "");
const straight = (s: string): string => s.replace(/[‘’]/g, "'");

/** The choices of a closed list, or null for a text box, a file, or a list we could not read whole. */
function choices(q: FormQuestion): string[] | null {
  const [field, more] = q.fields;
  return !more && /^multi_value_(?:single|multi)_select$/.test(field?.type ?? "") && field.values.length > 0 ? field.values.map((v) => v.label) : null;
}

/** Greenhouse's `questions`, cut down and without the ones that are not ours to read. Safe on any input, and on its own output. */
export function formQuestions(raw: unknown): FormQuestion[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_QUESTIONS).flatMap((item) => {
    const q = obj(item);
    const label = text(q?.label);
    if (!q || !label || !Array.isArray(q.fields)) return [];
    const { blocked } = matchQuestion(label);
    if (DIVERSITY_RE.test(label) || blocked === "convictions" || (blocked && !VISA_TOPIC_RE.test(label))) return [];
    const fields = q.fields.slice(0, 5).flatMap((f) => {
      const field = obj(f);
      if (!field) return [];
      const labels = Array.isArray(field.values) ? field.values.map((v) => text(obj(v)?.label)) : [];
      // Half a list could hide the choice that fits, so it counts as open.
      const whole = labels.length <= MAX_OPTIONS && labels.every(Boolean);
      return [{ type: typeof field.type === "string" ? field.type.slice(0, 40) : "", values: whole ? labels.map((l) => ({ label: l })) : [] }];
    });
    const question = { label, required: q.required === true, ...(q.own === true ? { own: true } : {}), fields };
    const options = choices(question);
    if (options?.length === 1 && ACKNOWLEDGE_RE.test(options[0]) && !VISA_TOPIC_RE.test(label + options[0])) return [];
    return [question];
  });
}

// ── What a choice says about the right to work ──────────────────────────────

const FOREIGN_RE =
  /\b(?:US|USA|EU|EEA|UAE)\b|\bU\.S\.|\b(?:United States|America|Canada|Mexico|Brazil|France|Germany|Netherlands|Dutch|Belgium|Luxembourg|Spain|Portugal|Italy|Switzerland|Austria|Sweden|Denmark|Norway|Finland|Poland|Romania|Hungary|Greece|Estonia|Latvia|Lithuania|Czech|Bulgaria|Turkey|Israel|India|Pakistan|China|Japan|Korea|Singapore|Hong Kong|Australia|New Zealand|South Africa|Nigeria|Kenya|Europe|European|Schengen)\b|(?<!Northern )\bIreland\b/;
const UK_RE = /\bUK\b|\bU\.K\.|\b(?:United Kingdom|Great Britain|England|Scotland|Wales|Northern Ireland|London)\b/i;
const ALWAYS_RE = /\b(?:permanent(?:ly)?|unrestricted|indefinite(?:ly)?|unlimited)\b/i;
const FUTURE_RE = /\b(?:future|later|eventually)\b/i;
const NEGATIVE_RE = /\b(?:no|not|never|nor|without|cannot)\b|n't\b/i;
// A named status or visa: true of some people with the user's saved answer, not all.
const STATUS_RE = /\bcitizen|\bsettled\b|\bsettlement\b|\bindefinite\b|\bILR\b|\bpassport\b|\babode\b|\bbritish\b|\birish\b/i;
const NAMED_VISA_RE = /\bskilled\b|\bstudent\b|\bgraduate\b|\btier\b|\btalent\b|\bdepend[ae]nt\b|\bspouse\b|\bpartner\b|\bfamily\b|\bancestry\b|\byouth\b|\brefugee\b|\bmigrant\b|\bblue card\b|\broute\b|\bstatus\b|\bleave\b/i;
const PERMANENT_RE =
  /\b(?:british|uk|irish)\s+(?:or\s+(?:british|irish)\s+)?(?:citizen|passport)|\bcitizen\s+of\s+(?:the\s+)?(?:uk|united kingdom)\b|\bsettled\s+status\b|\bindefinite\s+leave\b|\bILR\b|\bright\s+of\s+abode\b|\b(?:permanent|unrestricted|indefinite|unlimited)\s+(?:residen\w+|leave|(?:legal\s+)?right|permission)\b/i;
// Words that make a permanent-sounding choice something else ("Spouse of a British citizen", "Pre-Settled").
const NOT_PLAIN_RE = /\b(?:no|not|non|without|pre|spouse|partner|family|depend[ae]nt|overseas|temporary|limited|require\w*|need\w*|sponsor\w*|appl(?:y|ied|ying)|pending|other|equivalent)\b|n't\b/i;
const EMPLOYER_NO_RE =
  /\b(?:unable|not able|not in a position)\s+to\s+(?:offer|provide|support|give|sponsor)\b|(?:\b(?:cannot|not)|n't)\s+(?:currently\s+)?(?:offer|provide|support|sponsor)(?:ing)?\b|\bsponsorship\s+(?:\w+\s+){0,2}?(?:not|cannot|\w+n't)\s+(?:be\s+)?(?:currently\s+)?(?:available|offered|provided|possible|supported)\b|\bno\s+(?:visa\s+)?sponsorship\s+(?:is\s+|will\s+be\s+)?(?:available|offered|provided)\b/i;
const HEDGED_RE = /\b(?:may|might|some|all|certain|most|always|guarantee\w*|unless|except|if|my|me|i\s+(?:cannot|can't|do\s+not|don't|am))\b/i;
const employerSaysNo = (s: string): boolean => /\bsponsor/i.test(s) && EMPLOYER_NO_RE.test(straight(s)) && !HEDGED_RE.test(straight(s));

// permanent / never: true only for someone who will never need sponsorship.
// free: no sponsorship needed now. later: allowed now, but it ends or will
// need sponsorship. needs: sponsorship needed. escape: "Other", "Prefer not to
// say". unsure: anything else, a named visa included.
type Kind = "permanent" | "never" | "free" | "later" | "needs" | "escape" | "unsure";
type Choice = { label: string; kind: Kind; bare: boolean };

/** `rights`: Yes means "I have the right to work"; otherwise Yes means "I need sponsorship". */
function readChoice(label: string, rights: boolean): Choice {
  const s = straight(label);
  const lead = /^\s*(?:(yes)\b|(no)\b(?=\s*(?:[^\w\s]|$|i\b|we\b|but\b|and\b)))[\s,.;:–—-]*/i.exec(s);
  const yes = !!lead?.[1];
  const rest = lead ? s.slice(lead[0].length) : s;
  const is = (kind: Kind): Choice => ({ label, kind, bare: !rest.trim() });
  if (/^(?:other|none|n\/a|not\s+(?:applicable|sure)|unsure|prefer)\b/i.test(s)) return is("escape");
  const saysNeed = lead ? (rights ? !yes : yes) : null;
  const negative = NEGATIVE_RE.test(rest);
  const sponsor = /\bsponsor/i.test(rest);
  if (PERMANENT_RE.test(rest)) return is(NOT_PLAIN_RE.test(rest) || (/\bvisa\b/i.test(rest) && !ALWAYS_RE.test(rest)) || saysNeed ? "unsure" : "permanent");
  if (STATUS_RE.test(rest) || ALWAYS_RE.test(rest)) return is("unsure");
  if (/\btemporary\b|\btime[- ]limited\b|\blimited leave\b|\bexpir/i.test(rest) && !negative) return is("later");
  if (FUTURE_RE.test(rest)) {
    if (/\bbut\b/i.test(rest) || (!negative && !/\b(?:now|currently|any)\b/i.test(rest))) return is("later");
    if (negative && saysNeed !== true) return is("never");
  }
  // "No, I do not require sponsorship" to "Do you have the right to work?" says two things at once.
  const crossed = sponsor && negative && !employerSaysNo(label);
  if (saysNeed === true) return is(crossed || (rights && NAMED_VISA_RE.test(rest)) ? "unsure" : "needs");
  if (sponsor) return is(negative ? (saysNeed === false || /\b(?:need|requir)/i.test(rest) ? "free" : "unsure") : /\b(?:need|requir)/i.test(rest) ? "needs" : "unsure");
  if (/\bvisas?\b/i.test(rest) || NAMED_VISA_RE.test(rest)) return is("unsure");
  const plain = !rest.trim() || /\bright\s+to\s+(?:live\s+and\s+)?work\b|\b(?:authori[sz]ed|eligible|entitled|permitted|able|legally)\b|^i\s+(?:do|am|have|can|will)\b/i.test(rest);
  if (saysNeed === false) return is(plain ? "free" : "unsure");
  return is(plain ? (negative ? "needs" : "free") : "unsure");
}

/** The one choice we may name as the user's answer: never a status or visa they have not told us they hold. */
function pick(fits: Choice[]): string | null {
  const only = fits.find((c) => c.bare) ?? (fits.length === 1 ? fits[0] : null);
  return only && !STATUS_RE.test(only.label) && !NAMED_VISA_RE.test(only.label) && !FOREIGN_RE.test(only.label) ? only.label : null;
}

type Read = { state: FormState; yourAnswer?: string | null; reason?: string | null };

function readVisaQuestion(label: string, ask: string, key: AnswerKey, options: string[] | null, required: boolean, needNow: boolean, needEver: boolean, sentence: string | null): Read {
  const need = needNow ? "You need sponsorship to start" : "You will need sponsorship later";
  const screened = `${need}, and employers often screen on this.`;
  const choose = `${need}. Pick the choice that is true for you, or ask the employer.`;
  const plainAsk = straight(ask).replace(/\([^()]*\)/g, " ");
  const turned = /\bwithout\s+(?:\w+\s+){0,4}sponsor/i.test(plainAsk);
  const rights = turned || key === "right_to_work" || key === "visa_details";
  const always = ALWAYS_RE.test(ask);
  const future = key === "sponsorship_future" || always || /\bfuture\b/i.test(ask);

  if (!options) {
    // A box takes the whole sentence, which is true whichever way the question is put.
    const risky = needNow || (needEver && (future || key === "visa_details"));
    return { state: risky ? "risk" : "fine", yourAnswer: sentence, reason: risky ? screened : null };
  }
  if (needNow && options.some(employerSaysNo)) return { state: "stop", reason: "The form says they do not sponsor visas, and you need sponsorship to start." };

  // Two questions in one, or a "not" inside it: Yes could mean either.
  const unclear =
    (plainAsk.match(/\?/g)?.length ?? 0) > 1 || /(?:\bnot|n't)\s+(?:need|requir)\w*\s[^.?]*sponsor/i.test(plainAsk) ||
    (!turned && /\b(?:right to work|eligible|authori[sz]ed|entitled)\b[^?]*\b(?:or|and)\b[^?]*\b(?:need|requir)\w*\b[^?]*\bsponsor/i.test(plainAsk));
  if (unclear) return needEver ? { state: "risk", reason: choose } : { state: "you_answer" };

  const all = options.map((o) => readChoice(o, rights));
  const of = (...kinds: Kind[]) => all.filter((c) => kinds.includes(c.kind));

  if (!needEver) {
    const fits = of("permanent", "never", "free");
    const answer = pick(fits);
    return fits.length > 1 || answer ? { state: "fine", yourAnswer: answer } : { state: "you_answer" };
  }
  if (!needNow) {
    const later = of("later");
    if (later.length) return { state: "risk", yourAnswer: pick(later), reason: pick(later) ? screened : choose };
    const free = of("free");
    if (!future && free.length && of("free", "needs", "escape").length === all.length) return { state: "fine", yourAnswer: pick(free) };
  }
  const untrue = needNow || future ? of("permanent", "never", "free") : of("permanent", "never");
  if (untrue.length === all.length) {
    const why = needNow ? "you need sponsorship to start" : "your right to work has an end date";
    return required ? { state: "stop", reason: `No choice on the form is true for you: ${why}.` } : { state: "risk", reason: "No choice on the form is true for you, but you can leave this one blank." };
  }
  const fits = needNow || future ? of("needs") : [];
  if (fits.length && fits.every((c) => FOREIGN_RE.test(c.label))) return { state: "risk", reason: `${need}, and no choice names a UK visa. Ask the employer which to pick.` };
  // "… now and in the future?" on its own does not say how far ahead.
  const answer = !needNow && rights && !turned && !always ? null : pick(fits);
  return { state: "risk", yourAnswer: answer, reason: answer ? screened : choose };
}

// ── Office days ─────────────────────────────────────────────────────────────

const OFFICE_RE = /\b(?:our|the|your|an)\b[^?.]{0,40}\boffices?\b|\bon[- ]?site\b|\bhybrid\b|\bcommut(?:e|ing|able)\b|\bin[- ]person\b/i;
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/** "3x a week", "2 to 3 days": the days asked or offered, or null unless exactly one figure is given for a week. */
function weeklyDays(s: string): { min: number; max: number } | null {
  if (/\b(?:month|year|quarter|fortnight|home|remote(?:ly)?|experience)\b/i.test(s)) return null;
  const n = "([1-7]|one|two|three|four|five)";
  const found = [...s.toLowerCase().matchAll(new RegExp(`\\b${n}(?:\\s*(?:-|–|to|or)\\s*${n})?\\s*(?:x\\b|times\\b|days?\\b)`, "g"))];
  if (found.length !== 1) return null;
  const value = (w: string) => NUMBERS[w] ?? Number(w);
  const min = value(found[0][1]);
  return { min, max: found[0][2] ? value(found[0][2]) : min };
}

function readOfficeQuestion(label: string, mine: string | null): Read {
  if (!mine) return { state: "you_answer" };
  const asked = weeklyDays(label);
  const have = weeklyDays(mine);
  if (!asked || !have) return { state: "you_answer", yourAnswer: mine };
  if (have.max >= asked.max) return { state: "fine", yourAnswer: mine };
  if (have.max < asked.min) return { state: "risk", yourAnswer: mine, reason: `The form asks for ${asked.min} office days a week, more than you told us you can do.` };
  return { state: "you_answer", yourAnswer: mine };
}

// ── The form ────────────────────────────────────────────────────────────────

// matchQuestion is generous with near misses ("require relocation to work in
// the UK"); a gate needs the words themselves.
const VISA_WORDS_RE = /\bsponsor|\bvisas?\b|\bpermits?\b|\bright\s+to\s+(?:live\s+and\s+)?work\b|\bimmigration\b|\bresidency\b|\b(?:eligib|entitle|authori[sz]|permitted|permission|allowed|legal)\w*/i;
const VISA_KEYS: ReadonlySet<AnswerKey> = new Set<AnswerKey>(["sponsorship", "sponsorship_future", "right_to_work", "visa_details"]);

/**
 * Each question on the form beside the user's own saved answers, in the form's order.
 * `place`: the job's location. "The right to work where this job is based" is not the
 * user's UK answer when the job is in Germany.
 */
export function checkForm(raw: unknown, e: Eligibility | null | undefined, place = ""): FormItem[] {
  const bank = buildAnswerBank(e);
  const saved = (key: AnswerKey) => bank.find((x) => x.key === key)?.answer ?? null;
  const countries = e?.rightToWork.countries ?? [];
  const forUk = countries.length === 0 || countries.some((c) => normalizeCountry(c) === "uk");
  const abroad = FOREIGN_RE.test(place) && !UK_RE.test(place);

  return formQuestions(raw).map((q) => {
    const { label, required } = q;
    const options = choices(q);
    const item = (topic: FormItem["topic"], r: Read): FormItem => ({ question: label, required, yourAnswer: r.yourAnswer ?? null, state: r.state, reason: r.reason ?? null, topic });
    const yours: Read = { state: "you_answer" };
    if (/\bnationalit|\bcitizen/i.test(label)) {
      // Theirs to answer, but a plain "we do not sponsor" beside it is worth saying.
      const now = saved("sponsorship") === "Yes";
      if (forUk && !abroad && employerSaysNo(label) && saved("sponsorship_future") === "Yes")
        return item("your right to work", { state: "risk", reason: `The form says they do not sponsor visas, and you ${now ? "need sponsorship to start" : "will need sponsorship later"}.` });
      return item("your nationality", yours);
    }
    if (/\bexperience[ds]?\b/i.test(label)) return item(null, yours);

    // "We cannot sponsor visas. Do you have the right to work?": the part that asks.
    const asks = label.split(/(?<=[.!?])\s+/).filter((s) => s.endsWith("?"));
    const ask = asks.length ? asks.join(" ") : label;
    const match = matchQuestion(ask);
    const { key } = match;

    if (matchQuestion(label).blocked) return item("your right to work", yours);
    if ((key && VISA_KEYS.has(key) && VISA_WORDS_RE.test(ask)) || (!key && VISA_TOPIC_RE.test(ask))) {
      const elsewhere = FOREIGN_RE.test(label) || (abroad && !UK_RE.test(label)) || !forUk || /\b(?:what|which)\b[^?.]*\bcountr/i.test(ask);
      if (!key || saved(key) === null || elsewhere || weeklyDays(label)) return item("your right to work", yours);
      const needNow = saved("sponsorship") === "Yes";
      const needEver = saved("sponsorship_future") === "Yes";
      const read = readVisaQuestion(label, ask, key, options, required, needNow, needEver, saved("visa_details"));
      if (needEver && read.state !== "stop" && [label, ...(options ?? [])].some(employerSaysNo)) {
        read.state = "risk";
        read.reason = `The form says they do not sponsor visas, and you ${needNow ? "need sponsorship to start" : "will need sponsorship later"}.`;
      }
      if (read.state === "fine") read.reason = answerNote(match, e);
      return item("your right to work", read);
    }
    if (key === "office_days" || (!key && OFFICE_RE.test(label) && !/\b(?:microsoft|ms)\s+office\b/i.test(label))) return item("office days", readOfficeQuestion(label, saved("office_days")));
    if (key === "full_time" && !/\beducation\b|\bstud(?:y|ies|ying|ent)|\bdegree\b|\bcourse\b/i.test(label)) {
      const mine = saved(key);
      const choice = options?.find((o) => mine && o.toLowerCase().startsWith(mine.toLowerCase())) ?? null;
      if (!mine || (options && !choice)) return item("full-time work", yours);
      return item("full-time work", mine === "No" ? { state: "risk", yourAnswer: choice ?? mine, reason: "You told us you cannot work full time, and employers often screen on this." } : { state: "fine", yourAnswer: choice ?? mine });
    }
    if (key === "start_date" || key === "salary_expectation" || key === "owned_at_work") {
      const mine = saved(key);
      return item(null, { state: mine && !options ? "fine" : "you_answer", yourAnswer: mine });
    }
    return item(null, yours);
  });
}

/** The stops, then the risks. */
export function formGates(items: FormItem[] | null | undefined): FormItem[] {
  return [...(items ?? []).filter((i) => i.state === "stop"), ...(items ?? []).filter((i) => i.state === "risk")];
}

/** The one line when there is no stop or risk: only as sure as the user's saved answers allow. */
export function formLine(items: FormItem[]): string {
  const open = [...new Set(items.filter((i) => i.state === "you_answer" && i.topic).map((i) => i.topic))];
  if (!open.length) return "The form asks nothing that rules you out.";
  const about = open.length > 1 ? `${open.slice(0, -1).join(", ")} and ${open[open.length - 1]}` : open[0];
  return `Check what the form asks about ${about}. We can't answer that for you.`;
}
