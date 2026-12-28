import { splitSentences } from "./speechText.ts";

export function letterIsComplete(text?: string | null): boolean {
  let count = 0;
  for (const line of (text ?? "").split(/\r?\n/).map(s => s.trim())) {
    if (/^(?:yours (?:sincerely|faithfully|truly)|(?:kind |best |warm )?regards|sincerely|best wishes)\b/i.test(line)) break;
    if (/^(?:dear\b|hello\b|hi\b|to whom it may concern|re:|\d{1,2}[ /.-]\w+[ /.-]\d{2,4}$)/i.test(line)) continue;
    count += splitSentences(line).filter(s => /[.!?]["”']?$/.test(s)).length;
  }
  return count >= 3;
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
