// The professional qualifications an advert needs before anyone can apply (solicitor, ACCA, CIPD,
// NMC, CEng, an HGV licence), and the ones a CV shows as held (JH-135).
//
// Import-free, and careful in both directions, like spokenLanguage.ts. A name alone proves nothing:
// "NMC standards", "report to a qualified solicitor" and "we pay for your CIPD" ask for nothing. One
// the advert only hopes for, or takes experience or study instead of, is left out. Whether the user
// holds it is never guessed: anything but a plain line on the CV leaves the question open.

type Kind = {
  /** How the question names it. "Level 5" or "(Class 1)" is added when the advert says so. */
  name: string;
  family: string;
  find: string;
  /** The letters mean other things too (cost per acquisition, call to action): they need company. */
  unsure?: boolean;
  /** Any of these names meets it: "a qualified accountant" is met by ACCA. */
  metBy?: string[];
  /** The word is also a job, so the advert must say "qualified", "admitted" or years since. */
  job?: boolean;
  /** What a CV line must also say: a nurse registered in another country is not on the NMC register. */
  proof?: RegExp;
};

const ACCOUNTANT = "an accountancy qualification";
const LAWYER = "a legal qualification";
const PQE = "experience after you qualified (PQE)";
const KINDS: Kind[] = [
  { name: "ACA", family: "money", find: "ACA|ICAEW" },
  { name: "ACCA", family: "money", find: "[AF]CCA" },
  { name: "CIMA", family: "money", find: "CIMA|[AF]CMA|CGMA" },
  { name: "CIPFA", family: "money", find: "CIPFA|CPFA" },
  { name: "ICAS", family: "money", find: "ICAS" },
  { name: "CPA", family: "money", find: "CPA", unsure: true },
  { name: "AAT", family: "money", find: "AAT" },
  { name: "CTA", family: "money", find: "CTA|[Cc]hartered [Tt]ax [Aa]dvis[eo]rs?", unsure: true },
  { name: "ATT", family: "money", find: "ATT(?!&)", unsure: true },
  { name: "CIA", family: "money", find: "CIA|CMIIA", unsure: true },
  { name: "FRM", family: "money", find: "FRM", unsure: true },
  { name: "CFA", family: "money", find: "CFA(?: [Cc]harter(?:holders?)?)?|[Cc]hartered [Ff]inancial [Aa]nalysts?" },
  { name: "a tax adviser qualification", family: "money", find: "[Qq]ualified (?:[A-Z][a-z]+ )?[Tt]ax [Aa]dvis[eo]rs?", metBy: ["CTA"] },
  { name: ACCOUNTANT, family: "money", find: "(?:[Qq]ualified|QUALIFIED|[Cc]hartered|[Cc]ertified) (?:[Mm]anagement |[Cc]ertified |[Ff]inancial )?(?:[Aa]ccountan(?:ts?|cy)|ACCOUNTANT|[Aa]ccounting(?= (?:leader|manager|professional)))|[Aa]ccountancy qualification", metBy: ["ACA", "ACCA", "CIMA", "CIPFA", "ICAS", "CPA"] },
  { name: "an actuary qualification", family: "money", find: "[Qq]ualified [Aa]ctuar(?:y|ies)|[Ff]ellow of the (?:IFoA|Institute and Faculty of Actuaries)" },
  { name: "CISI", family: "money", find: "CISI" },
  { name: "ACII", family: "money", find: "[AF]CII|[Cc]hartered [Ii]nsurer" },
  { name: "CeMAP", family: "money", find: "CeMAP|CEMAP" },
  { name: "DipPFS", family: "money", find: "Dip ?PFS|DipFA" },
  { name: "FCA approval", family: "fca", find: "(?:FCA|PRA)[ -](?:approved|registered|authori[sz]ed)(?: (?:person|individual|advis[eo]r|status))?|SMF ?\\d{1,2}[ -](?:approv(?:ed|al)|holder|status)" },
  { name: "a patent attorney qualification", family: "law", find: "[Pp]atent [Aa]ttorneys?|[Aa]dmitted to practi[cs]e before the (?:USPTO|EPO|UKIPO)", job: true },
  { name: "a solicitor qualification", family: "law", find: "[Ss]olicitors?|SOLICITOR", job: true },
  { name: "a barrister qualification", family: "law", find: "[Bb]arristers?", job: true },
  { name: "CILEX", family: "law", find: "CILEX|CILEx|[Cc]hartered [Ll]egal [Ee]xecutives?" },
  { name: LAWYER, family: "law", find: "[Ll]awyers?|[Aa]ttorneys?|[Ll]egally qualified", job: true, metBy: ["a solicitor qualification", "a barrister qualification"] },
  { name: "CGI", family: "law", find: "CGI(?: \\(ICSA\\))?|ICSA", unsure: true },
  { name: "CIPD", family: "hr", find: "(?:Assoc |[MF])?CIPD" },
  { name: "CIPS", family: "buying", find: "[MF]?CIPS" },
  { name: "CIM", family: "marketing", find: "CIM|[Cc]hartered [Mm]arketers?", unsure: true },
  { name: "NMC registration", family: "care", proof: /\bNMC\b/, find: "NMC(?: (?:[Rr]egist(?:ration|ered)|[Pp][Ii][Nn]))?|(?:[Rr]egistered|REGISTERED|[Qq]ualified) (?:(?:[Gg]eneral|[Aa]dult|[Mm]ental [Hh]ealth|[Cc]hildren's|[Ll]earning [Dd]isability|[Vv]eterinary) )?(?:[Nn]urses?|NURSE|[Mm]idwi(?:fe|ves))|RGN|RMN" },
  { name: "HCPC registration", family: "care", find: "HCPC(?: [Rr]egist(?:ration|ered))?" },
  { name: "GMC registration", family: "care", find: "GMC(?: [Rr]egist(?:ration|ered))?" },
  { name: "GDC registration", family: "care", find: "GDC(?: [Rr]egist(?:ration|ered))?" },
  { name: "GPhC registration", family: "care", proof: /\bGPhC\b/, find: "GPhC(?: [Rr]egist(?:ration|ered))?|[Rr]egistered [Pp]harmacists?" },
  { name: "social worker registration", family: "care", proof: /Social Work England/i, find: "(?:[Qq]ualified|[Rr]egistered) [Ss]ocial [Ww]orkers?|[Ss]ocial [Ww]ork England" },
  { name: "Chartered Engineer (CEng)", family: "engineer", find: "C[Ee]ng|[Cc]hartered (?:(?:[Cc]ivil|[Ss]tructural|[Mm]echanical|[Ee]lectrical) )?[Ee]ngineers?" },
  { name: "Incorporated Engineer (IEng)", family: "engineer", find: "IEng|[Ii]ncorporated [Ee]ngineers?", metBy: ["Chartered Engineer (CEng)"] },
  { name: "RICS", family: "property", find: "[MF]?RICS|[Cc]hartered (?:(?:[Qq]uantity|[Bb]uilding) )?[Ss]urveyors?" },
  { name: "ARB registration", family: "property", proof: /\bARB\b/, find: "ARB|RIBA [Pp]art (?:3|III)|(?:[Rr]egistered|[Qq]ualified|[Cc]hartered) [Aa]rchitects?" },
  { name: "Qualified Teacher Status (QTS)", family: "teach", proof: /\bQTS\b|teacher status/i, find: "QTS|[Qq]ualified [Tt]eacher(?: [Ss]tatus)?" },
  { name: "PGCE", family: "teach", find: "PGCE" },
  { name: "chartered status", family: "chartered", find: "[Cc]hartered (?:[Ss]tatus|[Pp]sychologists?|[Pp]hysiotherapists?|[Tt]own [Pp]lanners?|[Ff]inancial [Pp]lanners?|[Bb]uilders?)" },
  { name: "HGV licence", family: "drive", proof: /licen[cs]e|entitlement/i, find: "(?:HGV|LGV|[Cc]lass [12])(?:[ /()+-]{1,3}(?:HGV|LGV|[Cc]lass|[Cc]at(?:egory)?|[12]|CE|C|E)(?![a-z])){0,8}\\)? (?:[Dd]riving )?(?:[Ll]icen[cs]es?|[Dd]rivers?|DRIVER|[Ee]ntitlement)" },
  { name: "an electrician qualification", family: "badge", find: "[Qq]ualified [Ee]lectricians?" },
  { name: "a forklift licence", family: "drive", find: "(?:[Ff]orklift|FLT)(?: [Tt]ruck)? (?:[Dd]river'?s? )?[Ll]icen[cs]e" },
  { name: "an SIA licence", family: "badge", find: "SIA (?:[Dd]oor [Ss]upervisor |[Ff]rontline )?(?:[Ll]icen[cs]e[ds]?|[Bb]adge)" },
  { name: "Gas Safe registration", family: "badge", find: "[Gg]as [Ss]afe(?: (?:[Rr]egist(?:ration|ered)|[Cc]ertifi(?:cation|cate|ed)))?" },
];
const BY_NAME = new Map(KINDS.map((k) => [k.name, k]));
// The look ahead at the first letters is only for speed: most words of an advert stop there.
const ANY = new RegExp(`(?<![\\w&-])(?=[A-Z]|qual|char|cert|acc|fell|pat|adm|sol|bar|law|att|leg|reg|soc|inc|class|fork|gas)(?:${KINDS.map((k) => `(${k.find})`).join("|")})(?![\\w&])`, "g");
const PQE_RE = /\b\d{1,2}\+? ?(?:years?|yrs?)?'?s? ?(?:of )?(?:\w+ )?(?:PQE|post[- ]qualif(?:ication|ied)(?: experience)?)\b/i;

type Mention = { kind: Kind; at: number; end: number; text: string; level: number };
export type QualificationUnit = {
  text: string;
  /** Under a "nice to have" heading and the line does not say "must". */
  preferred?: boolean;
  /** Under "Benefits" or "What we offer". */
  offer?: boolean;
};

const tidy = (text: string) => text.replace(/\*\*/g, "").replace(/\be\.g\.?/gi, "eg").replace(/\bi\.e\.?/gi, "ie").replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

// "CIPD (minimum Level 5)", "Level 5 CIPD", "HGV Class 1", "CFA Level II". 0 when none is given.
const LEVEL_AFTER = /^[ ,(-]{0,3}(?:qualified |qualification |diploma |certificate )?(?:(?:at|to|min|minimum|a|an|in|of) ){0,3}\(?(?:level|l) ?(\d|i{1,3})\b\)?/i;
const LEVEL_BEFORE = /\b(?:level|l) ?(\d)\)? (?:or above |or higher |in )?$/i;
const digit = (s: string) => (/^i+$/i.test(s) ? s.length : Number(s));

function mentions(text: string): Mention[] {
  const out: Mention[] = [];
  ANY.lastIndex = 0; // matchAll would copy this long pattern for every line of every advert.
  for (let m = ANY.exec(text); m; m = ANY.exec(text)) {
    const at = m.index ?? 0;
    const kind = KINDS[m.slice(1).findIndex((x) => x !== undefined)];
    let end = at + m[0].length;
    let level = 0;
    if (kind.name === "HGV licence") level = /2/.test(m[0]) || /\bC\b(?! ?\+)/.test(m[0]) ? 1 : /1|\+ ?E|CE/.test(m[0]) ? 2 : 0;
    else if (/^(?:CIPD|AAT|CFA)$/.test(kind.name)) {
      const after = LEVEL_AFTER.exec(text.slice(end, end + 60));
      const before = LEVEL_BEFORE.exec(text.slice(Math.max(0, at - 30), at));
      if (after) { level = digit(after[1]); end += after[0].length; }
      else if (before) level = digit(before[1]);
    }
    out.push({ kind, at, end, text: m[0], level });
  }
  return out;
}

// ── The advert ───────────────────────────────────────────────────────────────

const GAP_WORDS = new Set("and or eg ie an a the as in of to equivalent similar another other either fully newly recently qualified qualification qualifications accountant accountancy status membership member charter charterholder licence license certified certification registered registration legally trained uk level diploma chartered current valid full".split(" "));
// What may stand between two names of one list. A capitalised short form we do not know is part of it.
const joins = (gap: string) => gap.length <= 60 && !/[.!?]/.test(gap) && gap.split(/[^A-Za-z0-9]+/).every((w) => !w || GAP_WORDS.has(w.toLowerCase()) || /^[A-Z]{2,}\w*$/.test(w) || /^\d$/.test(w));

const JOB_CUE = /\b(?:qualif(?:ied|ication)|admitted|admission|practi[sc]ing certificate|PQE|post[- ]qualif\w+)\b/i;
const SURE_BEFORE = /\b(?:qualified|certified|qualifications?|certifications?|exams?)[ :(,-]{1,3}$/i;
const SURE_AFTER = /^[ )-]{0,2}(?:qualified|qualification|certified|certification|or (?:an? )?equivalent|registered|charter)/i;

const SOFT = "(?:(?:an? )?(?:strong |big |huge |real |distinct |added )?(?:plus\\b|bonus|advantage|asset|benefit\\b|nice[- ]to[- ]have)|(?:highly |strongly )?valued|preferred|preferable|preferably|desirable|desired|beneficial|advantageous|helpful|useful|welcome|optional|ideal\\b|ideally[.;)]?$|good to have|great to have|not (?:required|essential|necessary|needed|mandatory|a requirement)|(?:isn't|aren't) (?:required|essential|necessary|needed))";
const SOFT_AFTER = new RegExp(`^[^.;,:]{0,70}?\\b${SOFT}|^ ?[)]? ?[,(-]{1,2} ?(?:(?:but|while|although|though|this is|it is|is|are|also|highly|very|would be) ){0,3}${SOFT}`, "i");
const SOFT_BEFORE = /\b(?:ideally|preferabl[ey]|preferred|desirable|desired|nice[- ]to[- ]haves?|bonus(?: points)?|optional(?:ly)?|advantageous|a plus|not (?:essential|required)|great if|good if|helpful if|love it if|useful|helpful)\b[^.;]{0,90}$/i;
const NOT_BEFORE = /\b(?:no|not|don't|doesn't|needn't|isn't|never|without)\b(?! only\b)[^,;.]{0,40}$/i;
const REJECTS = /\b(?:considered|consider|proceed|progress|rejected|reject|accept|shortlist|apply)\b/i;

// Someone still on the way there can apply.
const ON_THE_WAY = /\b(?:part|partly|nearly|almost)[- ]?qualif|\bpart[- ](?:ACA|ACCA|CIMA)|\bfinalists?\b|\bfinals standard\b|\bfinal stages?\b|\bstud(?:y|ies|ying)\b|\btrain(?:ing)? (?:as|for|to)\b|\b(?:willing(?:ness)?|commit(?:ted|ment)?|able|ability|keen|plan(?:s|ning)?|desire|aspir\w+|want(?:ing)?|happy|looking|opportunity|chance|ready|you(?:'ll| will)|help you)\b(?: [a-z]+){0,4} (?:gain|obtain|achieve|complete|pursue|become|qualify|get|work towards?)\b|\bclose to\b|\bin progress\b|\btrainees?\b|\bapprentic\w+|\b(?:pursuing|completing)\b|\btowards?\b/i;
const THEIR_LEVEL = /\b(?:manag\w+|mentor\w*|support\w*|lead\w*|supervis\w+|coach\w*|train(?:ing)?|develop\w*)\b[^.;]{0,30}\b(?:part[- ]?qualif|trainee|apprentic|finalist)/i;
const INSTEAD = /\bor\b(?: \(?(?:have |has |with )?(?:an? |the )?(?:equivalent|relevant|similar|comparable|significant|extensive|demonstrable|demonstrated|proven|hands-on|practical|work|working|professional|industry|other|strong|solid|direct|considerable|substantial|commercial|qualified by|by|\d+\+?|years'?|of)){0,6}(?: ?\/ ?\w+)? experience\b|\bor (?:an? )?experienced\b|\bor\b[^.;]{0,40}\b(?:degree|QBE|time spent|willing|training|background|proven track record)\b/i;
const INSTEAD_BEFORE = /\b(?:degree|experience|bachelor'?s?|master'?s?|MBA)\b[^.;]{0,45}\b(?:or|and\/or)\b[^.;]{0,45}$/i;

// "We need", "you are", "must hold": what follows is asked of the applicant.
const SEEK = /\b(?:looking for|search(?:ing)? for|seek(?:s|ing)?|need(?:s|ed)?|requires?|required|essential|recruiting(?: for)?(?= an?\b)|hiring(?= an?\b)|must (?:already )?(?:be|have|hold|possess)|(?:you|candidates?|applicants?|post ?holder|they)(?:'re| are|'ll be| will be| will have| will hold| have| hold| should be| should have| should hold)|as an?(?= )|minimum)\b/gi;
const OTHERS = /\b(?:manag(?:e|es|ing)|development|lead(?:s|ing)?|mentor\w*|supervis\w+|train(?:s|ing)?|coach\w*|recruit\w*|work(?:s|ing)?|alongside|report(?:s|ing)?|liais\w+|support\w*|help\w*|teams?|our|we|us|we're|their|clients?|customers?|for|from|by|knowledge|understanding|familiar\w*|experience|exposure|advis(?:e|es|ing)|instruct\w*|comply|compliance|complian\w+|regulat\w+|standards?|guidance|prepar\w+|sell\w*|promot\w+|fund(?:s|ed|ing)?|pay(?:s|ing)?|paid|sponsor\w*|offer\w*|provid\w+|opportunit\w+|towards?|partner\w*|external|review\w*|collaborat\w+|maintain\w*|monitor\w*|track\w*|issu\w+|jargon|speak|between|like|other)\b/i;
const CREDENTIAL = /\b(?:qualif\w+|membership|registration|registered|accredit\w+|credentials?|hold(?:s|ing)?)\b/i;
const ABOUT_AFTER = /^(?:'s?\b)?[ -]?(?:level \d )?(?:qualified |qualification |approved |licensed |registered )?\(?(?:standards?|guidelines?|guidance|code|rules?|regulations?|regulated|requirements?|exams?|papers?|stud(?:y|ies|ents?|ying)|trainees?|apprentic\w+|courses?|training|support\b|funding|funded|paid\b|fees|sponsor\w*|syllabus|returns?|frameworks?|valuations?|accredited|employers?|firms?|compan(?:y|ies)|business(?:es)?|brokers?|lenders?|banks?|entit(?:y|ies)|institutions?|practices?|members\b|clients?|handbook|compliance|polic(?:y|ies)|events?|teams?|colleagues?|secretar\w+|technicians?|mechanics?|network|led\b|products?|payments?|status is not)\b/i;

/**
 * The qualifications this line needs. Each group is one need, met by any name in it: "ACA, ACCA or
 * CIMA" is [["ACA","ACCA","CIMA"]]. Empty when the line needs none.
 */
export function requiredQualifications(unit: QualificationUnit): string[][] {
  if (unit.preferred || unit.offer) return [];
  const text = tidy(unit.text);
  const found = mentions(text).filter(({ kind, at, end, text: own }) =>
    !kind.job || JOB_CUE.test(text.slice(Math.max(0, at - 60), end + 70)) || /^admitted/i.test(own));
  const runs: Mention[][] = [];
  for (const m of found) {
    const run = runs.at(-1);
    if (run && joins(text.slice(run.at(-1)!.end, m.at))) run.push(m);
    else runs.push([m]);
  }
  const needs: string[][] = [];
  for (const run of runs) {
    const { at } = run[0];
    const { end } = run.at(-1)!;
    const before = text.slice(Math.max(0, at - 150), at);
    const after = text.slice(end, end + 150);
    if (run.every((m) => m.kind.unsure) && !SURE_BEFORE.test(before) && !SURE_AFTER.test(after) && run.length < 2) continue;
    if (!asked(before, after, run)) continue;
    needs.push(...groups(text, run));
  }
  // "At least 3 years' PQE" with no name: only people who have qualified can count those years.
  const pqe = found.length ? null : PQE_RE.exec(text);
  if (pqe) {
    const before = text.slice(Math.max(0, pqe.index - 90), pqe.index);
    if (!SOFT_BEFORE.test(before) && !NOT_BEFORE.test(before) && !SOFT_AFTER.test(text.slice(pqe.index + pqe[0].length).slice(0, 100))) needs.push([PQE]);
  }
  // "Qualified solicitor … 4 years as an employment lawyer" is one need, said twice.
  const general = (need: string[], i: number) => need.length === 1 && needs.some((x, j) => j !== i && x.some((n) => BY_NAME.get(need[0])?.metBy?.includes(n)));
  return needs.filter((need, i) => !general(need, i) && needs.findIndex((x) => x.join() === need.join()) === i).slice(0, 4);
}

const PLURAL = /[a-z](?<!tatu)s$/;

function asked(before: string, after: string, run: Mention[]): boolean {
  if (ABOUT_AFTER.test(after)) return false;
  if (SOFT_BEFORE.test(before) || SOFT_AFTER.test(after)) return false;
  if (NOT_BEFORE.test(before) && !REJECTS.test(after)) return false;
  const near = before.slice(-70) + run[0].text + after.slice(0, 80);
  if (ON_THE_WAY.test(near) && !THEIR_LEVEL.test(near)) return false;
  // "Internal audit or accountancy qualification": the other kind would do.
  if (run.length === 1 && run[0].kind.name === ACCOUNTANT && / or $/i.test(before)) return false;
  if (INSTEAD.test(after.slice(0, 110)) || INSTEAD_BEFORE.test(before)) return false;
  // The words of this clause, from the last "you are", "must hold" or "looking for" on.
  const clause = before.slice(Math.max(...[".", ";", ":", "!", "?", " - "].map((c) => before.lastIndexOf(c))) + 1);
  const seek = [...clause.matchAll(SEEK)].at(-1);
  const lead = seek ? clause.slice(seek.index! + seek[0].length) : clause;
  if (OTHERS.test(lead)) return false;
  // "Reviewed by chartered accountants": more than one of them is not the applicant.
  if (!seek && PLURAL.test(run[0].text) && !/^ (?:only|required|needed|wanted)\b/i.test(after)) return false;
  // "We are FCA approved" has no "you" in it, and a bare "FCA approved" may be about the employer.
  if (run[0].kind.family === "fca" && !seek && !/person|individual|advis|status|SMF/i.test(run[0].text)) return false;
  return !!seek || lead.length <= 60 || CREDENTIAL.test(lead);
}

function groups(text: string, run: Mention[]): string[][] {
  const out: Mention[][] = [];
  run.forEach((m, i) => {
    const gap = i ? text.slice(run[i - 1].end, m.at) : "";
    const both = /\band\b(?! ?\/ ?or)|&/i.test(gap) && !/\bor\b/i.test(gap) && m.kind.family !== run[i - 1].kind.family;
    if (!i || both) out.push([m]);
    else out.at(-1)!.push(m);
  });
  return out.map((group) => {
    const names = [...new Set(group.map(label))];
    // "Qualified accountant (ACA or ACCA)": the general word adds nothing to the names.
    const kept = names.filter((n) => !BY_NAME.get(n)?.metBy?.some((x) => names.includes(x)));
    const { end } = group.at(-1)!;
    return /^[ )(,/-]{0,4}(?:qualified |qualification |status )?(?:\([^()]{1,24}\) )?[ (,/-]{0,3}or (?:hold )?(?:an? |other )?(?:equivalent|similar|comparable)/i.test(text.slice(end, end + 60)) ? [...kept, OTHER] : kept;
  });
}
const OTHER = "an equivalent";
const label = (m: Mention) => (!m.level ? m.kind.name : m.kind.name === "HGV licence" ? `HGV licence (Class ${m.level === 2 ? 1 : 2})` : `${m.kind.name} Level ${m.level}`);
const unlabel = (name: string): [string, number] => {
  const m = /^(.+?)(?: Level (\d)| \(Class ([12])\))$/.exec(name);
  return m ? [m[1], m[2] ? Number(m[2]) : m[3] === "1" ? 2 : 1] : [name, 0];
};

/** Whether the words name a professional qualification at all, needed or not. */
export const namesAQualification = (text: string) => mentions(tidy(text)).length > 0;

// ── The CV ───────────────────────────────────────────────────────────────────

const CV_ON_THE_WAY = /\b(?:stud(?:y|ying|ies|ents?)|part[- ]?(?:ly )?qualif\w*|part[- ](?:ACA|ACCA|CIMA)|finalists?|finals|trainees?|apprentic\w+|towards?|pursuing|candidates?|progress|ongoing|expected|exams?|papers?|modules?|exempt\w*|accredited|aspir\w+|intend\w*|plan\w*|not|yet|preparing|due|enrolled|registered (?:as an? )?student|in training|stages?|lapsed|expired|pending|started|starting|start|begun|halfway|in view|aim\w*|will|tutor\w*|taught|teach(?:ing)?|lectur\w+|former(?:ly)?|interested|hop\w+|want\w*|goal|working|shadow\w*|refere\w+|currently (?:completing|doing|taking))\b/i;
const CV_STILL = /\b(?:present|current|now) ?\)?$/i;
const NEXT_ON_THE_WAY = /^(?:\(?(?:expected|in progress|ongoing|currently|due|finalist|part|stud(?:y|ying)|\d+ (?:of|\/) ?\d+))\b/i;
const CV_WORDS = new Set("a an i am i'm as of the in at and uk full fully newly recently dual professional professionally qualified qualification qualifications certification certifications certified licence licences license licenses membership memberships member fellow associate holder held charterholder england wales sra door supervisor frontline front line badge entitlement hold holding registered registration chartered chartership status diploma certificate advanced level admitted roll to accountant accountants accountancy association institute personnel development management legal nurse nursing midwifery council engineer engineering clean valid active pin no credentials education awarded achieved obtained gained completed passed".split(" "));
const CV_HAS = /\b(?:with|hold(?:s|ing)?|have|gained|obtained|achieved|completed|awarded|i am an?|i'm an?)(?: (?:an?|my|the|full|clean|valid|current))? $/i;
const CV_OTHERS = /\b(?:work\w*|teams?|clients?|staff|people|manag\w+|recruit\w*|support\w*|liais\w+|partner\w*|collaborat\w+|engag\w+|events?|deal\w*|meet\w*|for|report\w*|assist\w*|advis(?:ed|ing|es?)|help\w*|hir\w+|sourc\w+|plac\w+|compan\w+|firms?|colleagues|alongside|train\w*|mentor\w*)\b/i;
const CV_ELSEWHERE = /\b(?:Scot(?:land|tish)|(?:Northern )?Ireland|Irish|[A-Z][a-z]+(?:nia|dia|ria|lia|sia|gia|bia|stan|desh|land(?<!England))|New York|Hong Kong|Singapore|France|Germany|Spain|Italy|Ghana|Kenya|Canada|Philippines|Sri Lanka|USA?|UAE)\b/;
// "ACCA tutor", "CIMA Certificate in Business Accounting": every word beside the name must belong to it.
// A nurse writes the number on the register: "NMC PIN 21A0000E".
const belongs = (part: string) => part.split(/[^A-Za-z0-9']+/).every((w) => !w || CV_WORDS.has(w.toLowerCase()) || /^(?:\d+|\d{2}[A-Z]\d{4}[A-Z])$/.test(w) || /^[A-Z][A-Za-z]*[A-Z]\w*$/.test(w));

/** What the CV plainly says the person holds, with its level (0 when none is given). */
export function heldQualifications(cvText: unknown, year = new Date().getFullYear()): Map<string, number> {
  const held = new Map<string, number>();
  if (typeof cvText !== "string") return held;
  const lines = cvText.split(/\r?\n/).map((l) => tidy(l.slice(0, 400)).replace(/^[-•*·▪ ]{1,4}/, "")).filter(Boolean);
  let underStudy = 0;
  lines.forEach((line, n) => {
    const found = mentions(line);
    if (!found.length) {
      // "Currently studying" as its own line speaks for the names under it.
      underStudy = line.length <= 60 && CV_ON_THE_WAY.test(line) ? 3 : 0;
      return;
    }
    if (underStudy-- > 0 || CV_ON_THE_WAY.test(line.replace(/\bnot only\b/gi, "")) || NEXT_ON_THE_WAY.test(lines[n + 1] ?? "")) return;
    if (line.match(/\b20\d\d\b/g)?.some((y) => Number(y) > year)) return;
    // "ACCA, 2024 - Present" is still being studied for, unlike a job with that date.
    const still = CV_STILL.test(line) || Number(/\b(?:19|20)\d\d ?(?:-|to) ?(20\d\d)\b/.exec(line)?.[1] ?? 0) >= year;
    for (const m of found) {
      const start = Math.max(...[",", ";", "|", "•", ":", ". "].map((c) => line.lastIndexOf(c, m.at))) + 1;
      const before = line.slice(start, m.at).trimStart();
      const after = line.slice(m.end).split(/[,;|•]| (?:and|with|since|from|at) /)[0];
      const earlier = line.slice(line.lastIndexOf(":", m.at) + 1, start);
      if ((still && !m.kind.job) || ABOUT_AFTER.test(after) || PLURAL.test(m.text) || !belongs(after)) continue;
      if (m.kind.proof && !m.kind.proof.test(line)) continue;
      const says = CV_HAS.test(before) && !CV_OTHERS.test(line.slice(0, m.at));
      // "Jane Doe FCCA" at the top of the page.
      const afterName = n < 3 && /^(?:[A-Z][\w'-]* ){1,4}$/.test(before) && !CV_OTHERS.test(before);
      if (!belongs(before) && !says && !afterName) continue;
      // "Lecturer, ACCA" names an employer. "Finance Analyst, ACCA qualified" does not.
      if (!says && !belongs(earlier) && !(n === 0 && !before && !/\d/.test(line)) && !/\b(?:qualified|chartered|member|fellow|registered|licen[cs]ed?|holder|admitted)\b/i.test(before + m.text + after)) continue;
      // "Solicitor" alone may be a job in another country, and the advert asks for the right to practise.
      if (m.kind.job && !/\b(?:qualified|admitted|England|Wales|SRA)\b/i.test(line)) continue;
      if (m.kind.family === "law" && CV_ELSEWHERE.test(line)) continue;
      const level = m.level || (/^[MF]CIPD/.test(m.text) ? 7 : 0);
      // A CFA level is an exam on the way to the charter, and so is not the charter.
      if (m.kind.name === "CFA" && m.level) continue;
      held.set(m.kind.name, Math.max(held.get(m.kind.name) ?? 0, m.kind.name === "CFA" ? 4 : level));
    }
  });
  return held;
}

const has = (held: Map<string, number>, wanted: string): boolean => {
  const [name, level] = unlabel(wanted);
  const have = held.get(name);
  // "AAT qualified" means Level 4.
  if (have !== undefined && have >= level && !(name === "AAT" && !level && have > 0 && have < 4)) return true;
  if (name === PQE) return [...held.keys()].some((k) => ["law", "money"].includes(BY_NAME.get(k)?.family ?? ""));
  return !!BY_NAME.get(name)?.metBy?.some((x) => held.has(x));
};

const words = (names: string[], join: "or" | "and") =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${join} ${names[names.length - 1]}`;

/** What to ask about the needs the CV does not show, or null when it shows them all. */
export function qualificationQuestion(needs: string[][], held: Map<string, number>): string | null {
  const open = needs.filter((need) => !need.some((n) => has(held, n)));
  if (!open.length) return null;
  const ask = open.length > 1 ? "Do you have them?" : open[0].length > 1 ? "Do you have one of them?" : "Do you have it?";
  return `The advert asks for ${words(open.map((need) => words(need, "or")), "and")}. ${ask}`;
}
