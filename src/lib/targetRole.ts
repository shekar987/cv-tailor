// The job a user wants (JH-116, 27 Dec 2026). Matching used to know a role only from
// the job titles already on the CV, so a graduate with projects and a shop job was shown
// no jobs at all. The CV gives a first guess, the user sees it before it is saved, and
// one tap changes it. Saved as preferences.targetRoles, which the job feed already reads.
//
// A guess is made only when the CV is plain about it. Anything else is null, and the user
// is asked. Years are always asked: two review rounds broke every way of counting them
// from a CV, and the saved number can reach the top line of the next one.
import { parseMasterExperience, type MasterRole } from "./bulletIds.ts";
import { sectionOf } from "./cvHeadings.ts";

/** `search` finds the same kind of job in the list of all UK jobs. */
export type RoleChoice = { id: string; label: string; titles: readonly string[]; search: string };
type Rule = RoleChoice & { held: RegExp; says: RegExp; skills: RegExp };

// `titles` are what the feed compares with an advert's title. `held` is a whole job title of this
// kind, without its grade. `says` is the kind of work in the user's own words. `skills` is used only for a
// student or graduate whose CV never names a role.
const RULES: readonly Rule[] = [
  { id: "software", label: "Software engineer", titles: ["Software Engineer"], search: "software",
    held: /^(?:software|web|full[- ]?stack|back[- ]?end|front[- ]?end)(?: application)? (?:engineer|developer|programmer)$|^(?:mobile|ios|android|java|python|\.net|php|react|node(?:\.js)?) (?:developer|programmer|software engineer)$/i,
    says: /\b(?:software|web|full[- ]?stack|back[- ]?end|front[- ]?end|mobile|ios|android)\s+(?:engineer(?:ing)?|develop(?:er|ment)|programmer)\b/gi,
    skills: /\b(?:react|angular|vue|node(?:\.js)?|javascript|typescript|java|c#|\.net|django|flask|fastapi|spring|rest apis?|kotlin|swift|php)\b/gi },
  { id: "ai", label: "AI or machine learning engineer", titles: ["Machine Learning Engineer", "AI Engineer"], search: "machine learning",
    held: /^(?:machine learning|ml|ai|artificial intelligence|deep learning|nlp) (?:engineer|developer|researcher)$/i,
    says: /\b(?:machine learning|ml|ai|artificial intelligence|deep learning|nlp)\s+(?:engineer(?:ing)?|develop(?:er|ment)|research(?:er)?)\b/gi,
    skills: /\b(?:pytorch|tensorflow|keras|llms?|langchain|hugging ?face|transformers|rag|computer vision|nlp|deep learning)\b/gi },
  { id: "data-analyst", label: "Data analyst", titles: ["Data Analyst", "Business Intelligence Analyst"], search: "data analyst",
    held: /^(?:data|business intelligence|bi|reporting|insights?) analyst$/i,
    says: /\b(?:data|business intelligence|bi|reporting|insights?)\s+analy(?:st|tics)\b/gi,
    skills: /\b(?:power ?bi|tableau|looker|excel|dashboards?|statistics|data visuali[sz]ation)\b/gi },
  { id: "data-scientist", label: "Data scientist", titles: ["Data Scientist"], search: "data scientist",
    held: /^data scientist$/i,
    says: /\bdata\s+scien(?:tist|ce)\b/gi,
    skills: /\b(?:pandas|numpy|scikit-learn|jupyter|statistical model(?:l)?ing|regression|a\/b test(?:ing|s)?)\b/gi },
  { id: "data-engineer", label: "Data engineer", titles: ["Data Engineer"], search: "data engineer",
    held: /^data engineer$/i,
    says: /\bdata\s+engineer(?:ing)?\b/gi,
    skills: /\b(?:airflow|dbt|spark|kafka|snowflake|databricks|bigquery|redshift|etl)\b/gi },
  { id: "cloud", label: "Cloud or DevOps engineer", titles: ["DevOps Engineer", "Cloud Engineer", "Platform Engineer"], search: "platform",
    held: /^(?:dev ?ops|cloud|platform|site reliability) engineer$/i,
    says: /\b(?:dev ?ops|cloud|platform|site reliability)\s+engineer(?:ing)?\b/gi,
    skills: /\b(?:kubernetes|terraform|ansible|jenkins|helm|prometheus|grafana)\b/gi },
  { id: "product", label: "Product manager", titles: ["Product Manager", "Associate Product Manager"], search: "product manager",
    held: /^(?:associate )?product (?:manager|owner)$/i,
    says: /\bproduct\s+(?:manager|management|owner)\b/gi,
    skills: /\b(?:product roadmaps?|user stories|product backlogs?)\b/gi },
  { id: "marketing", label: "Marketing", titles: ["Marketing Executive", "Marketing Assistant", "Marketing Associate", "Marketing Coordinator", "Marketing Specialist", "Marketing Manager",
      "Digital Marketing Executive", "Digital Marketing Manager", "Content Marketing Executive", "Content Marketing Manager", "Social Media Executive", "Social Media Manager"], search: "marketing",
    held: /^(?:digital |content |social media |email |growth )?marketing (?:executive|assistant|manager|associate|coordinator|specialist|officer)$/i,
    says: /\bmarketing\s+(?:executive|assistant|manager|associate|coordinator|specialist|officer|graduate|roles?|jobs?|career)\b/gi,
    skills: /\b(?:seo|hubspot|copywriting|mailchimp|google ads|email marketing|social media marketing)\b/gi },
];

// ── Outside software (JH-119) ────────────────────────────────────────────────
// Other trades use these titles and tools too, and students do some of these jobs beside a degree, so one
// sign is never enough here: see `guessOffice`. `held` leaves out the titles that shops and depots use
// ("Customer Service Advisor", "Sales Executive", "Operations Assistant"), `skills` is the proof that goes
// with a title, and `field` is the work by its name: "a role in finance", "MSc Finance". `sideJob`: a job
// that students do beside any degree.
type Office = Rule & { field: string; sideJob?: true };
const OFFICE: readonly Office[] = [
  { id: "qa", label: "QA or test engineer", titles: ["QA Engineer", "Test Engineer", "QA Analyst", "Test Analyst", "Software Tester", "Quality Assurance Engineer", "SDET", "Software Development Engineer in Test",
      "Software Engineer in Test", "Software Test Engineer", "Software QA Engineer", "QA Tester", "QA Automation Engineer", "Automation QA Engineer", "Test Automation Engineer", "Automation Test Engineer", "Automation Tester", "Manual Tester"], search: "QA",
    held: /^(?:(?:software|web|mobile|automation|manual) )*(?:qa|quality assurance|test)(?: automation)? (?:engineer|analyst|tester)$|^(?:software|automation|manual) tester$|^sdet$|^software (?:development )?engineer in test$/i,
    says: /\b(?:qa|quality assurance|test(?: automation)?|automation test)\s+(?:engineer(?:ing)?|analyst|tester)\b|\bsoftware test(?:er|ing)\b|\bqa\s+(?:roles?|jobs?|career|positions?)\b|\bsdet\b/gi,
    skills: /\b(?:selenium|cypress|playwright|appium|testrail|jmeter|cucumber|postman|istqb|test (?:cases?|plans?|scripts?|suites?)|regression test(?:s|ing)?|(?:manual|automated|exploratory|functional) test(?:s|ing)|bugs)\b/gi,
    field: "qa|software testing" },
  { id: "hr", label: "HR", titles: ["HR Assistant", "HR Administrator", "HR Officer", "HR Advisor", "People Operations Associate", "People Coordinator", "HR Coordinator", "Talent Acquisition Coordinator",
      "HR Associate", "HR Generalist", "People Assistant", "People Administrator", "People Advisor", "People Associate", "People Operations Coordinator", "People Operations Administrator", "People Operations Specialist", "People Operations Assistant", "HR Operations Associate", "HR Operations Administrator", "HR Operations Coordinator", "Talent Coordinator", "Recruitment Coordinator", "Recruitment Administrator"], search: "HR",
    held: /^(?:hr|human resources?|people(?: operations| (?:and|&) culture)?|talent(?: acquisition)?) (?:assistant|administrator|officer|advis[eo]r|co-?ordinator|associate|generalist|executive|specialist)$/i,
    says: /\b(?:hr|human resources?|people operations|talent acquisition)\s+(?:assistant|administrator|officer|advis[eo]r|co-?ordinator|associate|generalist|specialist|roles?|jobs?|career|positions?)\b/gi,
    skills: /\b(?:cipd|hris|bamboohr|workday|payroll|onboarding|inductions?|employee (?:relations|records|engagement|queries)|absences?|annual leave|right to work checks?|employment (?:law|contracts?)|hr (?:polic(?:y|ies)|systems?|records|queries)|recruitment|grievances?|new starters?)\b/gi,
    field: "human resources?(?: management)?|hr(?:m| management)?" },
  { id: "tech-support", label: "Technical support", titles: ["Technical Support Engineer", "Support Engineer", "IT Support Engineer", "IT Support Analyst", "Service Desk Analyst",
      "Technical Support Specialist", "Technical Support Analyst", "IT Support Technician", "IT Support Specialist", "IT Support Assistant", "IT Technician", "Support Analyst", "Application Support Analyst", "Application Support Engineer", "Product Support Engineer", "Product Support Specialist", "Desktop Support Engineer", "Desktop Support Analyst", "IT Support Officer", "Service Desk Engineer", "Service Desk Technician", "Customer Support Engineer"], search: "support engineer",
    held: /^(?:(?:(?:1st|2nd|first|second)[ -]line )?(?:it|technical|desktop|applications?) support|(?:it )?(?:service|help) ?desk) (?:engineer|analyst|technician|specialist|officer|advis[eo]r)$|^(?:(?:1st|2nd|first|second)[ -]line )?support engineer$|^it technician$/i,
    says: /\b(?:it|technical|desktop|application) support\s+(?:engineer|analyst|technician|specialist|assistant|officer|roles?|jobs?|career|positions?)\b|\b(?:service|help) ?desk\s+(?:analyst|engineer|technician|roles?|jobs?)\b|\bsupport engineer\b|\bit technician\b/gi,
    skills: /\b(?:active directory|azure ad|office 365|microsoft 365|servicenow|jira|zendesk|itil|comptia|intune|vpn|password resets?|remote desktop|troubleshoot(?:ing)?|tickets?|ticketing|incidents?|windows|hardware|tcp\/ip|dns)\b/gi,
    field: "(?:it|technical) support" },
  { id: "finance", label: "Finance", titles: ["Finance Assistant", "Finance Analyst", "Accounts Assistant", "Junior Accountant", "Financial Analyst",
      "Assistant Accountant", "Finance Administrator", "Finance Associate", "Finance Officer", "Finance Operations Associate", "Finance Operations Analyst", "Accounts Administrator", "Accounts Payable Assistant", "Accounts Payable Clerk", "Accounts Payable Specialist", "Accounts Receivable Assistant", "Accounts Receivable Specialist", "Purchase Ledger Clerk", "Credit Controller", "FP&A Analyst"], search: "finance",
    held: /^(?:finance|financial|accounts|accounting|fp&a) (?:assistant|analyst|administrator|officer|associate|executive|clerk)$|^accounts (?:payable|receivable) (?:assistant|administrator|clerk|specialist|officer)$|^(?:(?:assistant|management|project|cost) )?accountant$|^bookkeeper$/i,
    says: /\b(?:finance|financial|accounts|accounting|accountancy)\s+(?:assistant|analyst|administrator|officer|associate|clerk|roles?|jobs?|career|positions?)\b|\baccountant\b/gi,
    skills: /\b(?:xero|sage|quickbooks|netsuite|aat|acca|cima|reconcil(?:iations?|ed|ing)|(?:accounts (?:payable|receivable)|(?:purchase|sales) ledger)|invoic(?:es?|ing)|vat|month[- ]end|management accounts|budget(?:s|ing)?|forecast(?:s|ing)?|variance analysis|financial (?:model(?:s|ling)?|statements?|report(?:s|ing)?|analysis)|balance sheets?|bookkeeping|cash ?flow|audits?|payroll)\b/gi,
    field: "finance|accounting|accountancy" },
  { id: "design", label: "Design", titles: ["Product Designer", "UX Designer", "UI Designer", "UX Researcher", "Graphic Designer",
      "Digital Product Designer", "User Researcher", "Visual Designer", "Digital Designer", "Web Designer", "Interaction Designer", "Brand Designer"], search: "designer",
    held: /^(?:(?:digital )?product|u[xi](?: ?(?:\/|&|and) ?u[xi])?|user experience|graphic|visual|digital|web|interaction|brand) designer$|^(?:ux|user(?: experience)?) researcher$/i,
    says: /\b(?:ux|ui|user experience|graphic|product|visual|interaction|web|digital)\s+design(?:er)?\b(?!\s+engineer)|\b(?:ux|user)\s+researcher\b/gi,
    skills: /\b(?:figma|sketch|adobe xd|wireframes?|wireframing|user research|usability test(?:s|ing)|design systems?|illustrator|photoshop|indesign|typography|user journeys?|personas|brand guidelines|mock-?ups?)\b/gi,
    field: "(?:ux|ui|user experience|graphic|interaction) design" },
  { id: "business-analyst", label: "Business analyst", titles: ["Business Analyst", "Junior Business Analyst", "Operations Analyst",
      "Technical Business Analyst", "IT Business Analyst", "Digital Business Analyst", "Business Systems Analyst", "Business Operations Analyst"], search: "business analyst",
    held: /^(?:(?:it|technical|digital) )?business (?:systems )?analyst$/i,
    says: /\bbusiness\s+analys(?:t|is)\b/gi,
    skills: /\b(?:requirements|user stories|process (?:maps?|mapping|models?|flows?)|bpmn|gap analysis|uat|user acceptance|stakeholders?|business cases?|visio|acceptance criteria)\b/gi,
    field: "business analysis" },
  { id: "customer-support", label: "Customer support", titles: ["Customer Support Specialist", "Customer Support Associate", "Customer Service Advisor", "Customer Success Associate", "Support Specialist",
      "Customer Support Representative", "Customer Support Advisor", "Customer Support Agent", "Customer Support Executive", "Customer Service Representative", "Customer Service Associate", "Customer Service Specialist", "Customer Service Agent", "Customer Service Executive", "Customer Service Administrator", "Customer Service Coordinator", "Customer Success Specialist", "Customer Success Executive", "Customer Care Advisor", "Customer Experience Associate", "Customer Experience Specialist", "Customer Experience Advisor"], search: "customer support",
    held: /^customer (?:support|success) (?:specialist|associate|advis[eo]r|representative|agent|executive|co-?ordinator)$/i,
    says: /\bcustomer (?:support|success|service|care)\s+(?:specialist|associate|advis[eo]r|representative|agent|executive|roles?|jobs?|career|positions?)\b/gi,
    skills: /\b(?:zendesk|freshdesk|intercom|salesforce|hubspot|crm|live chat|tickets?|ticketing|csat|slas?|knowledge base|help ?desk|churn|renewals?)\b/gi,
    field: "customer (?:support|success|service)", sideJob: true },
  { id: "operations", label: "Operations", titles: ["Operations Associate", "Operations Coordinator", "Operations Assistant", "Project Coordinator",
      "Operations Administrator", "Operations Executive", "Operations Specialist", "Operations Officer", "Business Operations Associate", "Project Administrator", "Project Assistant", "Project Support Officer", "Programme Coordinator", "Programme Administrator"], search: "operations",
    held: /^(?:business )?operations (?:co-?ordinator|executive|administrator|specialist|officer)$|^(?:project|programme) (?:co-?ordinator|administrator|support officer)$/i,
    says: /(?<!\b(?:it|cloud|network|security|data) )\boperations\s+(?:associate|co-?ordinator|assistant|executive|administrator|specialist|roles?|jobs?|career|positions?)\b|\b(?:project|programme)\s+(?:co-?ordinator|administrator)\b/gi,
    skills: /\b(?:suppliers?|vendors?|purchase orders?|process (?:improvements?|maps?)|project plans?|stakeholders?|sops?|asana|trello|notion|gantt|minutes|budgets?|invoices?)\b/gi,
    field: "operations", sideJob: true },
  { id: "sales", label: "Sales", titles: ["Sales Development Representative", "Business Development Representative", "Account Executive", "Sales Associate",
      "Sales Development Executive", "Sales Development Associate", "SDR", "BDR", "Sales Representative", "Sales Executive", "Inside Sales Representative", "Business Development Executive", "Business Development Associate", "SMB Account Executive", "Mid-Market Account Executive", "Commercial Account Executive", "Enterprise Account Executive"], search: "sales",
    held: /^(?:sales|business) development (?:representative|rep|executive|associate)$|^[sb]dr$|^(?:(?:smb|mid[- ]market|commercial|enterprise) )?account executive$|^inside sales (?:representative|rep)$/i,
    says: /\b(?:sales|business) development\s+(?:representative|rep|executive|associate|roles?|jobs?|career|positions?)\b|\b[sb]dr\b|\baccount executive\b|\b(?:b2b|tech|software|saas) sales\b/gi,
    skills: /\b(?:cold[- ](?:call|email)(?:s|ing|ed)?|outbound|pipeline|prospect(?:s|ing|ed)?|quotas?|salesforce|hubspot|crm|b2b|saas|demos?|lead generation|qualified leads?)\b/gi,
    field: "(?:b2b|tech|software|saas) sales", sideJob: true },
];
/** What an advert's title is compared with, for the kinds outside software. */
export const OFFICE_TITLES: readonly string[] = OFFICE.flatMap((rule) => rule.titles);

// The first eight are what the picker shows before "More kinds of jobs". They come from every side of
// the list, so that nobody who opens it thinks this place is only for engineers.
const FIRST = ["software", "ai", "data-analyst", "business-analyst", "product", "marketing", "finance", "hr"];
export const SHOWN_FIRST = FIRST.length;
const place = (id: string) => FIRST.indexOf(id) + 1 || FIRST.length + 1;
export const ROLE_CHOICES: readonly RoleChoice[] = [...RULES, ...OFFICE].sort((a, b) => place(a.id) - place(b.id))
  .map(({ id, label, titles, search }) => ({ id, label, titles, search }));
export const MAX_ROLES = 3;
const OWN = "own:";
// Words too short to be an advert's title. "PM" is not here: it can be a product or a project manager.
const SHORT = new Map([["qa", "qa"], ["hr", "hr"], ["ba", "business-analyst"], ["sdr", "sales"], ["ux", "design"], ["ui", "design"], ["ml", "ai"], ["ai", "ai"], ["it support", "tech-support"], ["dev", "software"], ["swe", "software"]]);
const clean = (value: string) => value.replace(/[,;\n\r|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
const count = (text: string, re: RegExp) => new Set((text.match(re) ?? []).map((hit) => hit.toLowerCase())).size;

/** A role typed by hand, kept beside the listed ones. "" when nothing is left of it. "QA" is the listed choice it stands for. */
export const ownRole = (typed: string): string => (clean(typed).length > 1 ? SHORT.get(clean(typed).toLowerCase()) ?? OWN + clean(typed) : "");
/** The choices, with a job typed but not yet added. */
export const withTyped = (ids: readonly string[], typed: string): string[] => {
  const id = ownRole(typed);
  return id && ids.length < MAX_ROLES && !ids.includes(id) ? [...ids, id] : [...ids];
};
export const roleLabel = (id: string): string =>
  id.startsWith(OWN) ? id.slice(OWN.length) : ROLE_CHOICES.find((role) => role.id === id)?.label ?? "";

export const roleSearch = (id: string): string =>
  id.startsWith(OWN) ? id.slice(OWN.length) : ROLE_CHOICES.find((role) => role.id === id)?.search ?? "";

/** What is saved for the feed: job titles, in the order chosen. */
export function rolesToSave(ids: readonly string[]): string[] {
  const titles = ids.slice(0, MAX_ROLES).flatMap((id) =>
    id.startsWith(OWN) ? [id.slice(OWN.length)] : ROLE_CHOICES.find((role) => role.id === id)?.titles ?? []);
  return [...new Set(titles)];
}

/** The choices behind saved titles. A title that is on no list was typed by hand. So was a title from the
 *  long lists in OFFICE when it stands alone: a ticked choice saves its whole list, and nobody can type more than three. */
export function savedChoices(preferences: unknown): string[] {
  const raw = (preferences as { targetRoles?: unknown } | null | undefined)?.targetRoles;
  const titles = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;\n]/) : [])
    .filter((title): title is string => typeof title === "string").map(clean).filter(Boolean);
  const ticked = OFFICE.filter((role) => titles.filter((title) => role.titles.includes(title)).length > MAX_ROLES);
  const ids = titles.map((title) => [...RULES, ...ticked].find((role) => role.titles.includes(title))?.id ?? ownRole(title));
  return [...new Set(ids)].filter(Boolean).slice(0, MAX_ROLES);
}

// Grades and dates around a title, never part of it.
const GRADE = /^(?:(?:senior|junior|graduate|lead|principal|staff|mid[- ]level|entry[- ]level|trainee|jr\.?|sr\.?)\s+)+/i;
const AFTER = /\s*(?:\(.*|\b(?:I{1,3}|IV)$)/;
const titleOf = (header: string) => header.split(/\s*[|,·•@]\s*|\s+[–—-]\s+|\s+at\s+/i)[0].trim().replace(AFTER, "").replace(GRADE, "").trim();
const STUDENT = /\b(?:student|graduate|graduating|undergraduate)\b/i;
const STUDENT_JOB = /\b(?:sales assistant|shop|retail|store assistant|customer (?:service|assistant)|cashier|barista|bar(?:tender| staff)|wait(?:er|ress)|waiting staff|kitchen|crew|team member|warehouse|delivery|driver|tutor|steward|intern(?:ship)?|placement|volunteer)\b/i;
const WANTS = /(?<!\bnot |n't |n’t |\bnever |\bno longer )\b(?:looking for|seeking|aspiring|aiming (?:for|to)|hoping to|(?:want|would like) to (?:work|become|be|start))\b(.*)$/i;

// Filling software jobs is not the same as doing one.
const NOT_THE_JOB = /\b(?:recruit\w*|talent acquisition|sales)\b/i;
// "2025-27" is two years. "2025-11" is one of them and a month.
const years = (line: string) => [...line.matchAll(/\b((?:19|20)\d{2})(?:\s*[-–—/]\s*(\d{2})\b(?![-/]\d))?/g)]
  .flatMap(([, from, to]) => (to && +to > 12 && +(from!.slice(0, 2) + to) >= +from! ? [+from!, +(from!.slice(0, 2) + to)] : [+from!]));
const lastYear = (header: string) => (/\b(?:present|now|current)\b/i.test(header) ? Infinity : Math.max(0, ...years(header)));

// More names for the jobs students do, and the words of the places they do them in.
const SIDE_JOB = /\b(?:sales (?:associate|advis[eo]r|executive)|customer (?:advis[eo]r|support|care)|care (?:assistant|worker)|carer|support worker|healthcare assistant|operative|picker|packer|cleaner|housekeep\w*|security (?:guard|officer)|hotel|catering|host(?:ess)?|server)\b/i;
const SHOP_FLOOR = /\b(?:shops?|stores?|retail|supermarkets?|tills?|stock(?:ed|room)?|shel(?:f|ves)|showrooms?|warehouses?|depot|parcels?|picked|packed|bars?|pubs?|restaurants?|caf[eé]s?|coffee|kitchens?|hotels?|hospitality|food|drinks?|care homes?|residents|part[- ]time|weekends?|evenings?|casual|while (?:i )?study(?:ing)?|(?:alongside|around) my)\b/i;
const DEGREE = /\b(?:b\.?(?:sc|a|ba|com|eng|tech)|ll[bm]|m\.?(?:sc|a|ba|res|eng|phil|ph)|ph\.?d|pg(?:dip|cert|ce)|hn[dc]|degree|diploma|(?:master|bachelor)['’]?s?)\b/i;
// "2025 - present" is a date. "Now studying computing" is not.
const lastStudied = (line: string) => (/(?:[-–—]|\bto)\s*(?:present|now|current|date|ongoing)\b|\bonwards?\b/i.test(line) ? Infinity : Math.max(0, ...years(line)));
const STUDY = new RegExp(DEGREE.source + "|" + STUDENT.source + String.raw`|\b(?:university|college|school)\b`, "i");
// "A role in finance" and "MSc Accounting and Finance", for each kind.
const FIELDS = OFFICE.map((rule) => ({ rule,
  wish: new RegExp(String.raw`\b(?:roles?|jobs?|career|positions?|work|placement)\s+in\s+(?:the\s+)?(?:${rule.field})\b`, "i"),
  degree: new RegExp(String.raw`${DEGREE.source}(?: ?\(?hons\)?)?(?: (?!with\b|for\b)[\w&'’-]+){0,3} (?:${rule.field})\b|\b(?:${rule.field})(?: management| degree| [bm]sc)? (?:student|graduate|undergraduate)\b`, "i"),
}));

/**
 * The kind outside software a CV points to, by two signs that agree: the title of the latest job with a
 * tool of that trade, or a degree in it while the jobs are what students do. For a student a title alone
 * is a job before or beside the degree, so the newest degree has to say the same. Undefined: no such
 * signs. Null: they are there, but `others`: words or skills point to one of the choices in RULES too.
 */
function guessOffice(text: string, top: string, jobs: readonly MasterRole[], title: string, others: boolean): string | null | undefined {
  const headers = jobs.map((job) => job.header);
  const from = Math.min(Infinity, ...years(headers[0] ?? ""));
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !/^[•*-]/.test(line) && !headers.some((header) => header.includes(line)));
  // When each study ended, 0 when the CV does not say. The dates can stand on a line of their own below it.
  const studies = lines.flatMap((line, i) => {
    if (!STUDY.test(line)) return [];
    const below = lines.slice(i + 1, i + 4), next = below.findIndex((one) => DEGREE.test(one) || sectionOf(one));
    return [{ line, end: lastStudied([line, ...below.slice(0, next < 0 ? 3 : next)].join(" ")) }];
  });
  const student = STUDENT.test(top) || studies.some(({ end }) => end >= from);
  // All studies ended before this job began. "Not said" is not that.
  const over = !student && from < Infinity && studies.every(({ end }) => end) && (studies.length > 0 || !lines.some((line) => /^(?:education|qualifications|academic)\b/i.test(line)));

  const degrees = studies.filter(({ line }) => DEGREE.test(line) || FIELDS.some(({ degree }) => degree.test(line)));
  const latest = from < Infinity ? from : Math.max(1, ...degrees.map(({ end }) => end));
  const newest = degrees.find(({ end }) => end >= latest) ?? degrees.find(({ end }) => !end) ?? degrees[0];
  const studied = student && newest ? FIELDS.find(({ rule, degree }) => !rule.sideJob && degree.test(newest.line))?.rule : undefined;

  const work = jobs.slice(0, 1).flatMap((job) => [job.header, ...job.bullets.map((bullet) => bullet.text)]).join("\n");
  const held = OFFICE.find((rule) => rule.held.test(title) && count(text, rule.skills) > 0
    && (student ? rule === studied : !rule.sideJob || (over && !SHOP_FLOOR.test(work))));
  if (held && (student || over)) return held.id;
  const found = held ?? (studied && headers.every((job) => STUDENT_JOB.test(job) || SIDE_JOB.test(job) || studied.held.test(titleOf(job))) ? studied : undefined);
  return found && (others ? null : found.id);
}

/**
 * The role this CV points to, or null when it does not say. What they say they want comes
 * first, then the title of their latest job. Skills are read only for a student or graduate
 * whose other work is plainly a student job: for anyone else, a tool on the page says
 * little about what they do.
 */
export function guessRole(cvText: string): string | null {
  const text = cvText || "";
  const top = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(1, 12).join("\n");
  const single = (ids: Iterable<string>) => { const [id, more] = new Set(ids); return id && !more ? id : null; };

  // Only what follows "looking for", and not the employer it is said about.
  let unread = false;
  const named = top.split(/\n|(?<=[.!?])\s+/).flatMap((line) => {
    const wanted = (WANTS.exec(line)?.[1] ?? "").split(/\s(?:at|with|within|for)\s/i)[0];
    const office = OFFICE.filter((rule) => !(rule.sideJob && SHOP_FLOOR.test(line)));
    const kinds: Rule[] = [...RULES, ...office].filter((rule) => count(wanted, rule.says));
    // "A software engineer role in finance" is not a finance job. "A role in finance" is.
    if (!kinds.length) kinds.push(...FIELDS.filter(({ rule, wish }) => office.includes(rule) && wish.test(wanted)).map(({ rule }) => rule));
    // "In sales" or "as a teacher" is on no list. "In Leeds" and "in a growing company" say nothing.
    unread ||= !kinds.length && /\sas\s|\sin\s+(?!(?:an?|the|my|your|our|which|order)\b)[a-z]/.test(wanted);
    // "Sales" and "talent acquisition" belong to two of the kinds, when the line names no other.
    return NOT_THE_JOB.test(line) && kinds.some((rule) => rule.id !== "sales" && rule.id !== "hr") ? [] : kinds;
  }).map((rule) => rule.id);
  if (named.length) return single(named);

  const jobs = parseMasterExperience(text);
  const headers = jobs.map((role) => role.header);
  // A CV that starts with the oldest job does not say what they do now.
  const newestFirst = headers.every((job) => lastYear(job) <= lastYear(headers[0]));
  const title = headers.length && newestFirst ? titleOf(headers[0]) : "";
  const held = RULES.filter((rule) => rule.held.test(title)).map((rule) => rule.id);
  if (held.length) return single(held);

  const ranked = RULES.map((rule) => ({ id: rule.id, score: 3 * Math.min(1, count(top, rule.says)) + Math.min(6, count(text, rule.skills)) }))
    .sort((a, b) => b.score - a.score);
  // When they want something else, the job they have is not the answer.
  const office = unread ? undefined : guessOffice(text, top, jobs, title, ranked[0].score >= 3);
  if (office !== undefined) return office;
  if (!STUDENT.test(top) || !headers.every((job) => STUDENT_JOB.test(job))) return null;
  return ranked[0].score >= 3 && ranked[0].score > ranked[1].score ? ranked[0].id : null;
}
