// Reading a CV line by line: which lines are whole sentences, which are headers,
// and which are only the second half of the line above. Imports nothing but the
// headings, so the browser, the server and node:test can all use it.
import { sectionOf, type Section } from "./cvHeadings.ts";

export const BULLET = /^\s*(?:[-*•▪◦–·‣●○■□➢►✓]|\d{1,2}[.)])\s+/;
// Word's own bullet marks come out of a PDF as private characters, a bare "o" or a small square.
const MARK = /^(\s*)(?:[▪◦●○■□➢►➤‣·∙\uf0a7\uf0b7\uf0d8\uf076\uf0fc✓✔]\s*|o\s+(?=[A-Z]))(?=\S)/;
export const tidyGlyph = (line: string) => line.replace(MARK, "$1• ");
export const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

// ── What may follow "I" ───────────────────────────────────────────────────────

const PAST = new RegExp(`^(?:${("acted aligned allocated arranged attended authored booked briefed captured cared chaired clarified collated communicated crafted cultivated customi[sz]ed dealt drew earned educated embedded encouraged enforced escalated exceeded fostered fulfilled gained gave greeted hired influenced informed joined learned learnt made maximi[sz]ed minimi[sz]ed motivated onboarded opened ordered owned packed picked placed purchased received recommended represented retained sent stocked submitted summari[sz]ed targeted took transferred triaged typed undertook visited welcomed "
  + "posted achieved adapted added administered advised analy[sz]ed answered applied architected arranged assembled assessed assisted audited automated balanced built calculated calibrated "
  + "catalogued championed changed checked cleaned closed coached coded collaborated collected compiled completed composed conducted configured connected constructed consolidated consulted contained containeri[sz]ed contributed "
  + "converted coordinated co-ordinated corrected created curated cut debugged decreased defined delivered demonstrated deployed derived designed detected determined developed devised diagnosed digiti[sz]ed directed discovered dispensed documented "
  + "doubled drafted drew drove edited eliminated enabled engineered enhanced ensured established estimated evaluated examined executed expanded explained explored extended extracted facilitated filed finished fixed formulated "
  + "founded gathered generated graded grew guided halved handled helped hosted identified implemented improved increased indexed initiated inspected installed instructed integrated interpreted interviewed introduced investigated issued "
  + "kept labelled launched led liaised locali[sz]ed logged lowered maintained managed mapped marketed measured mentored merged met migrated modelled moderni[sz]ed moderated monitored negotiated operated optimi[sz]ed orchestrated "
  + "organi[sz]ed outlined overhauled oversaw participated partnered performed piloted pitched planned prepared presented prevented prioriti[sz]ed processed procured produced programmed proposed prototyped provided provisioned published raised ran rebuilt "
  + "reconciled recorded recruited redesigned reduced refactored refined removed reorgani[sz]ed repaired replaced replied reported researched resolved responded restored restructured reviewed revised rewrote saved scaled scheduled scraped screened scripted "
  + "secured served set shaped shipped shortened simplified sold solved sorted sourced spearheaded spoke standardi[sz]ed started streamlined strengthened structured supervised supplied supported surveyed tailored taught tested tracked traced trained "
  + "transcribed transformed translated tripled troubleshot tuned tutored unified updated upgraded used validated verified visuali[sz]ed won worked wrote").split(" ").join("|")})(?![\\w-])`, "i");
// "Supervised and mentored by a manager", "Placed in charge", "Set of scripts": done to the person, or a noun.
// Only these verbs are followed straight away by a small word when the person did the work.
const WITH_SMALL_WORD = /^(?:worked|collaborated|liaised|participated|contributed|assisted|partnered|responded|communicated|dealt|spoke|negotiated|consulted|coordinated|co-ordinated|cared|catered|acted|presented|met|helped|experimented|reported|attended|studied|focus(?:s)?ed|wrote|served|took|tested|taught|led|built|campaigned) (?:with|to|on|in|for|at|as|from|across|over|through|under|within|alongside|between)\b/i;
const TWO_PART = /^(?:set|rolled|took|picked|carried|drew|opened|scaled|cleaned|laid|ran|mapped|sorted|worked|wrote|kept|built|followed|filled|tidied|backed|spun|closed) (?:up|out|on|over|down|off) (?!(?:by|for|to|in|at|with|after|as|until|from)\b)/i;
const SMALL_WORD = /^\S+ (?:by|as|of|in|on|for|with|to|at|from|into|under|over|through|across|up|out|off|down|back|within|between|during|against|until|when|if|than|because)\b/i;
// "Used daily by 40 staff", "Set menus for 80 guests", "Met Office, Exeter", "Trained staff nurse with 3 wards".
const NOT_A_DEED = /^\S+ (?:\w+ly|daily|on|up|out|down|off|over) (?:by|as)\b|^used (?:cars?|goods|clothes|clothing|furniture)\b|^(?:assisted living|managed services?|shared services)\b|^set (?!(?:up|out|an?|the|my|new|clear|daily|weekly|monthly|\d\S*)\b)|^met office\b|^\S+ (?:[a-z]+ ){0,2}(?:engineer|developer|nurse|firefighter|operator|manager|assistant|analyst|officer|technician|teacher|executive|designer|driver|carer|chef|clerk|administrator|consultant|supervisor|specialist|scientist|accountant|electrician|mechanic)(?:,|$| (?:with|at|on|for|in|who)\b)/i;
const BY_HAND = /^\S+ by (?:hand|phone|email)\b/i;
const JOINED = /^([A-Za-z-]+(?:, [a-z-]+)*,? and |[A-Za-z-]+, )(?=[a-z]+(?:ed|t|n|e|w)\b)/;
const PEOPLE = "(?:customers?|clients?|users?|patients?|pupils?|students?|residents?|children|visitors|guests|colleagues|staff|teams|members|families|people)";
// "Serve customers", "Lead a team", "Build APIs"; never "Lead times", "Test scripts written in Excel" or "Support tickets closed".
const PRESENT = new RegExp(`^(?:(?:manage|serve|maintain|write|teach|handle|deliver|coordinate|analy[sz]e|create|prepare|mentor|assist|advise|organi[sz]e|develop) (?:an?|the|my|all|daily|\\d[\\w+%,.-]*|[a-z-]+ (?:and|&) [a-z-]+s|(?:[a-z-]+ )?[A-Za-z/-]{3,}s)\\b`
  + `|(?:lead|support|build|design|run|train|test|own|monitor|review|answer|help) (?:(?:an?|the|my|all|\\d[\\w+%,.-]*) |(?:[a-z-]+ )?${PEOPLE}\\b))`, "i");
export const LOOSE_END = /(?:\b(?:that|no|not|and|or|the|an?|its|their|our|my|every|between|per|to|of|for|with|in|on|by|using|from|as|is|are|was|were|which|who|into|via|than|including|across|during|within|without|where|while|because|against|towards?)|[,&(/–-])$/i;

/** "Embedded Software Engineer, Pine Dock Ltd" starts like a verb and is a job title. */
export const isTitle = (text: string) => {
  const run = text.match(/^(?:(?:[A-Z][\w/'’-]*|&|and|of),?\s*)+/)?.[0] ?? "";
  return TITLE.test(run) && (words(run) > 1 || run.trim() === text.trim());
};
/** Does the line start with something the person did? */
export function opensAsWork(text: string): boolean {
  if (!/^(?:[A-Z]?[a-z]|[A-Z] )/.test(text) || isTitle(text)) return false;
  let verb = text.replace(/^(?:successfully|independently|personally|jointly|regularly|also|then) /i, "");
  if (NOT_A_DEED.test(verb)) return false;
  if (PRESENT.test(verb)) return true;
  // "Designed, built and tested ...": every verb of the list has to hold, the last one with what follows it.
  for (let step = 0; step < 4 && PAST.test(verb); step++) {
    const more = verb.match(JOINED)?.[0];
    if (!more) return !SMALL_WORD.test(verb) || WITH_SMALL_WORD.test(verb) || TWO_PART.test(verb) || BY_HAND.test(verb);
    verb = verb.slice(more.length);
  }
  return false;
}
/** A capital verb at the start: a new bullet, even when what follows is too odd to tell. */
export const verbFirst = (text: string) => /^[A-Z][a-z]/.test(text) && !isTitle(text) && (PAST.test(text) || /^(?:Manage|Serve|Maintain|Write|Teach|Handle|Deliver|Coordinate|Analy[sz]e|Create|Prepare|Mentor|Assist|Advise|Organi[sz]e|Develop|Lead|Support|Build|Design|Run|Train|Test|Own|Monitor|Review|Answer|Help|Work|Provide|Ensure|Responsible|[A-Z][a-z]+ing(?= [a-z]))\b/.test(text));
/** A line that reads as a true sentence after "I ". */
export function canTell(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, "");
  if (words(text) < 3 || words(text) > 60 || LOOSE_END.test(text) || (text.match(/\(/g) ?? []).length !== (text.match(/\)/g) ?? []).length) return false;
  if (letters.replace(/[^A-Z]/g, "").length * 2 > letters.length) return false;
  return opensAsWork(text);
}

// ── Towns ─────────────────────────────────────────────────────────────────────

export const TOWNS = new RegExp(`^(?:${("london|manchester|birmingham|leeds|bristol|liverpool|sheffield|edinburgh|glasgow|cardiff|belfast|newcastle|nottingham|leicester|coventry|reading|oxford|cambridge|southampton|portsmouth|brighton|york|bath|exeter|norwich|derby|"
  + "milton keynes|luton|slough|croydon|salford|bradford|hull|stoke|wolverhampton|plymouth|aberdeen|dundee|swansea|ipswich|preston|bolton|warrington|chester|lincoln|peterborough|guildford|watford|bedford|swindon|gloucester|cheltenham|uk|united kingdom|england|"
  + "scotland|wales|ireland|dublin|india|hyderabad|bangalore|bengaluru|mumbai|delhi|new delhi|chennai|pune|kolkata|ahmedabad|noida|gurgaon|gurugram|kochi|visakhapatnam|vijayawada|telangana|karnataka|maharashtra|pakistan|karachi|lahore|islamabad|bangladesh|dhaka|"
  + "nigeria|lagos|abuja|ghana|accra|kenya|nairobi|south africa|cape town|johannesburg|egypt|cairo|uae|dubai|abu dhabi|qatar|doha|riyadh|saudi arabia|china|beijing|shanghai|hong kong|singapore|malaysia|kuala lumpur|sri lanka|colombo|nepal|kathmandu|vietnam|"
  + "philippines|manila|indonesia|jakarta|japan|tokyo|germany|berlin|munich|france|paris|spain|madrid|barcelona|italy|rome|milan|portugal|lisbon|netherlands|amsterdam|poland|warsaw|turkey|istanbul|greece|athens|usa|united states|new york|san francisco|canada|toronto|"
  + "australia|sydney|melbourne|brazil|sao paulo|mexico|mexico city|harrogate|northampton|huddersfield|wigan|blackpool|blackburn|burnley|rochdale|oldham|stockport|doncaster|rotherham|barnsley|wakefield|halifax|middlesbrough|sunderland|darlington|durham|carlisle|lancaster|crewe|shrewsbury|telford|stafford|walsall|dudley|solihull|worcester|hereford|kettering|corby|colchester|chelmsford|southend|basildon|harlow|stevenage|st albans|hemel hempstead|high wycombe|aylesbury|maidstone|canterbury|ashford|dover|hastings|eastbourne|worthing|crawley|horsham|woking|epsom|kingston(?: upon thames)?|richmond|bromley|ilford|romford|barking|stratford|ealing|harrow|wembley|enfield|hounslow|uxbridge|sutton|wimbledon|greenwich|hackney|camden|islington|shoreditch|canary wharf|basingstoke|andover|salisbury|winchester|bournemouth|poole|taunton|torquay|truro|cornwall|devon|kent|essex|surrey|sussex|hertfordshire|berkshire|hampshire|yorkshire|lancashire|cheshire|merseyside|west midlands|greater manchester|greater london|inverness|perth|stirling|paisley|newport|wrexham|bangor|aberystwyth|llandudno|derry|londonderry|lisburn|newry|cork|galway|limerick|waterford|loughborough|grimsby|scunthorpe|great yarmouth|lowestoft|bury|bury st edmunds|kochi|coimbatore|jaipur|lucknow|indore|bhopal|nagpur|surat|vadodara|thiruvananthapuram|mysore|mangalore|warangal|guntur|tirupati|secunderabad")})$`, "i");

// ── Titles and dates ──────────────────────────────────────────────────────────

export const TITLE = /\b(?:engineer|rep|operative|developer|programmer|architect|analyst|manager|consultant|designer|specialist|officer|lead|intern|scientist|assistant|administrator|associate|director|technician|tester|trainee|apprentice|founder|nurse|midwife|carer|teacher|leader|trainer|tutor|lecturer|professor|researcher|accountant|auditor|bookkeeper|cashier|barista|chef|cook|driver|clerk|receptionist|doctor|pharmacist|therapist|dentist|instructor|coach|executive|representative|advis[eo]r|coordinator|co-ordinator|supervisor|operator|merchandiser|buyer|writer|editor|planner|recruiter|volunteer|ambassador|president|secretary|treasurer|partner|owner|head|member|crew|waiter|waitress|server|porter|electrician|mechanic|paralegal|solicitor|surveyor|marketer|copywriter|producer|agent|worker|staff)s?\b/i;
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|autumn|winter)\\.?";
const DATES = new RegExp(`\\(?(?:\\b${MONTH}|\\b\\d{1,2}[/.])?[ ,]*\\b(?:19|20)\\d\\d\\b\\)?|\\b${MONTH}(?=\\s*(?:[-–—]|to\\b|\\d|$))|(?:[-–—]\\s*|\\bto )(?:present|current|now|date|ongoing)\\b|^(?:present|current|now|ongoing|to date)$`, "gi");
export const hasDate = (line: string) => new RegExp(DATES.source, "i").test(line);
// "Acme (2019 to present)" loses its dates and one bracket of the two.
const closed = (line: string) => {
  let open = 0;
  return [...line].filter((c) => (c === "(" ? ++open : c === ")" ? open > 0 && open-- : true)).join("");
};
// The dashes left behind, in one pass: with a space allowed on both sides of each dash, a row of
// forty dashes took minutes (28 Dec 2026).
export const undated = (line: string) => closed(line.replace(DATES, " ")).replace(/\s*(?:(?:[-–—]|\bto\b)\s*)+(?=[|,)]|$)/g, "").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").replace(/^[\s|,–—-]+|[\s|,–—-]+$/g, "");

// ── Lines a page wrapped ──────────────────────────────────────────────────────

export const DATE_RANGE = /\b(?:19|20)\d\d\)?\s*(?:[-–—]|to)\s*(?:[A-Za-z]{3,9}\.?\s+|\d{1,2}[/.])?(?:(?:19|20)\d\d|present|current|now|date)\b/i;
const YEAR_END = /\b(?:19|20)\d\d\)?$/;
export const STUDY = /\b(?:BSc|BA|BTech|BEng|MSc|MA|MEng|MBA|PhD|PGCE|A-?levels?|GCSEs?|degree|university|college|school|project|volunteer\w*)\b/i;
// "Team Lead, PaperTrail (MSc Industrial Placement)" is a job, whatever the degree beside it. "(volunteer placement)" is not.
const studies = (line: string) => STUDY.test(line.replace(/\([^()]*\b(?:placement|internship)\b[^()]*\)/gi, (b) => (/\b(?:volunt\w*|unpaid|project)\b/i.test(b) ? b : "")));
const datedJob = (lines: readonly string[], i: number) => DATE_RANGE.test(lines[i] ?? "") && !studies(lines[i]) && [0, 1, 2].some((up) => {
  const line = (lines[i - up] ?? "").trim();
  return line.length < 120 && !BULLET.test(line) && TITLE.test(line) && !studies(line);
});
// "Final Year Project", "Student Societies", "Currently Learning": another part of the CV, whatever stands below it.
const OTHER_PART = /\b(?:projects?|personal|apps?|open[- ]?source|hackathons?|jams?|entrepreneur\w*|competitions?|challenges?|simulations?|virtual|dissertation|thesis|research|academic|educational?|stud(?:y|ies|ying|ents?)|learning|familiar|courses?|coursework|bootcamps?|development|degree|(?:extra|co)?[- ]?curriculars?|societ(?:y|ies)|clubs?|volunt\w*|communit(?:y|ies)|charit\w*|mentoring|engagement|sports?|military|interests?|hobbies|other)\b|^university(?: (?:work|life))?$/i;
/** Which lines name the employer or the job title of a dated job right beside them. Blank lines do not count. */
export function jobHeaderLines(lines: readonly string[]): boolean[] {
  const filled = lines.flatMap((l, i) => (l.trim() ? [i] : []));
  const text = filled.map((i) => lines[i].trim());
  const out = lines.map(() => false);
  filled.forEach((i, k) => {
    out[i] = (TITLE.test(text[k]) || !OTHER_PART.test(text[k])) && [k - 1, k, k + 1, k + 2].some((at) => datedJob(text, at));
  });
  return out;
}
/** Does the CV show a dated job somewhere? Then a tailored CV with no jobs in it is our mistake, not the user's history. */
export const showsAJob = (cv: string) => (cv || "").split("\n").filter((l) => l.trim()).some((_, i, lines) => datedJob(lines, i));

export const startsWork = (line: string) => sectionOf(line) === "work";
// "Key achievements:" or "Tools" can stand inside a job, so those never end the paid work by themselves.
const INSIDE_A_JOB = /\b(?:achievements?|tools|technologies|training|leadership|activities|modules|courses?|coursework|information|links|awards?|responsibilities)\b/i;
const CAPS_LINE = /^[A-Z][A-Z\s&/-]{2,40}:?$/;
const WORKPLACE = /\b(?:ltd|limited|plc|inc|llp|group|hospital|council|trust|nhs|bank|technologies|solutions)\b/i;
/**
 * The part of the CV each line is in. A heading line is null. "Key projects:" inside a job is
 * not the end of the jobs when it is written differently from the headings and more jobs follow.
 */
export function sectionsOf(cv: readonly string[]): (Section | null)[] {
  const lines = cv.map((l) => l.trim());
  // "HSBC" over "Software Engineer, 2022 – Present" is where the person worked, not the next heading.
  const ofAJob = jobHeaderLines(lines);
  const kinds = lines.map((line, i): Section | null => sectionOf(line) ?? (CAPS_LINE.test(line) && !TITLE.test(line) && !WORKPLACE.test(line) && !ofAJob[i] ? "other" : null));
  const caps = (line: string) => line === line.toUpperCase();
  const alike = (a: string, b: string) => caps(a) === caps(b) && (a.endsWith(":") || !b.endsWith(":"));
  const jobsBelow = (from: number, stop: (i: number) => boolean) => {
    for (let i = from + 1; i < lines.length && !stop(i); i++) if (datedJob(lines, i)) return true;
    return false;
  };
  // "Retail experience" in a list of skills is not where the jobs are, when another heading has them.
  const work = lines.flatMap((_, i) => (kinds[i] === "work" ? [i] : []));
  const real = work.filter((i) => jobsBelow(i, (at) => kinds[at] !== null));
  const out: (Section | null)[] = [];
  let section: Section = "other", opened = "";
  lines.forEach((line, i) => {
    let kind = kinds[i];
    if (kind === "work" && real.length && !real.includes(i) && !(section === "work" && i > real[0])) kind = null;
    if (kind && kind !== "work" && section === "work") {
      const inside = INSIDE_A_JOB.test(line) && !caps(line);
      if (inside || (!alike(opened, line) && jobsBelow(i, (at) => kinds[at] !== null && alike(opened, lines[at])))) { out.push(null); return; }
    }
    if (!kind) { out.push(section); return; }
    section = kind;
    if (kind === "work") opened = line;
    out.push(null);
  });
  return out;
}

const FIRST_HALF = /^(?:self|co|non|multi|cross|front|back|end|full|high|low|long|short|real|time|well|post|go|bring|follow|set|start|day|week|month|year|user|data|cloud|client|customer|team|event|award|cost|test|open|close|closed|third|first|second|one|two|three|four|five|six|ten|part|hand|hands|state|decision|problem|object|service|server|code|risk|role|rule|industry|company|country|business|enterprise|benefit|best|large|small|mid|peer|face|fast|hard|key|life|live|machine|market|mobile|native|new|night|patient|people|project|quality|results?|sales|side|skill|stock|store|task|tech|top|type|value|web|work|world|zero|early|entry|remote|trade|sign|evidence|e|[a-z]{3,}(?:ed|ing))$/i;
const SMALL_PAIR = /-(?:house|depth|person|going|site|call|board|boarding|line|time|demand|the|and|to|up|off|prem|premises?|app|store|memory|flight|in|out)\b/i;
/**
 * One line and the rest of it: a space between, nothing after "go-". Only a typesetter such as
 * LaTeX splits words at a line's end, so only there does "perfor-" "mance" lose its hyphen.
 */
export function rejoin(above: string, line: string, splitsWords = false): string {
  const cut = above.match(/([A-Za-z]+)-$/)?.[1];
  if (!cut) return `${above} ${line}`;
  const split = splitsWords && /^[a-z]/.test(line) && !/[A-Z]$/.test(cut) && !FIRST_HALF.test(cut) && !(/^(?:in|on|off|by|to|up|out)$/i.test(cut) && SMALL_PAIR.test(`-${line}`));
  return (split ? above.slice(0, -1) : above) + line;
}
const CONTACT = /@|https?:|www\.|linkedin\.com|github\.com|\+?\d[\d ]{8,}/i;
/**
 * Saved or pasted CV text with its wrapped lines joined, and Word's bullet marks made plain.
 * With no positions to go by (lib/pdfLines has them), a line is joined only when its own
 * words say so: it starts in small letters, or the line above stops at "and", "the", "for".
 */
export function joinWrapped(text: string): string {
  const lines = (text || "").split("\n").map(tidyGlyph);
  // How long a full line is on this page. No printed page holds 180 characters: such text was never wrapped.
  const long = lines.map((l) => l.trim().length).filter((n) => n >= 60).sort((a, b) => a - b);
  if (!long.length || long[long.length - 1] > 180) return lines.join("\n");
  const full = Math.min(140, long[Math.floor(long.length * 0.75)]);
  const out: string[] = [];
  let last = ""; // the last printed line itself, not what has been joined to it
  for (const raw of lines) {
    const line = raw.trim();
    const room = full - (last.length + 1 + line.split(" ")[0].length);
    const small = /^[a-z(&]/.test(line) && !/^(?:[ei][A-Z]|npm\b)/.test(line);
    const starts = BULLET.test(raw) || CONTACT.test(line) || / \| /.test(line) || DATE_RANGE.test(line) || (!small && (sectionOf(line) !== null || YEAR_END.test(line) || line === line.toUpperCase()));
    if (line && last.length >= 40 && !starts && !/[.!?:]$/.test(last) && room < full * 0.25 && (small || LOOSE_END.test(last))) {
      out[out.length - 1] = rejoin(out[out.length - 1].trimEnd(), line);
      last = line.length < 40 ? "" : line;
      continue;
    }
    out.push(raw);
    last = CONTACT.test(line) || DATE_RANGE.test(line) ? "" : line;
  }
  return out.join("\n");
}
