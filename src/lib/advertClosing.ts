import { dayKey, DEFAULT_TIMEZONE, isDayKey } from "./planTime.ts";

// An advert may have been posted months ago. Do not resolve relative dates
// against the day it happens to be read, or assume a missing year.
const CUE = /\b(?:closing date(?: for (?:the )?(?:applications?|post|role))?|(?:applications?|submission) deadline|deadline for applications|applications? (?:will )?(?:close[sd]?|shut|must be (?:received|submitted) by|are due|(?:are )?(?:open|accepted) until)|(?:advert|vacancy|role|post|position) (?:will )?closes?|apply (?:by|before|no later than)|submit (?:your |an )?application (?:by|before))\b|^deadline *:|^closes?\b/i;
const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const NAMED = new RegExp(`^(?:${DAY} (?:of )?(${MONTH})|(${MONTH}) ${DAY})\\b(?:,? (\\d{4})\\b)?`, "i");
const PREFIX = /^[: ,–-]*(?:is |will be )?(?:by |at |on |before )?(?:(?:\d{1,2}(?:[.:]\d{2})? ?(?:am|pm)|\d{1,2}[:.]\d{2}|noon|midnight)(?: (?:GMT|BST|UK time))?[, ]+(?:on )?)?(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? )?(?:the )?/i;

function readDate(text: string) {
  const iso = /^\d{4}-\d{2}-\d{2}\b/.exec(text);
  if (iso) return isDayKey(iso[0]) ? iso[0] : null;
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(text);
  const named = NAMED.exec(text);
  if (!numeric && !named) return null;
  const day = Number(numeric?.[1] ?? named?.[1] ?? named?.[4]);
  const month = numeric ? Number(numeric[2]) : MONTHS.indexOf((named![2] || named![3]).slice(0,3).toLowerCase()) + 1;
  const year = numeric?.[3] ?? named?.[5];
  const suffix = "-" + String(month).padStart(2,"0") + "-" + String(day).padStart(2,"0");
  // A leap year validates the month and day alone. Only a written year can establish expiry.
  if (!isDayKey((year ?? "2000") + suffix)) return null;
  return year ? year + suffix : "";
}

export function advertClosing(text: string, now: number) {
  const lines = text.split(/\r?\n|(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  for (const [i, line] of lines.entries()) {
    let quote = line.replace(/^[•*·–-]+\s*/, "");
    const cue = CUE.exec(quote);
    if (!cue || /\b(?:no|not|without) (?:a )?$/i.test(quote.slice(0, cue.index))) continue;
    let tail = quote.slice(cue.index + cue[0].length).trim();
    if ((!tail || tail === ":") && lines[i + 1]) {
      tail = lines[i + 1];
      quote += "\n" + tail;
    }
    const date = readDate(tail.slice(0,140).replace(/\s+/g, " ").replace(PREFIX, ""));
    if (date !== null) return { quote, passed: !!date && date < dayKey(now, DEFAULT_TIMEZONE) };
  }
  return null;
}
