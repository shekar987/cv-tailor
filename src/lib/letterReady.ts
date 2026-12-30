import { mentionsRightToWork, mentionsAvailability } from "./rightToWorkText.ts";
import { splitSentences } from "./speechText.ts";

const orphan = /^(?:this|it) (?:saved|cut|reduced|improved|increased|lowered|eliminated|halved|shortened)\b/i;
const signOff = /^(?:yours (?:sincerely|faithfully|truly)|(?:kind |best |warm )?regards|sincerely|best wishes)\b/i;

// Only earlier work that survived the last edit can introduce a workplace.
// Keep the original whitespace, including the spacing in an edited letter.
const placement = /\bOn my [\w -]{0,80}(?:placement|internship|apprenticeship|secondment)(?: \([^\n()]+\))?, /gi;
export function workplaceReferences(text: string, original = "", reason?: string | null, shorten = true) {
  if (!/Also at |On my |On the same placement,/i.test(text)) return text;

  const earlier: string[] = [];
  let previous = "";
  let cursor = 0;
  let lastOpening = "";
  let signed = false;
  return text.split(/(\r?\n)/).map(line => {
    if (signOff.test(line.trim())) signed = true;
    if (signed || !line.trim() || line.trim() === reason?.trim()) return line;
    return line.split(/(?<=[.!?])(?=\s+[A-Z])/).map(part => {
      const sentence = part.trim();
      let fixed = part;
      const company = /^Also at (.{1,150}?), (?=I\b|we\b|my\b|our\b)/i.exec(sentence)?.[1];
      if (/^Also at /i.test(sentence) && !company) fixed = part.replace(/Also at /i, "At ");
      else if (company) {
        const escaped = company.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
        const named = new RegExp("(?:^|\\s|\\()" + escaped + "(?=[,.)!?;:]|$)", "i");
        if (!earlier.some(s => named.test(s))) fixed = part.replace(/Also at /i, "At ");
      }
      const full = sentence.match(placement)?.find(open => sentence.startsWith(open));
      if (full) {
        if (shorten && previous === full && /\([^)]+\), $/.test(full)) {
          fixed = part.replace(full, "On the same placement, ");
        }
        previous = lastOpening = full;
      } else if (/^On the same placement, /i.test(sentence)) {
        // An earlier sentence may have been cut or separated by another job.
        const at = original.indexOf(sentence, cursor);
        if (at >= 0) cursor = at + sentence.length;
        const source = at < 0 ? undefined : original.slice(0, at).match(placement)?.at(-1);
        const opening = source ?? lastOpening;
        if (!previous || previous !== opening) {
          fixed = part.replace(/On the same placement, /i, () => opening || "On my placement, ");
        }
        previous = lastOpening = opening;
      } else if (!/^(?:This|It|That)\b/i.test(sentence)) {
        previous = "";
      }
      if (!/^(?:Dear |I am applying for )/i.test(sentence)) earlier.push(sentence);
      return fixed;
    }).join("");
  }).join("");
}

// This pass is for generated paragraphs only. Reasons added in the editor
// go through withReason, never through the generated-text cleaner.
export function finishLetter(text: string, reason?: string | null, original = text, shorten = true) {
  let signed = false;
  const cleaned = text.split(/\r?\n/).map(line => {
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
  }).join("\n").replace(/\n{3,}/g,"\n\n").trim();
  return workplaceReferences(cleaned, original, reason, shorten);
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
