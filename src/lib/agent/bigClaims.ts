// The claims an interviewer asks about first: how many years, how many of something, and who
// led it. One click can send a CV unseen, so each of these must stand in the main CV (JH-112).
import { numberWordsToDigits } from "../claims.ts";

const WORDS: Record<string, number> = { five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
/** Figures as a reader sees them: 1,000 is 1000, 30% is 30, fifty is 50. Small words ("two workers") are ordinary English. */
export function figuresIn(text: string): Set<string> {
  const digits = (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, ""))));
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((word) => (Object.hasOwn(WORDS, word) ? [String(WORDS[word])] : []));
  return new Set([...digits, ...words]);
}

const IN_CHARGE = [/\b(?:led|lead(?:s|ing)?|leader(?:ship)?|headed|spearheaded)\b/i, /\b(?:managed|managing|manager)\b/i, /\b(?:mentor\w*|coach\w*|supervis\w*)\b/i, /\bdirected\b/i];
/** A figure, or being in charge, that the source does not say. */
export function strayClaim(line: string, source: string): boolean {
  const known = figuresIn(source);
  return [...figuresIn(line)].some((n) => !known.has(n)) || IN_CHARGE.some((said) => said.test(line) && !said.test(source));
}
export const inCharge = (line: string, source: string) => IN_CHARGE.some((said) => said.test(line) && !said.test(source));

const yearsIn = (text: string) => [...numberWordsToDigits(text).matchAll(/\b(\d{1,2})(?:\.\d+)?\s*\+?\s*(?:years?|yrs?)\b/gi)].map((m) => Number(m[1]));
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** Months worked, from the dates in the job headers. Two jobs at once count once. */
export function monthsWorked(headers: readonly string[], now: Date): number {
  const worked = new Set<number>();
  for (const header of headers) {
    const points = [...header.matchAll(/(?:\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?\b((?:19|20)\d{2})\b|\b(present|now|current|today)\b/gi)]
      .map((m) => ({ month: m[1] ? MONTHS.indexOf(m[1].toLowerCase()) : null, year: m[3] ? null : Number(m[2]) }));
    if (points.length < 2) continue;
    const at = (point: typeof points[number]) => point.year === null ? now.getFullYear() * 12 + now.getMonth() : point.year * 12 + (point.month ?? 0);
    const from = at(points[0]), to = at(points[1]);
    for (let month = from; month < Math.min(to + (points[1].month === null && points[1].year !== null ? 0 : 1), from + 600); month++) worked.add(month);
  }
  return worked.size;
}
/** Years of experience that neither the main CV nor its job dates show, or null. */
export function wrongYears(sentence: string, master: string, headers: readonly string[], now = new Date()): number | null {
  const stated = new Set(yearsIn(master));
  const shown = (monthsWorked(headers, now) + 2) / 12;
  return yearsIn(sentence).find((n) => !stated.has(n) && n > shown) ?? null;
}
