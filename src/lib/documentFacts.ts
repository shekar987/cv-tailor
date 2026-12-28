import { canonicalHeader, headerSpan, parseMasterExperience } from "./bulletIds.ts";
import { JOB_TITLE, roleNames } from "./letterFromEvidence.ts";
import { normalizeCompanyName } from "./companyMatch.ts";
import { classificationsInText } from "./knockouts.ts";
import { normalizeCertification, type Profile } from "./profile.ts";
import { misplacedBullets, type Misplaced } from "./placedBullets.ts";
import { splitSentences } from "./speechText.ts";

type Studies = Partial<Pick<Profile, "education" | "certifications">>;
export type FinishedFacts = Studies & {
  experience?: string; summary?: string; coverLetter?: string; skills?: string;
  projects?: Record<string,string[]>; headline?: string;
  /** Each printed project's name and bullets, in print order, and where they were read from.
   *  The user's other projects may follow the printed names, so a line of theirs is known too. */
  printed?: { names: string[]; bullets: Record<string,string[]>; source: string };
};
// manual: the user typed it, so it warns and never holds the download.
// confirm: the user may say "It is correct". A certificate or a degree class that
// is not in the main CV has no such button unless the user typed it.
export type FactIssue = { where: "CV" | "Letter"; line: string; source: string; key: string; manual: boolean; confirm: boolean;
  /** A bullet under the wrong project or job. */
  placed?: Misplaced };
export type FactReport = { issues: FactIssue[]; held: boolean; notice?: string };

export const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/&/g," and ")
  .replace(/[^\p{L}\p{N}+#]+/gu," ").trim();
const includes = (source: string, claim: string) => (" "+fold(source)+" ").includes(" "+fold(claim)+" ");
const current = (s: string) => s.replace(/\b(?:current|now|ongoing|to date)\b/gi,"Present");
const plainHeader = (s: string) => s.replace(/^@@JOB@@(.*?)@@(.*)$/, "$1 | $2").replace(/^\s*[-•*]\s+/, "").trim();
const aliases = (s: string) => s.split(/[()]/).map(v => normalizeCompanyName(
  v.replace(/^\s*(?:formerly|previously|now|renamed(?: to)?|trading as)\s+/i,"")
)).filter(Boolean);
const sameCompany = (master: string, output: string) => {
  const names = aliases(master), stated = aliases(output);
  return stated.length > 0 && stated.every(name => names.includes(name));
};

function job(line: string) {
  const header = canonicalHeader(current(plainHeader(line)));
  const parts = header.split(" | ");
  const role = roleNames(header);
  return { line, title: role.title, employer: role.employer || parts[1] || "",
    span: headerSpan(header, true), dates: parts.at(-1) ?? "" };
}
type Job = ReturnType<typeof job>;
const degree = /(?<!['’])\b(?:b\.?\s?(?:sc|eng|tech)|m\.?\s?(?:sc|eng|tech|res|phil|ba)|[bm]\.?a|ph\.?d|llb|(?:bachelor|master)(?:'s)? of (?:science|arts|engineering|technology))\b/i;
function course(s: string) {
  return fold(s.replace(/\b(b|m)\.\s*/gi,"$1").replace(/\bph\.d/gi,"PhD")
    .replace(/\b(bachelor|master)(?:'s)? of (science|arts|engineering|technology)/gi,
      (_, level:string, field:string) => level[0]+({science:"Sc",arts:"A",engineering:"Eng",technology:"Tech"}[field.toLowerCase()] ?? ""))
    .replace(/\b(?:in|hons|honou?rs|first[- ]class|1st[- ]class|with|distinction|merit)\b/gi," "));
}

function educationBlocks(master: string) {
  const rows: string[] = [];
  const headed = /^\s*(?:education|qualifications|academic background)\s*:?\s*$/im.test(master);
  let active = false, prefix = "";
  for (const raw of master.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(?:education|qualifications|academic background)\s*:?$/i.test(line)) { active = true; continue; }
    if (/^(?:.*experience|skills|certifications?|certificates?|projects?|awards|languages)\s*:?$/i.test(line)) active = false;
    if (!line) continue;
    if (degree.test(line) && (active || (!headed && !/^[-•*]/.test(line)))) {
      rows.push(prefix + line);
      prefix = "";
    } else if (active && !rows.length) prefix += line+"\n";
    else if (active && rows.length) rows[rows.length-1] += "\n"+line;
  }
  return rows;
}

const certName = (s: string) => fold(normalizeCertification(s.replace(/^[•*-]\s*/, "")));
// "Deep Learning (NPTEL)", "Deep Learning – NPTEL" and "NPTEL: Deep Learning": the same
// parts in another order. Every part must be there, so a longer or shorter name never passes.
const certParts = (s: string) => s.split(/[()|:,]|\s[–—-]|[–—-]\s/).map(fold).filter(Boolean).sort().join("|");
function certificates(master: string) {
  let active = false;
  const rows: string[] = [];
  for (const raw of master.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(?:certifications?|certificates?|licences? and certifications?)\s*:?$/i.test(line)) { active = true; continue; }
    if (/^(?:.*experience|education|skills|projects?|awards|languages)\s*:?$/i.test(line)) active = false;
    if (line && (active || /\b(?:certified|certification|certificate|academy)\b/i.test(line))) rows.push(line);
  }
  return rows;
}


// ── Claims in a sentence ─────────────────────────────────────────────────────
// Only what the applicant says about their own past. The advert's employer, a
// wish ("I would like to work as...") and a plain description ("I am a software
// engineer with two years of Python") are not claims about a job on the CV.
const WISH = /\b(?:would|could|will|want|wants|hope|hoping|like|love|keen|looking|aim|aiming|plan|planning|ready|excited|proud|chance|opportunity|applying|application|apply|interested|vacancy|studying|preparing|revising|towards?|next)\b|\bI['’](?:d|ll)\b/i;
const NEXT_WISH = /^[^.;]*?,?\s*I(?:['’](?:d|ll)| (?:would|could|will|can|want|hope|aim|plan|am (?:keen|excited|hoping|ready|looking)))\b/;
const NAMED = "((?:the )?(?:[A-Z]|\\d+[A-Za-z])[^,.;]*)";
const PAST_JOB = new RegExp("(?:^(?:Worked|Employed|Joined|Left)|\\bI (?:\\w+ly |also |then |have |had |have been |am |was )?(?:work(?:ed|ing)?|employed|joined|left)) (?:at |for |by )?" + NAMED);
const MY_TIME = new RegExp("\\b[Mm]y (?:time|role|job|work|years?|placement|internship) (?:at|with) " + NAMED);
const AT_NAME = /^At ((?:the )?(?:[A-Z]|\d+[A-Za-z])[^,.;]*?),? I (?!would|could|will|can|want|hope|aim|plan|am (?:keen|excited|hoping|ready|looking))/;
const TITLE_AT = new RegExp("\\b(?:[Aa]s|was|am|promoted to)\\s+(?:(?:an?|the)\\s+)?([^,.;]{2,60}?)\\s+(at|for) " + NAMED);
const TITLE_FIRST = new RegExp("^([^,.;]{2,60}?)\\s+(at|for) " + NAMED);
const TITLE_AFTER = /\bas (?:an? |the )?(?!part of)([^,.;]+?)(?=\s+(?:from|between|in|since|until|and|where|who)\b|[,.;]|$)/i;
const RANK = /\b(?:senior|principal|staff|chief|head of|director|vp|lead (?=(?:[\w-]+ ){0,2}(?:engineer|developer|architect|designer|analyst|scientist))|(?:tech|technical|team) lead)\b/i;
const NAME_END = /\s+(?:as|from|between|in|during|since|until|where|when|while|involved|included|to|and|but|on|for|I)\s.*$/;
// "UEL" for the University of East London: fine in a sentence, never in a qualification.
const initials = (name: string) => [name.split(/[\s-]+/), name.split(/[\s-]+/).filter(w => !/^(?:of|the|and|for|in)$/i.test(w))]
  .filter(w => w.length > 1).map(w => w.map(x => x[0]).join("").toLowerCase());
const startsWithName = (tail: string, name: string) => !!fold(name) && (fold(tail)+" ").startsWith(fold(name)+" ");

type Point = { year: number; month: number | null } | "present";
const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
function points(text: string): Point[] {
  return [...current(text).matchAll(/\b(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+|(\d{1,2})\/)?((?:19|20)\d{2})\b|\bPresent\b/gi)]
    .map(m => m[3] ? { year:Number(m[3]), month: m[1] ? MONTHS.indexOf(m[1].toLowerCase()) : m[2] ? Number(m[2])-1 : null } : "present" as const);
}
// Every date the document prints must be in the main CV's own words for that degree.
// A month is wrong only when the main CV gives another one for the same year.
function datesIn(source: string, claim: string) {
  const have = points(source), said = points(claim);
  if (!claim.trim() || !said.length) return true;
  const inOrder = said.map(p => have.findIndex(h => p === "present" || h === "present" ? h === p : h.year === p.year && (h.month === p.month || p.month === null)));
  return inOrder.every((at,i) => at >= 0 && (!i || at >= inOrder[i-1]));
}
function datesAgree(text: string, span: [number,number] | null, r: Job) {
  if (!r.span) return true;
  if (/\b(?:currently|since)\b/i.test(text) && r.span[1] !== Infinity && !/\bsince (?:then|leaving)\b/i.test(text)) return false;
  const said = points(text), cv = points(r.line);
  const yearsOnly = [...said,...cv].some(p => p !== "present" && p.month === null);
  const same = (a: number, b: number) => a === b || (yearsOnly && Math.floor(a/12) === Math.floor(b/12));
  if (span && span[0] !== span[1]) return same(span[0],r.span[0]) && same(span[1],r.span[1]);
  const one = /\b(in|since|during|from|until)\s+((?:[a-z]{3,9}\.?\s+|\d{1,2}\/)?(?:19|20)\d{2})\b/i.exec(text);
  const point = one && headerSpan(one[2]+" – Present")?.[0];
  if (!one || point == null) return true;
  if (/\b(?:joined|since|from)\b/i.test(text)) return same(point,r.span[0]);
  if (/\b(?:left|until)\b/i.test(text)) return same(point,r.span[1]);
  return (point >= r.span[0] || same(point,r.span[0])) && (point <= r.span[1] || same(point,r.span[1]));
}

// The profile supplies the fields that the preview prints. It cannot prove a
// qualification that is missing from the original text it was extracted from.
export function compareDocumentFacts(master: string, profile: Studies | null, doc: FinishedFacts,
  manual: readonly string[] = [], confirmed: readonly string[] = []): FactReport {
  const issues: FactIssue[] = [];
  const roles = parseMasterExperience(current(master), true).map(r => job(r.header))
    .filter(r => r.span && r.title && r.employer && r.employer !== r.dates);
  const studies = educationBlocks(master);
  const certs = certificates(master);
  const notice = roles.length ? undefined : "We could not check dates and titles";
  // A line that is word for word in the main CV needs no reading between the lines.
  const masterLines = master.split(/\r?\n/).map(l => fold(current(plainHeader(l)))).filter(Boolean);
  const known = new Set([...masterLines, ...masterLines.map((l,i) => l+" "+(masterLines[i+1] ?? ""))]);
  function flag(where: FactIssue["where"], line: string, evidence: string, confirm = true, placed?: Misplaced) {
    const source = evidence.replace(/\*\*/g,"");
    const key = JSON.stringify([where,line,source]);
    const typed = manual.includes(key);
    if (((typed || confirm) && confirmed.includes(key)) || issues.some(i => i.key === key)) return;
    issues.push({where,line,source,key,manual:typed,confirm:typed || confirm,...(placed ? {placed} : {})});
  }
  // A bullet's place needs no dated job and no degree in the main CV.
  if (doc.printed) for (const stray of misplacedBullets(doc.printed.source, doc.printed.names, doc.printed.bullets, doc.experience))
    flag("CV",`${stray.bullet} (under ${stray.printedUnder})`,`${stray.belongsTo}: ${stray.source}`,true,stray);
  if (!roles.length && !studies.length && !certs.length) return { issues, held:issues.some(i => !i.manual), notice };
  function checkHeader(line: string, title: string, employer: string, dates: (r:Job)=>boolean) {
    if (!roles.length) return;
    const matches = roles.map(r => ({
      r, score: Number(!title || fold(title) === fold(r.title)) +
        2*Number(!employer || sameCompany(r.employer,employer)) + Number(dates(r)),
    })).sort((a,b) => b.score-a.score);
    if (matches[0].score !== 4) flag("CV",line,matches[0].r.line);
  }
  const lines = (doc.experience ?? "").split(/\r?\n/).filter(s => s.trim());
  for (let i=0; i<lines.length; i++) {
    let raw = lines[i];
    const next = lines[i+1];
    if (next && !/^[-•*]/.test(raw) && !headerSpan(current(raw)) && /^\s*(?:[a-z]{3,9}\.?\s+|\d{1,2}\/)?\d{4}/i.test(next) && headerSpan(current(next))) {
      raw += " | "+next;
      i++;
    }
    const line = plainHeader(raw);
    if (!line || known.has(fold(current(line)))) continue;
    if (!raw.startsWith("@@JOB@@") && !headerSpan(current(line)) && !(raw.includes("|") && JOB_TITLE.test(raw)) && !/^[^|]+\|[^|]+\|/.test(raw)) continue;
    const got = job(line);
    if ((!got.employer || got.employer === got.dates) && !raw.includes("|")) continue;
    checkHeader(line,got.title,got.employer,r => !!got.span && r.span?.[0] === got.span[0] && r.span[1] === got.span[1]);
  }
  const degrees = doc.education ?? profile?.education ?? [];
  for (const e of degrees) {
    const line = [e.degree,e.dates,e.institution,e.note].filter(Boolean).join(" | ");
    const classes = classificationsInText(line);
    const relevant = studies.filter(s => includes(course(s), course(e.degree)));
    const evidence = relevant.length ? relevant : studies;
    const text = evidence.length ? evidence : [master];
    const classed = (s: string) => classes.every(c => classificationsInText(s).includes(c));
    if (!text.some(classed)) flag("CV",line,evidence.join("\n"),false);
    else if (!(relevant.length ? relevant : text).some(s => classed(s) && includes(course(s),course(e.degree)) &&
        (!e.institution || includes(s,e.institution)) && datesIn(s,e.dates))) flag("CV",line,evidence.join("\n"));
  }
  const certForms = new Set(certs.flatMap(c => [c, ...c.split("|")]).map(c => certParts(normalizeCertification(c.replace(/^[•*-]\s*/, "").trim()))));
  function certificate(where: FactIssue["where"], line: string, name: string) {
    if (certForms.has(certParts(normalizeCertification(name)))) return;
    if (!includes(master,name) && !certs.some(c => includes(certName(c),certName(name)))) flag(where,line,certs.join("\n"),false);
  }
  for (const name of doc.certifications ?? profile?.certifications ?? []) certificate("CV",name,name);

  const names = roles.map(r => ({ r, names: [...r.employer.split(/[()]/), r.employer].map(n => n.trim()).filter(Boolean) }));
  const employerOf = (tail: string) => {
    const plain = tail.replace(/^the /i,"");
    return names.filter(n => n.names.some(name => startsWithName(plain,name.replace(/^the /i,"")) ||
      initials(name).some(short => startsWithName(plain,short)))).map(n => n.r);
  };
  const inTitle = (title: string, r: Job) => fold(title).split(" ").every(w => (" "+fold(r.title)+" ").includes(" "+w+" "));

  function work(where: FactIssue["where"], line: string, sentence: string) {
    if (!roles.length) return;
    const text = sentence.replace(/[.!?]$/,"");
    const wished = (m: RegExpExecArray) => WISH.test(text.slice(0,m.index+m[0].length-(m.at(-1)?.length ?? 0)));
    const opening = AT_NAME.exec(text);
    const past = [PAST_JOB,MY_TIME].map(re => re.exec(text)).find(m => m && !wished(m)) ?? null;
    let pair = TITLE_AT.exec(text) ?? (where === "CV" ? TITLE_FIRST.exec(text) : null);
    if (pair && (!JOB_TITLE.test(pair[1]) || wished(pair) || NEXT_WISH.test(text.slice(pair.index+pair[0].length-pair[3].length)) ||
      (pair[2] === "for" && !employerOf(pair[3]).length))) pair = null;
    const tail = pair?.[3] ?? past?.[1] ?? opening?.[1];
    const matched = tail ? employerOf(tail) : [];
    if (tail && !matched.length) {
      const name = tail.replace(NAME_END,"").trim();
      const elsewhere = !!opening && includes(master,name);
      // "I left India", "I joined Toastmasters": not an employer unless a job or a date follows.
      const loose = !!past && !pair && /\b(?:joined|left) /i.test(past[0].slice(0,past[0].length-past[1].length)) &&
        !(TITLE_AFTER.test(tail) && JOB_TITLE.test(tail));
      if (!elsewhere && !loose && !studies.some(s => includes(s,name))) flag(where,line,"");
      return;
    }
    const after = !pair && matched.length ? TITLE_AFTER.exec(text.slice(text.indexOf(tail!)))?.[1] : undefined;
    const title = pair?.[1].replace(/\s+(?:with|who|having|for|on|in)\s.*$/i,"") ?? (after && JOB_TITLE.test(after) ? after : undefined);
    const promoted = /\bpromoted to (?:an? |the )?([^,.;]+?)(?=\s+(?:at|from|in|since)\b|[,.;]|$)/i.exec(text)?.[1];
    const claimed = promoted ?? title;
    const span = headerSpan(current(text).replace(/\bbetween (.*?) and /i,"$1 to "),true);
    if (matched.length) {
      const right = matched.filter(r => (!claimed || inTitle(claimed,r)) && datesAgree(text,span,r));
      if (!right.length) flag(where,line,matched[0].line);
      return;
    }
    // No employer named: only a rank the main CV never gives, or dated work outside every job.
    const self = promoted ?? /(?:\bI (?:was|am|have been|became)|^As|\b(?:worked|served|hired) as) (?:an? |the )?([^,.;]+?)(?=\s+(?:with|who|from|in|since|between|on|for)\b|[,.;]|$)/.exec(text)?.[1];
    const rank = self && !WISH.test(text.slice(0,text.indexOf(self))) && JOB_TITLE.test(self) ? RANK.exec(self)?.[0] : undefined;
    if (rank && !NEXT_WISH.test(text.slice(text.indexOf(self!)+self!.length)) && !roles.some(r => includes(r.title,rank.trim()))) flag(where,line,"");
    else if (span && span[0] !== span[1] && /\bI (?:worked|was employed|was working|held)\b/i.test(text) &&
      !roles.some(r => r.span && span[0] >= Math.floor(r.span[0]/12)*12 && span[1] <= (Number.isFinite(r.span[1]) ? Math.floor(r.span[1]/12)*12+11 : Infinity)))
      flag(where,line,"");
  }

  function prose(where: FactIssue["where"], text: string) {
    for (const line of text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      if (known.has(fold(plainHeader(line)))) continue;
      for (const sentence of splitSentences(line.replace(/^[-•*]\s+/,""))) {
        const own = where === "CV" || /\b(?:I|my)\b/i.test(sentence);
        const qualification = own ? degree.exec(sentence) : null;
        const classes = own ? classificationsInText(sentence) : [];
        const graduate = /\b(?:graduated|degree|honou?rs|2:1|2:2|upper second|lower second|first[- ]class)\b/i.test(sentence);
        if ((qualification && !WISH.test(sentence.slice(0,qualification.index))) || (classes.length && graduate)) {
          const subject = qualification && /^\s+in\s+(.+?)(?=\s+(?:with|at|from|and|in)\b|[,.;]|$)/i.exec(sentence.slice(qualification.index+qualification[0].length));
          const matching = studies.filter(s => !qualification || (includes(course(s),course(qualification[0])) &&
            (!subject || includes(course(s),course(subject[1])))));
          const source = (matching.length ? matching : studies).join("\n");
          if (!studies.some(s => classes.every(c => classificationsInText(s).includes(c)))) flag(where,line,source,false);
          else if (!matching.some(s => classes.every(c => classificationsInText(s).includes(c)))) flag(where,line,source);
        }
        const held = /\b(?:earned|hold|gained|obtained|completed|received|have|my)\s+(?:(?:the|a|an)\s+)?([^,.]{2,85}?)\s+(?:certificate|certification)\b/i.exec(sentence);
        const claims = [...sentence.matchAll(/\b(?:[A-Z][\w+-]+ )+Certified(?: [A-Z][\w+-]*)+/g)];
        const credential = claims.length ? null : /\bCertified(?: [A-Z][\w+-]*){2,}/.exec(sentence);
        for (const [m, name] of [[held,held?.[1]],[credential,credential?.[0]],...claims.map(m => [m,m[0]])] as [RegExpExecArray|null,string|undefined][])
          if (own && m && name && /[A-Z]/.test(name) && !WISH.test(sentence.slice(0,m.index))) certificate(where,line,name);
        work(where,line,sentence);
      }
    }
  }
  prose("CV",[doc.headline,doc.summary,doc.skills,...Object.values(doc.projects ?? {}).flat(),
    ...(doc.experience ?? "").split("\n").filter(line => /^[-•*]\s+/.test(line))].filter(Boolean).join("\n"));
  prose("Letter",doc.coverLetter ?? "");
  return { issues, held:issues.some(i => !i.manual), notice };
}
