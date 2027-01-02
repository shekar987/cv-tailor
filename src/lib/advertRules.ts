import { detectGates, sponsorAnswer, type Gate } from "./knockouts.ts";
import { theirYears } from "./yearsLimit.ts";
import { titleIn, type Advert } from "./agent/visitorCheck.ts";
import { advertClosing } from "./advertClosing.ts";
import { advertEmployer } from "./advertEmployer.ts";

const topics = ["sponsorship", "clearance", "language", "licence", "years", "degree"] as const;
type Topic = typeof topics[number];
const labels = {
  clearance: "Security clearance", language: "Language", licence: "Licence or qualification",
  years: "Years of experience", degree: "Degree",
};
// The label says only what the advert says. A refusal comes first: "right to work" beside it must never hide it.
const VISA_LABELS = ["No visa sponsorship", "They can sponsor a visa", "Sponsorship may be possible", "Citizenship or a permanent right to work", "About visa sponsorship", "Right to work"] as const;
const MAYBE = /\bsponsor\w*\b[^.;,]{0,30}\b(?:may|might|could)\b|\b(?:may|might|could)\b[^.;,]{0,30}\bsponsor|\bwhere\s+(?:applicable|appropriate|possible|eligible)\b|\bcase[- ]by[- ]case\b|\bsubject\s+to\b|\bsome\s+(?:roles|positions|cases)\b/i;
// The work itself, a sports club, or a refusal to refuse: none of these is a rule about the applicant's visa.
const NOT_THEIRS = /^\W*(?:you(?:['’]ll| will)?\s+(?:advise|manage|handle|support|explain|draft|review|help|process)\b|(?:advis|manag|handl|process|draft)ing\b)|\bsponsor\w*\s+(?:deals?|proposals?)\b|\bsponsor\w*\s+(?:requests?|enquir\w+)\s+(?:from|by|for)\s+(?:\w+\s+){0,2}(?:clubs?|charit\w+|events?|teams?|organi[sz]ations?|societ\w+)\b|\bnot\s+(?:refuse|reject|exclude|rule\s+out)\b/i;
const NO_VISAS = /\b(?:cannot|can['’]?t|unable\s+to|not\s+able\s+to|do\s+not|don['’]t|will\s+not|won['’]t)\s+(?:currently\s+)?(?:provide|offer|support|arrange|give)\s+(?:any\s+|work\s+)?visas?\b(?!\s*cards?)|\b(?:cannot|can['’]?t|unable\s+to|not\s+able\s+to|do\s+not|will\s+not)\s+(?:consider|accept|employ|hire)\b[^.;]{0,40}\b(?:need|require)s?\s+(?:a\s+|an?\s+work\s+)?(?:visas?|sponsorship)\b/i;
const NOT_THIS = /\bsponsor\w*\b[^.;]{0,60}\bnot\s+(?:available\s+)?(?:for\s+|in\s+)?this\s+(?:one|role|position|job|vacancy|post)\b/i;
function visaLabel(sentence: string, asksForCitizens: boolean): typeof VISA_LABELS[number] | undefined {
  if (NOT_THEIRS.test(sentence)) return undefined;
  if (NO_VISAS.test(sentence) || NOT_THIS.test(sentence)) return "No visa sponsorship";
  // "Visa sponsorship offered? No" is a question with its answer.
  const says = sponsorAnswer(sentence.replace(/\?\s+(?=\S)/, ": "));
  if (asksForCitizens && !/\bsponsor/i.test(sentence)) return "Citizenship or a permanent right to work";
  if (says === "no") return "No visa sponsorship";
  if (/\bsponsor/i.test(sentence) && MAYBE.test(sentence)) return "Sponsorship may be possible";
  if (says === "yes") return "They can sponsor a visa";
  // "Job seekers who require sponsorship are welcome to apply."
  if (/\bsponsor/i.test(sentence) && /\bwelcome\b/i.test(sentence)) return "Sponsorship may be possible";
  return says === "asks" ? "About visa sponsorship" : "Right to work";
}
const TOPIC_ONLY = /^[^.!]{0,60}\b(?:sponsor\w*|visas?)\b[^.!]{0,40}$/i;
const SHORT_NO = /^\W*(?:no|none|n\/a|unavailable|unfortunately\s+not|(?:no,?\s+)?(?:we\s+(?:do\s+not|don['’]t|cannot|can['’]t)|not\s+(?:currently\s+)?(?:available|offered|provided|possible))(?:\s+(?:for|at|in)\s+this\s+(?:role|position|job|time))?)\s*[.!]?\s*$/i;
function visaRow(gates: Gate[], text: string): Row | undefined {
  const found = gates.flatMap(g => {
    const label = visaLabel(g.requirement, g.value.kind === "sponsorship" && g.value.citizenship);
    return label ? [{ topic: "sponsorship" as const, label, quote: g.requirement, optional: label !== VISA_LABELS[0] && onlyAWish(g) }] : [];
  });
  // The gates keep four lines for a topic, and read a heading without the answer below it. A refusal there still counts.
  if (!found.some(row => row.label === VISA_LABELS[0])) {
    const lines = text.split(/\r?\n|(?<=[.!?])\s+/).map(line => line.replace(/^[\s•*·–-]+/, "").trim()).filter(Boolean);
    for (const [at, line] of lines.entries()) {
      if (line.length > 400 || !/\bsponsor|\bvisas?\b/i.test(line)) continue;
      const next = lines[at + 1] ?? "";
      // "Visa sponsorship: Yes" is answered already, whatever stands below it.
      const answered = TOPIC_ONLY.test(line) && SHORT_NO.test(next) && !/\byes\b/i.test(line) && sponsorAnswer(line) !== "yes";
      if (!answered && (line.length < 9 || visaLabel(line, false) !== VISA_LABELS[0])) continue;
      found.push({ topic: "sponsorship", optional: false, label: VISA_LABELS[0], quote: (answered ? line + (/[?:]$/.test(line) ? " " : ": ") + next : line).slice(0, 200) });
      break;
    }
  }
  return found.sort((a, b) => VISA_LABELS.indexOf(a.label) - VISA_LABELS.indexOf(b.label))[0];
}

// "3 years of experience, ideally in retail", "SC required, DV preferred": the wish is about the detail, the rule is firm.
const WISH = /\b(?:nice[- ]to[- ]have|preferred|preferably|preferable|ideal|ideally|desirable|bonus|plus|advantage|advantageous|beneficial|useful|not (?:essential|required))\b/i;
const DETAIL = /[\s,(\u2013\u2014-]+(?:ideally|preferably)\s+(?:in|within|with|from|at|on|for|supporting|building|gained)\b[^.;]*|[\s,(]+(?:DV|SC)\s+preferred\)?|[;,]\s*existing\s+clearance\b[^.;]*/gi;
function onlyAWish(gate: Gate) {
  if (gate.strictness !== "preferred") return false;
  return !WISH.test(gate.requirement) || WISH.test(gate.requirement.replace(DETAIL, ""));
}
// "With 70,000 partners and 25+ years of experience, Oakline is ...": the company's own years. Any word about the
// applicant, or about what is needed, keeps it a rule.
const COMPANY_YEARS = /^\W*(?:[Ww]ith|[Oo]ver|[Aa]fter|[Ff]or)\b[^.]{0,160}\byears\b[^.]{0,40},\s*(?:[A-Z][\w&'-]*(?:\s[A-Z][\w&'-]*){0,3}(?:,\s*(?:part|a|an|the)\b|\s(?:is|are|has|have|was|helps?|builds?)\b)|we(?:['’]re|['’]ve|\s(?:are|have|help|build|know))\b)/;
const ABOUT_THEM = /\b(?:you|your|candidates?|applicants?|must|requir\w+|essential|need\w*|minimum|at least|looking|expect\w*)\b/i;
const companyYears = (t: string) => theirYears(t) || (COMPANY_YEARS.test(t) && !ABOUT_THEM.test(t));

const SAYS_VISA = /\bsponsor|\bvisas?\b|\bwork permits?\b|\bskilled worker\b/i;
const SAYS_YEARS = /\b(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|several|multiple|few|many)\b\s*(?:\(\d{1,2}\)\s*)?(?:\+|plus|or more)?\s*(?:(?:-|\u2013|\u2014|to)\s*\d{1,2}\s*\+?\s*)?(?:full |solid |recent )?(?:years?|yrs?)\b|\bdecades?\b|\b\d{1,2}\s*\+?\s*months?\b|\b(?:a|one)\s+years?\b/i;
type Row = { topic: Topic; label: string; quote: string; optional?: boolean };

function read(text: string, title?: string) {
  const gates = detectGates(title ? title + "\n" + text : text, { publicList: true });
  const rows: Row[] = [];
  for (const topic of topics) {
    const matches = gates.filter(g => g.category === topic && !(topic === "years" && companyYears(g.requirement)));
    if (topic === "sponsorship") {
      const row = visaRow(matches, text);
      if (row) rows.push(row);
      continue;
    }
    const rule = matches.find(g => !onlyAWish(g));
    const wish = matches.find(onlyAWish);
    if (rule) rows.push({ topic, label: labels[topic], quote: rule.requirement });
    if (wish && wish.requirement !== rule?.requirement) {
      rows.push({ topic, label: labels[topic] + " (nice to have)", quote: wish.requirement, optional: true });
    }
  }
  const silent: string[] = [];
  // "Does not mention" is a claim about the whole advert. In doubt, nothing is said.
  if (!SAYS_VISA.test(text.replace(/\bvisa\s+(?:cards?|debit|credit|direct)\b|\b(?:mastercard|amex|paypal)(?:\s*(?:,|and|or|\/)\s*visa)\b|\bvisa(?:\s*(?:,|and|or|\/)\s*(?:mastercard|amex))/gi, " "))) silent.push("visa sponsorship");
  if (!SAYS_YEARS.test(text)) silent.push("years of experience");
  return { rows, silent };
}

export function advertRules(text: string, title?: string) {
  return read(text, title).rows;
}

// Prose often mentions another job. Only trust a self-contained heading at
// the start of a paragraph. Keep the usual board and multi-line readers.
function pastedHeading(text: string) {
  const first = text.trim().split(/\r?\n/, 1)[0];
  const sentence = first.split(/(?<=[.!?])\s+/, 1)[0];
  if (sentence === first && text.trim().includes("\n")) {
    const role = titleIn(text);
    return { role, employer: advertEmployer("", "", text, role) };
  }
  const heading = /^([^,;:!?]{2,80}) at ([^,;:!?]{2,80})(?:, [^,;:!?]{2,45})?$/i.exec(sentence.replace(/\.$/, ""));
  if (heading) {
    const [, role, name] = heading;
    const plain = !/\b(?:we|you|our|your|i|as|looking|seeking|hiring|recruiting|join|are|is|will|for|an?)\b/i.test(role);
    const company = /^[\p{Lu}\d][\p{L}\d&'’.+-]*(?: (?:[\p{Lu}\d][\p{L}\d&'’.+-]*|&|of|and|the)){0,7}$/u.test(name);
    if (plain && company && titleIn(role) === role) {
      const employer = advertEmployer("", "", role + " at " + name, role);
      if (employer) return {role, employer};
    }
  }
  return {role:"", employer:""};
}

export function checkAdvert({ text, title, company }: Advert, now = Date.now()) {
  const {role, employer} = title ? {role:title, employer: company || advertEmployer("", "", text, title)} : pastedHeading(text);
  const result = read(text, title);
  const ruleCount = result.rows.filter(row => !row.optional && row.label !== "They can sponsor a visa"
    && row.label !== "Sponsorship may be possible" && row.label !== "About visa sponsorship").length;
  return { title: role || "Job advert", ...((company || employer) ? { company: company || employer } : {}),
    ...result, ruleCount, closing: advertClosing(text, now) };
}
export type PublicCheck = ReturnType<typeof checkAdvert>;
