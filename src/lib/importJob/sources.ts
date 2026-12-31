// What each job board's public answer holds, read into one shape. Pure
// functions over the JSON / HTML the route fetched (tests/): no network here.

import { pinpoint } from "./pinpoint.ts";
import { MAX_JD_CHARS } from "../limits.ts";
import { boardDisplayName, postingPageUrl, type JobRef, type JobSource } from "./parse.ts";
import { dropElements, capText, decodeEntities, htmlToPlainText, tidyPlainText, unescapeHtml } from "./text.ts";
import { innerHtmlByTag, readablePageText, jobPostingFromJsonLd } from "./readable.ts";
import { formQuestions, type FormQuestion } from "../formCheck.ts";

export type ImportedJob = {
  company: string;
  companyFromAddress?: boolean;
  title: string;
  location: string;
  /** The text for the JD box: title and company on top, then the posting. */
  description: string;
  applyUrl: string;
  source: JobSource;
  /** What the application form asks, when it was asked for and the board says (lib/formCheck). */
  questions?: FormQuestion[];
};

type Raw = Record<string, unknown>;

const str = (v: unknown, max = 500): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const obj = (v: unknown): Raw | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : null);
const MAX_HTML = 200_000;

// Only an http(s) address is kept as the apply link.
function cleanLink(v: unknown): string {
  const s = str(v, 2048);
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

const oneLine = (s: string, max = 200): string => s.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The text placed in the JD box. The title and company go on top because a
 * board's description often never states them, and the pre-check reads the
 * company and role off this text. Capped at the box's own limit.
 */
export function composeJobText(job: { title: string; company: string; location: string; body: string }, max = MAX_JD_CHARS): string {
  const head = [job.title, [job.company, job.location].filter(Boolean).join(" · ")].filter(Boolean).join("\n");
  return capText([head, job.body].filter(Boolean).join("\n\n"), max);
}

function finish(ref: JobRef, parts: { title: string; company?: string; location: string; body: string; applyUrl: string }): ImportedJob | null {
  const body = tidyPlainText(parts.body);
  if (body.length < 40) return null; // nothing worth tailoring against
  const title = oneLine(parts.title);
  const named = oneLine(parts.company ?? "", 120);
  const company = named || (ref.source === "manatal" ? "" : boardDisplayName(ref.board));
  const location = oneLine(parts.location, 120);
  return {
    company,
    ...(!named && company ? { companyFromAddress: true } : {}),
    title,
    location,
    description: composeJobText({ title, company, location, body }),
    applyUrl: parts.applyUrl || postingPageUrl(ref),
    source: ref.source,
  };
}

/** Lever: description + each list (heading and items) + the closing text. */
export function fromLever(ref: JobRef, data: unknown): ImportedJob | null {
  const job = obj(data);
  if (!job) return null;
  const sections: string[] = [];
  const intro = str(job.description, MAX_HTML);
  sections.push(intro ? htmlToPlainText(intro) : str(job.descriptionPlain, MAX_HTML));
  for (const item of Array.isArray(job.lists) ? job.lists.slice(0, 20) : []) {
    const list = obj(item);
    if (!list) continue;
    const heading = oneLine(decodeEntities(str(list.text)));
    const content = htmlToPlainText(`<ul>${str(list.content, MAX_HTML)}</ul>`);
    sections.push([heading, content].filter(Boolean).join("\n"));
  }
  const closing = str(job.additional, MAX_HTML);
  sections.push(closing ? htmlToPlainText(closing) : str(job.additionalPlain, MAX_HTML));
  const categories = obj(job.categories);
  return finish(ref, {
    title: str(job.text),
    location: str(categories?.location),
    body: sections.filter((s) => s.trim()).join("\n\n"),
    applyUrl: cleanLink(job.hostedUrl) || cleanLink(job.applyUrl),
  });
}

/** What Lever calls each kind of question, in the shape lib/formCheck reads. */
/** A one-line box, and a file. Any other kind we do not know is a box for a written answer, which belongs to one employer. */
const LEVER_BOXES: Record<string, string> = { text: "input_text", "file-upload": "input_file", file: "input_file" };
const LEVER_LISTS: Record<string, string> = { "multiple-choice": "multi_value_single_select", dropdown: "multi_value_single_select", "multiple-select": "multi_value_multi_select" };

/** Lever: each block of extra questions sits on the form page as JSON, in a hidden field of its own. */
export function leverQuestions(html: string): FormQuestion[] {
  const questions: unknown[] = [];
  for (const [tag] of html.matchAll(/<input\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (!/\bname\s*=\s*["'][^"']*\[baseTemplate\]/i.test(tag)) continue;
    const value = /\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    try {
      const block = obj(JSON.parse(decodeEntities(value?.[1] ?? value?.[2] ?? "")));
      for (const item of Array.isArray(block?.fields) ? block.fields : []) {
        const field = obj(item);
        if (!field) continue;
        const list = LEVER_LISTS[str(field.type)];
        questions.push({ label: str(field.text, 2000), required: field.required === true,
          fields: [{ type: list ?? LEVER_BOXES[str(field.type)] ?? "textarea", values: list && Array.isArray(field.options) ? field.options.map((o) => ({ label: str(obj(o)?.text) })) : [] }] });
      }
    } catch { /* One block we cannot read says nothing about the others. */ }
  }
  return formQuestions(questions);
}

/** Teamtailor: each question of the employer's sits in a block of its own on the form page. Labels are read the
 *  way the extension reads them: the whole legend for choices, the box's own label for the rest. */
export function teamtailorQuestions(html: string): FormQuestion[] {
  // Qualifying questions can shut the rest of the form, so only the user's own answer for this job will do.
  const starts = [...html.matchAll(/<div\b[^>]*(?:\bdata-question-mandatory="(true|false)"|\bdata-careersite--form-target="(qualifyingAnswers)")[^>]*>/gi)];
  const end = html.search(/\bid="(?:candidate_first_name|upload_resume_field)"/);
  const shown = (part: string | undefined) => (part ?? "").replace(/<sup\b[^>]*\bdata-asterisk\b[^>]*>[^<]*<\/sup>/gi, "").replace(/<span\b[^>]*\bsr-only\b[^>]*>[^<]*<\/span>/gi, "");
  return formQuestions(starts.flatMap((start, i) => {
    // Shown only after a certain answer. Out of its place, "Please specify" means nothing: the open form asks it.
    if (/\bdata-question-show-if/i.test(start[0])) return [];
    const stop = starts[i + 1]?.index ?? (end > start.index ? end : start.index + 20_000);
    const block = html.slice(start.index, stop);
    const label = shown(/<legend\b[^>]*>([\s\S]*?)<\/legend>/i.exec(block)?.[1] ?? /<label\b[^>]*>([\s\S]*?)<\/label>/i.exec(block)?.[1]);
    const many = /data-forms--inputs--choice-multiple-value="true"/i.test(block);
    const list = many || /\btype="radio"/i.test(block);
    const names = [...block.matchAll(/\bdata-label-value="([^"]*)"/gi)].map((m) => m[1]);
    const options = names.length ? names : [...block.matchAll(/<label\b[^>]*\bfor="boolean-[^"]*"[^>]*>([^<]*)<\/label>/gi)].map((m) => m[1]);
    const type = list ? (many ? "multi_value_multi_select" : "multi_value_single_select")
      : /<textarea\b/i.test(block) ? "textarea" : /<input\b[^>]*\btype="(?:text|number)"/i.test(block) ? "input_text" : null;
    return type ? [{ label, required: start[1] !== "false", ...(start[2] ? { own: true } : {}), fields: [{ type, values: list ? [...new Set(options)].map((name) => ({ label: name })) : [] }] }] : [];
  }));
}

/** Ashby: the board's job list, the posting found by its id. */
export function fromAshby(ref: JobRef, data: unknown): ImportedJob | null {
  const board = obj(data);
  const jobs = Array.isArray(board?.jobs) ? board.jobs : [];
  const job = jobs.map(obj).find((j) => j && str(j.id).toLowerCase() === ref.id);
  if (!job) return null;
  const html = str(job.descriptionHtml, MAX_HTML);
  return finish(ref, {
    title: str(job.title),
    location: str(job.location),
    body: html ? htmlToPlainText(html) : str(job.descriptionPlain, MAX_HTML),
    applyUrl: cleanLink(job.jobUrl) || cleanLink(job.applyUrl),
  });
}

/** Greenhouse: `content` is entity-escaped HTML — unescaped, then stripped. */
export function fromGreenhouse(ref: JobRef, data: unknown): ImportedJob | null {
  const job = obj(data);
  if (!job) return null;
  const posting = finish(ref, {
    title: decodeEntities(str(job.title)),
    company: decodeEntities(str(job.company_name)),
    location: decodeEntities(str(obj(job.location)?.name)),
    body: htmlToPlainText(unescapeHtml(str(job.content, MAX_HTML))),
    applyUrl: cleanLink(job.absolute_url),
  });
  // `questions` only: the compliance and demographic lists beside it are never read.
  const questions = formQuestions(job.questions);
  return posting && questions.length ? { ...posting, questions } : posting;
}

/**
 * The inner HTML of the first element whose class list holds `className`,
 * nested elements of the same tag balanced. "" when there is none.
 */
export function innerHtmlByClass(html: string, className: string): string {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const open = new RegExp(`<([a-zA-Z][a-zA-Z0-9]*)\\b[^<>]*\\bclass\\s*=\\s*["'][^"']*(?<![\\w-])${escaped}(?![\\w-])[^"']*["'][^<>]*>`, "i").exec(html);
  if (!open) return "";
  const tag = open[1].toLowerCase();
  const start = open.index + open[0].length;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = start;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index);
  }
  return html.slice(start);
}

const textOf = (html: string): string => oneLine(htmlToPlainText(html));

/** LinkedIn's public (guest) job page fragment. */
export function fromLinkedIn(ref: JobRef, html: unknown): ImportedJob | null {
  if (typeof html !== "string" || !html) return null;
  const page = html.slice(0, 2_000_000);
  const description = innerHtmlByClass(page, "show-more-less-html__markup");
  if (!description) return null;
  return finish(ref, {
    title: textOf(innerHtmlByClass(page, "top-card-layout__title")),
    company: textOf(innerHtmlByClass(page, "topcard__org-name-link")),
    location: textOf(innerHtmlByClass(page, "topcard__flavor--bullet")),
    body: htmlToPlainText(description),
    applyUrl: postingPageUrl(ref),
  });
}

const placeOf = (...parts: unknown[]): string => [...new Set(parts.map((p) => str(p)).filter(Boolean))].join(", ");

/** Workable (api/v2 accounts/<account>/jobs/<code>): description, requirements and benefits, each HTML. */
export function fromWorkable(ref: JobRef, data: unknown): ImportedJob | null {
  const job = obj(data);
  if (!job) return null;
  const sections = [
    htmlToPlainText(str(job.description, MAX_HTML)),
    str(job.requirements, MAX_HTML) ? `Requirements\n${htmlToPlainText(str(job.requirements, MAX_HTML))}` : "",
    str(job.benefits, MAX_HTML) ? `Benefits\n${htmlToPlainText(str(job.benefits, MAX_HTML))}` : "",
  ];
  const loc = obj(job.location);
  const remote = job.remote === true ? "Remote" : "";
  return finish(ref, {
    title: str(job.title),
    location: placeOf(loc?.city, loc?.region, loc?.country) || remote,
    body: sections.filter((s) => s.trim()).join("\n\n"),
    applyUrl: postingPageUrl(ref),
  });
}

/** SmartRecruiters (v1 companies/<company>/postings/<id>): the job ad's sections, each a title and HTML text. */
export function fromSmartRecruiters(ref: JobRef, data: unknown): ImportedJob | null {
  const job = obj(data);
  if (!job) return null;
  const sections = obj(obj(job.jobAd)?.sections);
  const order = ["companyDescription", "jobDescription", "qualifications", "additionalInformation"];
  const body = order
    .map((k) => obj(sections?.[k]))
    .filter((s): s is Raw => !!s)
    .map((s) => {
      const text = htmlToPlainText(str(s.text, MAX_HTML));
      const heading = oneLine(decodeEntities(str(s.title)));
      return text ? [heading, text].filter(Boolean).join("\n") : "";
    })
    .filter(Boolean)
    .join("\n\n");
  const loc = obj(job.location);
  return finish(ref, {
    title: decodeEntities(str(job.name)),
    company: decodeEntities(str(obj(job.company)?.name)),
    location: str(loc?.fullLocation) || placeOf(loc?.city, loc?.region, loc?.country),
    body,
    applyUrl: cleanLink(job.postingUrl) || cleanLink(job.applyUrl),
  });
}

/** BambooHR (<company>.bamboohr.com/careers/<id>/detail): result.jobOpening. */
export function fromBambooHr(ref: JobRef, data: unknown): ImportedJob | null {
  const job = obj(obj(obj(data)?.result)?.jobOpening);
  if (!job) return null;
  const loc = obj(job.location);
  // BambooHR's own level field ("Mid-level"), kept in the text the pre-check
  // reads (lib/seniority reads "Minimum experience: …"; 5 Nov, Unifeye).
  const level = str(job.minimumExperience).trim();
  return finish(ref, {
    title: decodeEntities(str(job.jobOpeningName)),
    location: placeOf(loc?.city, loc?.state, loc?.addressCountry),
    body: `${level && level.length <= 40 ? `Minimum experience: ${decodeEntities(level)}\n\n` : ""}${htmlToPlainText(str(job.description, MAX_HTML))}`,
    applyUrl: cleanLink(job.jobOpeningShareUrl),
  });
}

/**
 * Gem (api.gem.com/job_board/v0/<board>/job_posts/<id>, Chunk 23): Greenhouse's shape,
 * `content` as plain (unescaped) HTML, `content_plain` beside it. No company field: the
 * board names the company.
 */
export function fromGem(ref: JobRef, data: unknown): ImportedJob | null {
  const job = obj(data);
  if (!job) return null;
  const html = str(job.content, MAX_HTML);
  const place = decodeEntities(str(obj(job.location)?.name));
  const remote = str(job.location_type) === "remote" && !/remote/i.test(place) ? "Remote" : "";
  return finish(ref, {
    title: decodeEntities(str(job.title)),
    location: [place, remote].filter(Boolean).join(" · "),
    body: html ? htmlToPlainText(unescapeHtml(html)) : str(job.content_plain, MAX_HTML),
    applyUrl: cleanLink(job.absolute_url),
  });
}

/** Teamtailor (<company>.teamtailor.com/jobs/<id>, Chunk 23): the page's JobPosting block. */
export function fromTeamtailor(ref: JobRef, html: unknown): ImportedJob | null {
  if (typeof html !== "string" || !html) return null;
  const posting = jobPostingFromJsonLd(html);
  if (!posting) return null;
  return finish(ref, {
    title: posting.title,
    company: posting.company,
    location: posting.location,
    body: posting.body,
    applyUrl: postingPageUrl(ref),
  });
}

// Keep editor blocks in page order. A hidden notice can sit beside the
// live advert. Skip its whole subtree, including nested status messages.
function manatalSections(html: string) {
  const source = dropElements(html, ["head","script","style","template","noscript","svg"], {markup:true});
  const outside: string[] = [], sections: string[] = [];
  let start = 0, tag = "", depth = 0, editor = false;
  for (const match of source.matchAll(/<(\/?)([a-z][a-z0-9-]*)\b[^<>]*>/gi)) {
    const [raw, closing, name] = match;
    const at = match.index;
    if (depth) {
      if (name.toLowerCase() !== tag) continue;
      depth += closing ? -1 : 1;
      if (!depth) {
        if (editor) sections.push(source.slice(start, at));
        start = at + raw.length;
      }
      continue;
    }
    if (closing || /^(?:br|hr|img|input|source|link|meta|wbr|area|base|col|embed|param|track)$/i.test(name) || raw.endsWith("/>")) continue;
    const classes = /\sclass\s*=\s*["']([^"']*)["']/i.exec(raw)?.[1].split(/\s+/) ?? [];
    const hidden = /\shidden(?=[\s=>])|\saria-hidden\s*=\s*["']?true\b|display\s*:\s*none\b|visibility\s*:\s*hidden\b/i.test(raw)
      || classes.some(c => ["hidden","d-none","invisible"].includes(c));
    editor = !hidden && classes.includes("redactor-styles");
    if (!hidden && !editor) continue;
    outside.push(source.slice(start,at));
    tag = name.toLowerCase();
    depth = 1;
    start = at + raw.length;
  }
  if (!depth) outside.push(source.slice(start));
  return { outside: htmlToPlainText(outside.join("<br>")), body: htmlToPlainText(sections.join("<br>")) };
}

export function closedManatal(html: string, readable: boolean) {
  const { outside } = manatalSections(html);
  const notice = /^(?:(?:sorry|unfortunately)[,!]? )?(?:(?:(?:this|the) )?(?:job|position|vacancy|posting|role) (?:is |has been )?(?:now )?(?:closed|filled|no longer (?:available|open|accepting applications))|(?:we are )?no longer accepting applications)(?: to applicants)?[.!]?$/i;
  if (outside.split("\n").some(line => notice.test(line.trim()))) return true;
  if (readable || /\bapply\b/i.test(outside)) return false;
  return /\b(?:job|position|vacancy|posting|role) (?:is |has been )?(?:now )?(?:closed|filled|no longer (?:available|open|accepting applications))\b|\bno longer accepting applications\b/i.test(outside);
}

function fromManatal(ref: JobRef, html: string) {
  const applyUrl = postingPageUrl(ref);
  const structured = jobPostingFromJsonLd(html, applyUrl);
  const text = structured ?? readablePageText(html);
  const title = structured?.title || htmlToPlainText(innerHtmlByTag(html,"h1")) || text?.title || "";
  const blocks = manatalSections(html).body;
  const body = structured?.body.includes(blocks) ? structured.body : blocks || text?.body || "";
  const named = structured?.company || htmlToPlainText(innerHtmlByTag(html,"title")).match(/ - ([^|]+) \| Career Page/i)?.[1] || "";
  const company = /\b(?:our clients?|on behalf of a client)\b/i.test(body) || /^(?:manatal|careers? page)$/i.test(named) ? "" : named;
  return finish(ref,{title,body,company,location:text?.location || "",applyUrl});
}

/** The extractor for a source: JSON for the boards, HTML for LinkedIn and Teamtailor. */
export function extractJob(ref: JobRef, body: string): ImportedJob | null {
  if (ref.source === "manatal") return fromManatal(ref, body);
  if (ref.source === "linkedin") return fromLinkedIn(ref, body);
  if (ref.source === "teamtailor") return fromTeamtailor(ref, body);
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  switch (ref.source) {
    case "lever":
      return fromLever(ref, data);
    case "ashby":
      return fromAshby(ref, data);
    case "greenhouse":
      return fromGreenhouse(ref, data);
    case "workable":
      return fromWorkable(ref, data);
    case "smartrecruiters":
      return fromSmartRecruiters(ref, data);
    case "bamboohr":
      return fromBambooHr(ref, data);
    case "pinpoint": {
      const applyUrl = postingPageUrl(ref);
      try {
        const rows = pinpoint(data,new URL(applyUrl).origin).filter(row=>row.url===applyUrl);
        if (rows.length !== 1) return null;
        const {title,location,description} = rows[0];
        return finish(ref,{title,location,body:description,applyUrl});
      } catch { return null; }
    }
    case "gem":
      return fromGem(ref, data);
  }
}
