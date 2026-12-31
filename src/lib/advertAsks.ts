import { BULLET } from "./cvLines.ts";
import { letterIsComplete } from "./letterReady.ts";

export type AdvertAsk = { quote: string; state: "ready" | "yours" };
const order = /^(?:(?:when applying|to apply|in your application|along with your (?:cv|resume)),?\s+)?(?:please\s+)?(?:include|share|send|attach|submit|indicate|tell us|answer|apply with)\b/i;
const unrelated = /\b(?:portfolio of (?:client|account|customer)|(?:using|via|through) (?:the |this )?link|links? with (?:the |your )?team)/i;
const optional = /\b(?:optional|if you (?:like|wish|want)|if (?:available|applicable)|opt out|agencies|do not|don't|feel free|with (?:colleagues|your team))\b/i;
const object = /\b(?:links?|portfolio|github(?! actions)|cover(?:ing)? letter|(?:one|an|two|your) examples?|short (?:text|statement|paragraph|note|description|explanation)|salary|start date|notice period|preferred working schedule|tell us (?:about|why|how|what|when)|answer (?:this|the following) question)\b/i;

// A link cannot settle an accompanying question. Only recognise simple,
// single requests for which the documents themselves provide the evidence.
export function readyLabel(quote: string, cv: string, letter: string): string | null {
  const request = quote.replace(order, "").trim().replace(/^(?:us )?(?:(?:your|a) (?:cv|resume) and )?/i, "");
  if (/^(?:a |your )?cover(?:ing)? letter[.!]?$/i.test(request) && letterIsComplete(letter))
    return "Cover letter ready";
  const link = /^(?:(?:your|a) )?(?:link to (?:your )?)?(?:online )?(github|portfolio)(?: profile)?(?: link| url)?[.!]?$/i.exec(request);
  if (!link) return null;
  const github = link[1].toLowerCase() === "github";
  const proof = github ? /(?:^|[\s:(])(?:https?:\/\/)?(?:www\.)?github\.com\/[\w-]+/i
    : /\bportfolio[ \t:|]+(?:https?:\/\/|www\.)[\w-]+\.[a-z]+/i;
  const label = github ? "GitHub link" : "portfolio link";
  if (proof.test(cv)) return "In your CV already: " + label;
  if (proof.test(letter)) return "In your letter already: " + label;
  return null;
}

export function advertAsks(jd: string, cv: string, letter: string): AdvertAsk[] {
  const items: AdvertAsk[] = [];
  let questions = false;
  for (const line of jd.split(/\r?\n/)) {
    const text = line.trim().replace(BULLET, "");
    const listed = questions && text.endsWith("?") && /^(?:why|what|where|when|how|which|who|can|do|did|have|are|would|is|describe|tell us)\b/i.test(text);
    questions = false;
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      if (optional.test(sentence) || unrelated.test(sentence)) continue;
      if (order.test(sentence) && /\b(?:tell us|answer(?: the following| these)?(?: questions?)?):$/i.test(sentence)) {
        questions = true;
        continue;
      }
      if (!listed && !(order.test(sentence) && object.test(sentence))) continue;
      const quote = sentence.slice(0,160);
      if (items.some(item => item.quote === quote)) continue;
      const ready = quote === sentence && readyLabel(quote, cv, letter);
      items.push({quote, state:ready ? "ready" : "yours"});
      if (items.length === 4) return items;
    }
    if (listed) questions = true;
  }
  return items;
}
