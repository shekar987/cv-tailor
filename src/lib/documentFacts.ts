import { canonicalHeader, headerSpan, parseMasterExperience } from "./bulletIds.ts";
import { JOB_TITLE, roleNames } from "./letterFromEvidence.ts";
import { normalizeCompanyName } from "./companyMatch.ts";
import { classificationsInText } from "./knockouts.ts";
import { normalizeCertification, type Profile } from "./profile.ts";
import { splitSentences } from "./speechText.ts";

type Studies = Partial<Pick<Profile, "education" | "certifications">>;
export type FinishedFacts = Studies & {
  experience?: string; summary?: string; coverLetter?: string; skills?: string;
  projects?: Record<string,string[]>; headline?: string;
};
export type FactIssue = { where: "CV" | "Letter"; line: string; source: string; key: string; manual: boolean };
export type FactReport = { issues: FactIssue[]; held: boolean; notice?: string };

const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/&/g," and ")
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
const degree = /\b(?:b\.?\s?(?:sc|eng|tech|a)|m\.?\s?(?:sc|eng|ba|a)|ph\.?d|llb|(?:bachelor|master)(?:'s)? of (?:science|arts|engineering|technology))\b/i;
function course(s: string) {
  return fold(s.replace(/\b(b|m)\.\s*/gi,"$1").replace(/\bph\.d/gi,"PhD")
    .replace(/\b(bachelor|master)(?:'s)? of (science|arts|engineering|technology)/gi,
      (_, level:string, field:string) => level[0]+({science:"Sc",arts:"A",engineering:"Eng",technology:"Tech"}[field.toLowerCase()] ?? ""))
    .replace(/\b(?:in|hons|honou?rs|first[- ]class|1st[- ]class|with|distinction|merit)\b/gi," "));
}

function educationBlocks(master: string) {
  const rows: string[] = [];
  let active = false, prefix = "";
  for (const raw of master.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(?:education|qualifications|academic background)\s*:?$/i.test(line)) { active = true; continue; }
    if (/^(?:.*experience|skills|certifications?|certificates?|projects?|awards|languages)\s*:?$/i.test(line)) active = false;
    if (!line) continue;
    if (degree.test(line) && (active || !/^[-•*]/.test(line))) {
      rows.push(prefix + line);
      prefix = "";
    } else if (active && !rows.length) prefix += line+"\n";
    else if (active && rows.length) rows[rows.length-1] += "\n"+line;
  }
  return rows;
}

const certName = (s: string) => fold(normalizeCertification(s.replace(/^[•*-]\s*/, "")));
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
  if (!roles.length && !studies.length && !certs.length) return { issues, held:false, notice };
  function flag(where: FactIssue["where"], line: string, source: string) {
    const key = JSON.stringify([where,line,source]);
    const typed = manual.includes(key);
    if ((typed && confirmed.includes(key)) || issues.some(i => i.key === key)) return;
    issues.push({where,line,source,key,manual:typed});
  }
  function checkRole(where: FactIssue["where"], line: string, title: string, employer: string,
                     dates: (r:Job)=>boolean = () => true) {
    if (!roles.length) return;
    const matches = roles.map(r => ({
      r, score: Number(!title || fold(title) === fold(r.title)) +
        2*Number(!employer || sameCompany(r.employer,employer)) + Number(dates(r)),
    })).sort((a,b) => b.score-a.score);
    if (matches[0].score !== 4) flag(where,line,matches[0].r.line);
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
    if (!line || (!raw.startsWith("@@JOB@@") && !headerSpan(current(line)) && !(raw.includes("|") && JOB_TITLE.test(raw)) && !/^[^|]+\|[^|]+\|/.test(raw))) continue;
    const got = job(line);
    if ((!got.employer || got.employer === got.dates) && !raw.includes("|")) continue;
    checkRole("CV",line,got.title,got.employer,r => !!got.span && r.span?.[0] === got.span[0] && r.span[1] === got.span[1]);
  }
  const degrees = doc.education ?? profile?.education ?? [];
  for (const e of degrees) {
    const line = [e.degree,e.dates,e.institution,e.note].filter(Boolean).join(" | ");
    const classes = classificationsInText(line);
    const relevant = studies.filter(s => includes(course(s), course(e.degree)));
    const evidence = relevant.length ? relevant : studies;
    const dates = headerSpan(current(e.dates), true);
    if (!relevant.some(s => (!e.institution || includes(s,e.institution)) &&
        classes.every(c => classificationsInText(s).includes(c)) && (!e.dates || includes(s,e.dates) || (dates && dates.every((month,i) => headerSpan(current(s),true)?.[i] === month)))) &&
        !(studies.length === 0 && includes(master,e.degree) && (!e.institution || includes(master,e.institution)) &&
          classes.every(c => classificationsInText(master).includes(c)))) {
      flag("CV",line,evidence.join("\n"));
    }
  }
  function certificate(where: FactIssue["where"], line: string, name: string) {
    if (!includes(master,name) && !certs.some(c => includes(certName(c),certName(name)))) flag(where,line,certs.join("\n"));
  }
  for (const name of doc.certifications ?? profile?.certifications ?? []) certificate("CV",name,name);
  function prose(where: FactIssue["where"], text: string) {
    for (const line of text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      for (const sentence of splitSentences(line)) {
        const qualification = degree.exec(sentence);
        const classes = classificationsInText(sentence);
        if (qualification || classes.length) {
          const subject = qualification && /^\s+in\s+(.+?)(?=\s+(?:with|at|from|and|in)\b|[,.;]|$)/i.exec(sentence.slice(qualification.index+qualification[0].length));
          const matching = studies.filter(s => !qualification || (includes(course(s),course(qualification[0])) &&
            (!subject || includes(course(s),course(subject[1])))));
          if (!matching.some(s => classes.every(c => classificationsInText(s).includes(c))) &&
              (qualification || /\b(?:graduated|degree|honours|awarded|distinction|merit|2:1|2:2)\b/i.test(sentence)))
            flag(where,line,(matching.length ? matching : studies).join("\n"));
        }
        const cert = /\b(?:earned|hold|gained|obtained|completed|received|have|my)\s+(?:(?:the|a|an)\s+)?([^,.]{2,85}?)\s+(?:certificate|certification)\b/i.exec(sentence);
        const vendor = /\b(?:[A-Z][\w+-]+ )+Certified(?: [A-Z][\w+-]*)+/g;
        const credential = /\bCertified(?: [A-Z][\w+-]*){2,}/.exec(sentence);
        const named = [...sentence.matchAll(vendor)];
        if (credential && !named.length) certificate(where,line,credential[0]);
        if (cert) certificate(where,line,cert[1]);
        for (const m of named) certificate(where,line,m[0]);

        // Only an account of the applicant's work, never the vacancy, greeting
        // or the date on the letter. Keep all facts tied to a single role.
        const work = sentence.replace(/[.!?]$/,"")
          .replace(/\s+(?:and|but) (?:I )?(?:am )?(?:applying|apply for|interested in|excited about)\b.*$/i,"")
          .replace(/\b(?:I was |I am )?promoted to /i, "worked as ")
          .replace(/\bI (?:currently |have been |am )?work(?:ing)? (at|for) /i,"I worked $1 ");
        if (/\b(?:applying|application for|apply for|interested in|excited about|your vacancy)\b/i.test(work)) continue;
        if (/^I (?:am|was) (?:available|eligible|authorised|looking|ready|keen|excited|open|interested)\b/i.test(work)) continue;
        const pair = /\b(?:as|was|am|my role as|worked as|served as)\s+(?:(?:an?|the)\s+)?([^,.;]{2,60}?)\s+(?:at|for|with)\s+([^,.;]+?)(?=\s+(?:from|between|in|during|since|where|I)\b|[,.;]|$)/i.exec(work);
        const at = /(?:^At (?!present\b|first\b|university\b|the time\b|this point\b)|(?:\bI (?:worked (?:at|for)|joined|left)|\bmy (?:time|role) at) )([^,.;]+?)(?=\s+(?:as|from|between|in|during|since|where|involved|included|I)\b|[,.;]|$)/i.exec(work);
        const after = at && /\bas (?:an? )?([^,.;]+?)(?=\s+(?:from|in|since|between)\b|[,.;]|$)/i.exec(work);
        const personal = /\bI (?:was|am) (?:an?|the) ([^,.;]+?)(?=\s+(?:from|in|since|between|at|for|with)\b|[,.;]|$)/i.exec(work);
        const paired = pair && JOB_TITLE.test(pair[1]) ? pair : null;
        const title = paired?.[1] ?? after?.[1] ?? (personal && JOB_TITLE.test(personal[1]) ? personal[1] : undefined) ?? /\b(?:worked as|served as|promoted to|hired as) (?:an? )?([^,.;]+?)(?=\s+(?:from|between|in|since)\b|[,.;]|$)/i.exec(work)?.[1];
        const employer = paired?.[2] ?? at?.[1];
        const range = current(work).replace(/\bbetween (.*?) and /i,"$1 to ");
        const span = headerSpan(range,true);
        if (!employer && !title && !(span && /\b(?:worked|employed|served|held|job|role|career|employment)\b/i.test(work))) continue;
        const single = /\b(?:in|since|during|from|until)\s+((?:[a-z]{3,9}\.?\s+|\d{1,2}\/)?(?:19|20)\d{2})\b/i.exec(work)?.[1];
        checkRole(where,line,title ?? "",employer ?? "",r => {
          if (!r.span) return false;
          if (/\b(?:currently|since)\b/i.test(sentence) && r.span[1] !== Infinity) return false;
          if (span) return span[0] === r.span[0] && span[1] === r.span[1];
          if (!single) return true;
          const point = headerSpan(single+" – Present")?.[0];
          if (point === undefined) return true;
          const years = /^\d{4}$/.test(single);
          const month = (n:number) => years ? Math.floor(n/12) : n;
          if (/\b(?:joined|since|from)\b/i.test(work)) return month(point) === month(r.span[0]);
          if (/\b(?:left|until)\b/i.test(work)) return month(point) === month(r.span[1]);
          return month(point) >= month(r.span[0]) && month(point) <= month(r.span[1]);
        });
      }
    }
  }
  prose("CV",[doc.headline,doc.summary,doc.skills,...Object.values(doc.projects ?? {}).flat(),
    ...(doc.experience ?? "").split("\n").filter(line => /^[-•*]\s+/.test(line))].filter(Boolean).join("\n"));
  prose("Letter",doc.coverLetter ?? "");
  return { issues, held:issues.some(i => !i.manual), notice };
}
