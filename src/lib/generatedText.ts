// Only user-authored evidence can support a generated availability claim.
// A claim is about the person ("I am available immediately"), never about their work
// ("made data immediately available to 40 users").
const ROLE = "engineer|developer|graduate|candidate|analyst|scientist|designer|manager|nurse|teacher|accountant|consultant|assistant|administrator|professional|student|specialist";
const LEFT = `(?<=(?:^|[.,;:|!?(\\u2013\\u2022*-]|\\b(?:am|I['\\u2019]m|and|but|also|currently|now|${ROLE}))\\s*)`;
const WORK = "\\s+(?:for (?:a |an )?(?:(?:full|part)[ -]time )?(?:employment|work|roles?|positions?|opportunities)|to (?:start|join|begin)(?: work)?)\\b";
const WORDS = "\\b(?:available[ \\t]+immediately|immediately[ \\t]+available)\\b";
const NOT_WORK = "(?!\\s+(?:to\\s+(?!start\\b|join\\b|begin\\b|work\\b|interview\\b)|after\\b|via\\b|through\\b|across\\b))";
const CLAIM = `(?:${LEFT}${WORDS}${NOT_WORK}|${WORDS}(?=${WORK}))`;
const immediate = new RegExp(CLAIM, "i");
const clause = new RegExp(`(?:\\b(?:I am|I['\\u2019]m|am)\\s+)?${CLAIM}(?:${WORK})?`, "i");

function cleanSentence(sentence: string): string {
  const match = clause.exec(sentence);
  if (!match) return sentence;
  const before = sentence.slice(0, match.index).replace(/\s+(?:as|because)\s+$/i, "");
  const after = sentence.slice(match.index + match[0].length);
  const left = before.trimEnd().replace(/(?:[,;:|\u2014]\s*)?(?:\b(?:and|but|also)\s*)?$/i, "").trimEnd();
  const right = after.replace(/^\s*[,;:|\u2014]?\s*(?:(?:and|but|also)\s+)?/i, "");
  if (!left || /^[-*\u2022]$/.test(left)) {
    if (!right || /^[.!?]+$/.test(right) || /^(?:ready to start|for (?:hybrid |remote |on-site )?(?:roles?|work|positions?)(?: in [\p{L} -]+)?|for this role|to start work)[.!?]?$/iu.test(right)) return "";
    let subject = "";
    if (/^I\b/i.test(match[0])) {
      if (/^(?:have|can|would|will|bring|offer|look|work|build|am|want|welcome)\b/i.test(right)) subject = "I ";
      if (/^(?:keen|excited|interested|eager|based|open|happy)\b/i.test(right)) subject = "I am ";
    }
    const rest = subject || /^[-*\u2022]$/.test(left) ? right : right[0].toUpperCase() + right.slice(1);
    return cleanSentence((left ? left + " " : "") + subject + rest);
  }
  if (!right || /^[.!?]+$/.test(right)) return left + right;
  return cleanSentence(left + (/^\s*and\b/i.test(after) ? " and " : ", ") + right);
}

type Part = "prose" | "headline" | "experience";

// Date ranges stay together even if the model used the wrong dash.
export function formatGeneratedDashes(text: string, part: Part = "prose"): string {
  if (!text.includes("\u2014")) return text;
  const lines = text.split("\n");
  return lines.map((raw, i) => {
    // A dash at either end of a line joins nothing: drop it.
    const line = raw.replace(/^(\s*(?:[-*\u2022]\s+)?)\u2014\s*/, "$1").replace(/\s*\u2014\s*(?=[.!?]?\s*$)/, "");
    const title = part === "headline" || (part === "experience" && !/^\s*[-*\u2022]/.test(line)
      && (line.includes("|") || /\b(?:19|20)\d{2}\b/.test(line) || /^\s*[-*\u2022]|\b(?:19|20)\d{2}\b/.test(lines[i + 1] ?? "")));
    return line.replace(/(\b(?:19|20)\d{2})\s*\u2014\s*(?=(?:19|20)\d{2}\b|present\b|[a-z]{3,9} (?:19|20)\d{2}\b)/gi, "$1 \u2013 ")
      .replace(/(\b(?:0?[1-9]|1[0-2])\/(?:19|20)?\d{2})\s*\u2014\s*(?=(?:0?[1-9]|1[0-2])\/(?:19|20)?\d{2}\b|present\b)/gi, "$1 \u2013 ")
      .replace(/[ \t]*\u2014[ \t]*/g, title ? " | " : ", ");
  }).join("\n");
}

export function generatedText(text: string, evidence: string, part: Part = "prose"): string {
  text = formatGeneratedDashes(text, part);
  if (!immediate.test(text) || immediate.test(evidence)) return text;
  return text.split("\n").map(line => {
    if (!immediate.test(line)) return line;
    return line.split(/(?<=[.!?])\s+/).map(cleanSentence).filter(Boolean).join(" ");
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function generatedProjects(projects: Record<string, string[]>, evidence: string) {
  return Object.fromEntries(Object.entries(projects).map(([id, bullets]) =>
    [id, bullets.map(b => generatedText(b, evidence)).filter(Boolean)]));
}
