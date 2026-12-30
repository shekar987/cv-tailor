import { mentionsRightToWork, mentionsAvailability } from "./rightToWorkText.ts";
import { splitSentences } from "./speechText.ts";

const orphan = /^(?:this|it) (?:saved|cut|reduced|improved|increased|lowered|eliminated|halved|shortened)\b/i;
const signOff = /^(?:yours (?:sincerely|faithfully|truly)|(?:kind |best |warm )?regards|sincerely|best wishes)\b/i;

/** "Also at X" needs X earlier in the letter. When that sentence was cut, it becomes "At X".
 *  Only for text we wrote: what the user typed is never changed. */
export function workplaceReferences(text: string) {
  return text.replace(/(^|[\n.!?]\s*)Also at ([A-Z0-9][^\n]{0,150}?), (?=I |we |my |our )/g, (all, start: string, name: string, at: number) => {
    // Not the employer the letter is written to: "Dear Oak team" and "the role at Oak".
    const before = text.slice(0, at + start.length).replace(/^(?:Dear |I am applying for )[^\n]*?(?:,$|\.(?= |$))/gm, "");
    for (let i = before.indexOf(name); i !== -1; i = before.indexOf(name, i + 1))
      if (!/[\w]/.test(before[i - 1] ?? "") && /^(?:$|['’]s\b|[^\w\s]|\s(?![A-Z&(]))/.test(before.slice(i + name.length))) return all;
    return start + "At " + name + ", ";
  });
}

// This pass is for generated paragraphs only. Reasons added in the editor
// go through withReason, never through the generated-text cleaner.
export function finishLetter(text: string, reason?: string | null) {
  let signed = false;
  return workplaceReferences(text.split(/\r?\n/).map(line => {
    const paragraph = line.trim();
    if (signOff.test(paragraph)) signed = true;
    if (signed || !paragraph || paragraph === reason?.trim()) return line;
    let body = paragraph;
    if (orphan.test(body)) {
      const parts = splitSentences(body);
      while (parts.length && orphan.test(parts[0])) parts.shift();
      body = parts.join(" ");
    }
    // Keep mixed-case names and domains such as iSAM and monday.com.
    return body.replace(/^[a-z](?=[a-z]*(?:[ ,:;!?]|$))/, first=>first.toUpperCase());
  }).join("\n").replace(/\n{3,}/g,"\n\n").trim());
}

// Exclude the frame, not unfamiliar ways of describing work. A duration
// followed by an action ("..., where I ...") is more than a bare duration.
const opening = /^I am applying for\b/i;
const closing = /^(?:I would be glad to talk any of this through|I would welcome the opportunity to discuss my application further|I look forward to hearing from you|thank you\b|thanks\b)/i;
const years = /^I (?:have|have got) (?:over |more than |nearly |about )?(?:\d+(?:\.\d+)?\+?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty) years?\b/i;

function isFrame(sentence: string) {
  if (opening.test(sentence) || closing.test(sentence)) return true;
  if (years.test(sentence) && !/[,;:]\s*(?:where |when |during which )?(?:I|we|my)\b|\bwhere (?:I|we)\b/i.test(sentence)) return true;
  return mentionsRightToWork(sentence) || mentionsAvailability(sentence) ||
    /^I (?:can|may|am able to) work in (?:the )?(?:UK|United Kingdom)\b/i.test(sentence);
}

export function letterIsComplete(text?: string | null, reason?: string | null): boolean {
  let count = 0;
  let work = false;
  for (const line of finishLetter(text ?? "", reason).split("\n").map(s => s.trim())) {
    if (signOff.test(line)) break;
    if (/^(?:dear\b|hello\b|hi\b|to whom it may concern|re:|\d{1,2}[ /.-]\w+[ /.-]\d{2,4}$)/i.test(line)) continue;
    for (const sentence of splitSentences(line)) {
      if (!/[.!?]["”']?$/.test(sentence)) continue;
      count++;
      if (line !== reason?.trim() && !isFrame(sentence)) work = true;
    }
  }
  return count >= 3 && work;
}

const DEAR = /^\s*(?:dear|hello|hi|to whom)\b/i;
/**
 * The letter with the applicant's own reason for wanting this job, word for word, as a
 * paragraph after the opening. A second reason takes the first one's place.
 */
export function withReason(letter: string, reason: string, earlier = ""): string {
  const said = reason.replace(/\s+/g, " ").trim();
  const own = said && !/[.!?]$/.test(said) ? `${said}.` : said;
  // Read back from the page, every paragraph is one line with no blank line between.
  const text = letter.replace(/\r/g, "").trim();
  const paragraphs = text.split(/\n{2,}/.test(text) ? /\n{2,}/ : /\n/).map((p) => p.trim()).filter((p) => p && p !== earlier);
  if (!own) return paragraphs.join("\n\n");
  const dear = paragraphs.findIndex((p) => DEAR.test(p));
  // "Dear team," and the opening may share a paragraph when the user has edited the letter.
  const after = dear === -1 ? 0 : paragraphs[dear].split("\n").length > 1 ? dear : Math.min(dear + 1, paragraphs.length - 1);
  paragraphs.splice(after + 1, 0, own);
  return paragraphs.join("\n\n");
}
