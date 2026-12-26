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
