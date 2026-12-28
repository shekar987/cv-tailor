// Reads a CV for the cover letter: the profile, the jobs, the projects.
// A letter can go to an employer unread, so this file has one rule: when the
// CV is not clear about a line, its employer or the years, that is left out.
// (An outside review on 28 Dec found projects told as paid work, "1.5 years"
// read as 5, and "At Payments, I built ..." in the first version.)
import { sectionOf as headingOf, type Section as Kind } from "./cvHeadings.ts";
import { BULLET, canTell, hasDate, isTitle, joinWrapped, LOOSE_END, sectionsOf, TITLE, undated, verbFirst, words } from "./cvLines.ts";
import { projectDescriptor } from "./letterLint.ts";

export type Told = {
  id: string;
  text: string;
  paid: boolean;
  /** "At Brane Group, ", "On my MSc industrial placement (Tide Board), ", "In my project Fare Book, " or "". */
  opens: string;
  /** Same place, same key: one job or one project. */
  place: string;
  employer: string;
};
export type LetterSource = { years: { text: string; employer: string } | null; work: Told[] };

const MAX_LINES = 1500, MAX_LINE = 600, CUT = "\u0000";
const fold = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// ── Where it was done ─────────────────────────────────────────────────────────

const COMPANY = /\b(?:ltd|limited|plc|inc|llc|llp|gmbh|pvt|corp|corporation|group|hospital|school|university|college|council|trust|nhs|bank|labs?|technologies|solutions|software|systems|studios?|foods?|retail|partners|consulting|charity|clinic|academy|institute)\b\.?/i;
// "Engineer | Payments | 2022": a team is not an employer.
const TEAM = /^(?:payments?|platform|infrastructure|back-?\s?end|front-?\s?end|full-?\s?stack|data|engineering|finance|marketing|sales|operations|product|design|growth|security|mobile|web|it|hr|human resources|customer (?:support|service|success|experience)|research|r&d|core|risk|compliance|analytics|cloud|devops|retail|logistics|legal|internal tools|digital|quality(?: assurance)?|qa|accounts|administration|machine learning|ai|technology|innovation|consulting|private banking|investment banking|check-?outs?|tills?|(?:women|men|children)s?'?s?wear|homewares?|grocery|bakery|deli|food hall|customer services?|kitchen|front of house|reception|mathematics|maths|english|science|physics|chemistry|biology|history|geography|music|art|drama|various|confidential|freelancer?|student job|family business|\w+(?:ology|iatrics|therapy)|a&e|intensive care|surgery|theatres?)$|\b(?:team|department|dept|squad|division|unit|ward|tribe|pod)$/i;
const PATTERN = /^(?:full[- ]?time|part[- ]?time|contract|fixed[- ]term|freelance|self[- ]employed|remote|hybrid|on-?site|permanent|temporary|internship|placement|volunteer(?:ing)?|seasonal|casual|zero hours)$/i;
const TOWNS = new RegExp(`^(?:${("london|manchester|birmingham|leeds|bristol|liverpool|sheffield|edinburgh|glasgow|cardiff|belfast|newcastle|nottingham|leicester|coventry|reading|oxford|cambridge|southampton|portsmouth|brighton|york|bath|exeter|norwich|derby|"
  + "milton keynes|luton|slough|croydon|salford|bradford|hull|stoke|wolverhampton|plymouth|aberdeen|dundee|swansea|ipswich|preston|bolton|warrington|chester|lincoln|peterborough|guildford|watford|bedford|swindon|gloucester|cheltenham|uk|united kingdom|england|"
  + "scotland|wales|ireland|dublin|india|hyderabad|bangalore|bengaluru|mumbai|delhi|new delhi|chennai|pune|kolkata|ahmedabad|noida|gurgaon|gurugram|kochi|visakhapatnam|vijayawada|telangana|karnataka|maharashtra|pakistan|karachi|lahore|islamabad|bangladesh|dhaka|"
  + "nigeria|lagos|abuja|ghana|accra|kenya|nairobi|south africa|cape town|johannesburg|egypt|cairo|uae|dubai|abu dhabi|qatar|doha|riyadh|saudi arabia|china|beijing|shanghai|hong kong|singapore|malaysia|kuala lumpur|sri lanka|colombo|nepal|kathmandu|vietnam|"
  + "philippines|manila|indonesia|jakarta|japan|tokyo|germany|berlin|munich|france|paris|spain|madrid|barcelona|italy|rome|milan|portugal|lisbon|netherlands|amsterdam|poland|warsaw|turkey|istanbul|greece|athens|usa|united states|new york|san francisco|canada|toronto|"
  + "australia|sydney|melbourne|brazil|sao paulo|mexico|mexico city|harrogate|northampton|huddersfield|wigan|blackpool|blackburn|burnley|rochdale|oldham|stockport|doncaster|rotherham|barnsley|wakefield|halifax|middlesbrough|sunderland|darlington|durham|carlisle|lancaster|crewe|shrewsbury|telford|stafford|walsall|dudley|solihull|worcester|hereford|kettering|corby|colchester|chelmsford|southend|basildon|harlow|stevenage|st albans|hemel hempstead|high wycombe|aylesbury|maidstone|canterbury|ashford|dover|hastings|eastbourne|worthing|crawley|horsham|woking|epsom|kingston(?: upon thames)?|richmond|bromley|ilford|romford|barking|stratford|ealing|harrow|wembley|enfield|hounslow|uxbridge|sutton|wimbledon|greenwich|hackney|camden|islington|shoreditch|canary wharf|basingstoke|andover|salisbury|winchester|bournemouth|poole|taunton|torquay|truro|cornwall|devon|kent|essex|surrey|sussex|hertfordshire|berkshire|hampshire|yorkshire|lancashire|cheshire|merseyside|west midlands|greater manchester|greater london|inverness|perth|stirling|paisley|newport|wrexham|bangor|aberystwyth|llandudno|derry|londonderry|lisburn|newry|cork|galway|limerick|waterford|loughborough|grimsby|scunthorpe|great yarmouth|lowestoft|bury|bury st edmunds|kochi|coimbatore|jaipur|lucknow|indore|bhopal|nagpur|surat|vadodara|thiruvananthapuram|mysore|mangalore|warangal|guntur|tirupati|secunderabad")})$`, "i");
// "Career break", "Direct reports: 12": a name has its long words in capitals and no colon.
const NAME = /^(?!.*:)(?!.*\s[a-z]{4,}(?:\s|$))/;
// Unpaid work, or a project written among the jobs. "Project Manager" is a job.
const NOT_PAID = /\b(?:volunt\w*|unpaid|shadow(?:ing|ed)?|coursework|hackathon|dissertation|bootcamp|simulation)\b|\bprojects?\b(?! (?:manager|coordinator|co-ordinator|lead|officer|administrator|assistant|engineer|director|support|planner|analyst|delivery|management))/i;
// "Band 5", "Year 4", "16 hours a week": part of the job, not who it was for.
const DETAIL = /^(?:band|year|grade|level|key stage|class|ward|tier|phase|scale|shift|floor|region|area|zone|route|ks)\b|\b(?:hours?|hrs|days?|weeks?|months?|years?|per|shifts?|nights?|am|pm|part|full)\b|[£$€%]/i;
/** Where a job was done, or "" when its header does not say it plainly. */
export function workplace(header: string | readonly string[], skills = ""): { opens: string; employer: string } {
  const none = { opens: "", employer: "" };
  const raw = (typeof header === "string" ? [header] : header.slice(0, 3)).map((line) => line.replace(/[*_]{2}/g, "").slice(0, 200)).join(" | ").replace(/\t+/g, " | ");
  const notes = [...raw.matchAll(/([^|(,]*)\(([^()]{3,60})\)/g)];
  const segments = undated(raw.replace(/\([^()]*\)/g, " ")).replace(/^([^|\t]*?) (?:at|@) (?=[A-Z])/, (all, before) => (TITLE.test(before) ? `${before} | ` : all)).split(/\s*[|\t]\s*/).map(undated).filter(Boolean);
  const known = ` ${fold(skills)} `;
  const plain = (part: string) => !TEAM.test(part) && !DETAIL.test(part) && NAME.test(part) && !/ (?:at|for|to|from) /.test(part) && !TOWNS.test(part) && !PATTERN.test(part) && words(part) <= 6 && /^[A-Z0-9]/.test(part) && !canTell(part) && !known.includes(` ${fold(part)} `);
  // "Software Engineer" and "School Teacher" are titles; "Designer Foods Ltd" is not.
  const lastOf = (re: RegExp, part: string) => Math.max(-1, ...[...part.matchAll(new RegExp(re.source, "gi"))].map((m) => m.index));
  const titled = (part: string) => lastOf(TITLE, part) > lastOf(COMPANY, part);

  const placement = notes.find(([, , note]) => /^[\w -]*\b(?:placement|internship|apprenticeship|secondment)$/i.test(note));
  if (placement) {
    const name = undated(placement[1]).trim();
    const kind = placement[2].replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase());
    return name && plain(name) && !titled(name) ? { opens: `On my ${kind} (${name}), `, employer: name } : { opens: `On my ${kind}, `, employer: "" };
  }
  const found: string[] = [];
  if (segments.length > 1) {
    const rest = segments.filter((segment) => !segment.split(/\s*,\s*|\s+[–—-]\s+/).some(titled));
    if (rest.length === segments.length) return none; // no title to tell the employer from
    for (const segment of rest) {
      // "Brane Group, Hyderabad": a letter names the employer, not its town. "Smith, Keane & Co" is one name.
      const [first, ...rest] = segment.split(/\s*,\s*(?!(?:inc|ltd|llc|llp|plc|co)\b)/i);
      if (TOWNS.test(first)) { if (rest.some((part) => !TOWNS.test(part))) return none; continue; }
      const name = rest.every((part) => TOWNS.test(part) || PATTERN.test(part)) ? first : segment;
      if (plain(name)) found.push(name);
    }
  } else if (segments.length === 1) {
    const parts = segments[0].split(/\s*,\s*(?!(?:inc|ltd|llc|llp|plc|co)\b)|\s+[–—-]\s+/i);
    const at = parts.findIndex(titled);
    const rest = parts.filter((_, i) => i !== at);
    if (at === -1 || rest.some(titled)) return none;
    const named = rest.filter(plain);
    // "Engineer, Payments" could be anything: a town after it, or a company word, makes it an employer.
    if (named.length === 1 && (rest.some((part) => TOWNS.test(part)) || COMPANY.test(named[0]))) found.push(named[0]);
  }
  return found.length === 1 ? { opens: `At ${found[0]}, `, employer: found[0] } : none;
}

// ── The CV ────────────────────────────────────────────────────────────────────

const UNSURE = "?"; // never told: it opens with no verb
type Block = { header: string[]; lines: string[] };

/** A section's jobs or projects: the plain lines above a run of bullets, and the bullets, wrapped lines joined. */
function blocksOf(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  const glyphs = lines.some((line) => BULLET.test(line));
  const next = (i: number) => lines.slice(i + 1).find((line) => line.trim());
  let blank = false;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) { blank = true; return; }
    const block = blocks[blocks.length - 1];
    const gap = blank;
    blank = false;
    // With no bullet marks, a sentence is known by its verb, its full stop or its length.
    const sentence = !hasDate(line) && !/ \| /.test(line) && (verbFirst(line) || /[.;]$/.test(line) || words(line) > 10);
    if (glyphs ? BULLET.test(raw) : sentence) {
      const after = (lines[i + 1] ?? "").trim();
      // A long line with no full stop, over a line that opens with no verb: one sentence or two? Not told.
      const unsure = !glyphs && line.length >= 40 && !/[.!?]$/.test(line) && after !== "" && !hasDate(after) && !verbFirst(after);
      const told = unsure ? UNSURE : line.replace(BULLET, "").trim();
      if (block) block.lines.push(told);
      else blocks.push({ header: [], lines: [told] });
      return;
    }
    if (!block) { blocks.push({ header: [line], lines: [] }); return; }
    if (!block.lines.length) {
      // A second dated line is a second job, though nothing under the first could be told.
      if (hasDate(line) && block.header.some(hasDate)) blocks.push({ header: [line], lines: [] });
      else block.header.push(line);
      return;
    }
    const last = block.lines[block.lines.length - 1];
    if (!gap && glyphs && (/^[a-z(&]/.test(line) || (LOOSE_END.test(last) && !hasDate(line) && !TITLE.test(line)))) { block.lines[block.lines.length - 1] = `${last} ${line}`; return; }
    // A new job or project, or the second half of a long bullet? With no date, no gap
    // and a long line above, it cannot be told: neither the bullet nor a name is used.
    const clear = gap || hasDate(line) || hasDate(next(i) ?? "") || last.length < 60 || /[.!?]$/.test(last);
    if (!clear) block.lines.pop();
    blocks.push({ header: clear ? [line] : [], lines: [] });
  });
  return blocks.filter((block) => block.lines.length);
}

const OWN_WORK = /\b(?:project|coursework|hackathon|assignment|dissertation|thesis|team|group|university|academic|course|module|bootcamp|tutorial|simulation|personal|student|college)\b/i;
const LIVE = /\blive:?\s*((?:https?:\/\/)?(?:[a-z][a-z-]*\.)+[a-z]{2,6})(?=[\s)|,]|$)/i;
/** The name a project goes by: "Ride Board" of "Ride Board: Booking Platform (coursework) 2026". */
export const projectName = (header: string) => undated(header.replace(/\([^()]*\)/g, " ").split(/\s*[:|(]|\s[—–-]\s/)[0]);

function projectOpens(header: readonly string[]): string {
  const [first = ""] = header;
  const name = projectName(first);
  // "Ride Board", "Winner of a prize", "Fare Book" over one sentence: whose work it is cannot be told.
  if (header.slice(1).filter((line) => !/[|,:/]|https?|\.\w{2,}/.test(line)).length > 1) return "";
  if (!name || words(name) > 6 || name.length > 40 || name.includes(",") || LOOSE_END.test(name) || canTell(name) || headingOf(name)) return "";
  // What kind of project it was is always said: a course project is not told as a product.
  const said = projectDescriptor(first)?.descriptor;
  if (said) return `In ${name}, ${said}, `;
  const tails = [...first.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]).concat(undated(first.replace(/\([^()]*\)/g, " ")).split(/\s*[:|]\s*|\s[—–-]\s/).slice(1));
  const kind = tails.find((tail) => OWN_WORK.test(tail) && !LIVE.test(tail));
  if (kind && words(kind) > 9) return "";
  const live = header.map((line) => LIVE.exec(line)?.[1] ?? "").find(Boolean)?.replace(/^https?:\/\//i, "") ?? "";
  return `In my project ${name}${kind ? ` (${kind.trim()})` : live && live.length <= 24 ? ` (live at ${live})` : ""}, `;
}

// ── The years ─────────────────────────────────────────────────────────────────

const FIELD = /\b(?:experience|engineering|development|teaching|nursing|practice|accounting|accountancy|marketing|research|design|management|sales|analysis|consulting|support|administration|retail|hospitality)\b/i;
/** Years only as the profile itself claims them for the applicant: "I have 3 years of ..." or "<Job title> with 3 years of ...". */
function yearsOf(profile: string, jobs: readonly { employer: string }[]): LetterSource["years"] {
  for (const sentence of profile.split(/(?<=[.!?])\s+(?=[A-Z])/).slice(0, 12)) {
    const said = sentence.match(/^(I have |(?:I am |I['’]m )?[^.!?;:]{0,140}?\bwith )((?:(?:over|more than) )?\d{1,2}\+? years)['’]?(?: of)? ([^;:()!?]+)/);
    // "2 years in Python, 1 of them unpaid": a claim with a limit is told with it, or not at all.
    if (!said || /\b(?:unpaid|part[- ]time|self[- ]taught|hobby|personal|coursework|university|degree|studies|academic|volunt\w*|learning|shadowing|standing|but|not|no|of (?:them|which|that)|less|fewer)\b/i.test(sentence.slice(sentence.indexOf(said[2])))) continue;
    const [, lead, years, rest] = said;
    if (lead !== "I have ") {
      const who = lead.replace(/\bwith $/, "").replace(/\([^()]*\)/g, "").trim();
      if (!/(?:\b(?:student|graduate|professional)|\S)$/i.test(who) || !(TITLE.test(who) || /\b(?:student|graduate|professional)$/i.test(who))
        || /\b(?:seeking|looking|teams?|mentor\w*|trained|under|supervis\w*|clients?|work\w*|join\w*|for|from|of)\b/i.test(who)) continue;
    }
    const clause = rest.replace(/\.(?!\w).*$/, "").replace(/,? (?:who|that|where|while|plus|including|across|within|seeking|looking|now|currently|building|working|with(?! [A-Z])|and (?:an?|my|am|now|\w+ing))\b.*$/, "").trim();
    // "in Node.js, React and AWS" is one list and stays whole; anything longer after a comma is a new thought.
    const list = clause.split(/, (?:and )?| and /);
    const cut = list.slice(1).every((item) => words(item) <= 3) && / and /.test(clause) && list.length <= 5 ? clause : clause.split(",")[0];
    const at = cut.match(/^([a-z][a-z -]{2,60}?) at ([A-Z][\w&.' -]{1,40}?)(?: in .*)?$/);
    if (at && FIELD.test(at[1]) && !/\b(?:St|Mr|Mrs|Dr)$/.test(at[2])) {
      const same = jobs.filter((job) => job.employer === at[2]);
      if (same.length) return { text: `${years} of ${at[1]} at ${at[2]}`, employer: same.length === 1 ? at[2] : "" };
      continue;
    }
    if (/^(?:[a-z][a-z -]* )?experience (?:in|with) \S/.test(cut) && words(cut) <= 12 && !LOOSE_END.test(cut)) return { text: `${years} of ${cut}`, employer: "" };
  }
  return null;
}

export function readForLetter(cv: string): LetterSource {
  const lines = joinWrapped(cv.replace(/\r\n?/g, "\n").split("\n").slice(0, MAX_LINES).map((raw) => raw.slice(0, MAX_LINE).replace(/[^\S\t]+/g, " ").trimEnd() + (raw.length > MAX_LINE ? CUT : "")).join("\n")).split("\n");
  const parts = sectionsOf(lines);
  const sections: Record<Kind, string[]> = { profile: [], work: [], projects: [], other: [] };
  let last: Kind = "other";
  lines.forEach((line, i) => {
    const part = parts[i] ?? parts[i + 1] ?? last; // a heading is a gap before what it opens
    last = part;
    sections[part].push(parts[i] === null || line.endsWith(CUT) ? "" : line);
  });
  const skills = sections.other.join(" ");
  const jobs = blocksOf(sections.work).map((block) => ({ ...block, ...workplace(block.header, skills), unpaid: NOT_PAID.test(block.header.join(" | ")) }));
  const work: Told[] = [];
  jobs.forEach(({ lines, opens, employer, unpaid }, job) => {
    if (!unpaid) lines.forEach((text, i) => work.push({ id: `W${job}.${i}`, text, paid: true, opens, employer, place: `job ${job}` }));
  });
  blocksOf(sections.projects).forEach(({ header, lines }, project) => {
    const opens = projectOpens(header);
    if (opens) lines.forEach((text, i) => work.push({ id: `P${project}.${i}`, text, paid: false, opens, employer: "", place: projectName(header[0]) }));
  });
  return { years: yearsOf(sections.profile.join(" ").replace(/\s+/g, " ").trim().slice(0, 2000), jobs), work };
}

export { canTell, fold as foldLine };
