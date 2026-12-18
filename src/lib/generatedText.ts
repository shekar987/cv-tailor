// Only user-authored evidence can support a generated availability claim.
const immediate = /\b(?:available[ \t]+immediately|immediately[ \t]+available)\b/i;
const clause = /(?:\b(?:I am|I['\u2019]m|am|is|are)\s+)?\b(?:available[ \t]+immediately|immediately[ \t]+available)\b(?:\s+(?:for (?:a |an )?(?:(?:full|part)[ -]time )?(?:employment|work|roles?|positions?|opportunities)|to (?:start|join|begin)(?: work)?))?/i;

function cleanSentence(sentence: string): string {
  const match = clause.exec(sentence);
  if (!match) return sentence;
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  const left = before.trimEnd().replace(/(?:[,;:|\u2014]\s*)?(?:\b(?:and|but|also)\s*)?$/i, "").trimEnd();
  const right = after.replace(/^\s*[,;:|\u2014]?\s*(?:(?:and|but|also)\s+)?/i, "");
  if (!left || /^[-*\u2022]$/.test(left)) {
    if (!right || /^[.!?]+$/.test(right) || /^(?:ready to start|for this role|to start work)[.!?]?$/i.test(right)) return "";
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

export function generatedText(text: string, evidence: string): string {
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
