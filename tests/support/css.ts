// A small reader of our own stylesheets, for tests that hold a rule over all of them. Comments go, "@media" and
// "@supports" stay with the rule as its place, and every rule keeps its file and line.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Rule = { selectors: string[]; set: Record<string, string>; media: string; where: string };

const app = fileURLToPath(new URL("../../src/app/", import.meta.url));
export const stylesheets = () => (readdirSync(app, { recursive: true }) as string[]).filter((name) => name.endsWith(".css")).map((name) => name.replaceAll("\\", "/")).sort();

/** Splits at a sign, but not inside brackets: "a, :is(b, c)" is two selectors. */
export function split(text: string, sign: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")") depth--;
    if (i === text.length || (text[i] === sign && !depth)) { out.push(text.slice(from, i).trim()); from = i + 1; }
  }
  return out.filter(Boolean);
}

/** Every rule of a file under src/app, in order. */
export function rulesOf(name: string): Rule[] {
  // Same length, so that a place in the text is still a place in the file.
  const css = readFileSync(join(app, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const rules: Rule[] = [];
  const read = (from: number, to: number, media: string) => {
    for (let i = from; i < to;) {
      const open = css.indexOf("{", i), end = css.indexOf(";", i);
      if (open === -1 || open >= to) return;
      if (end !== -1 && end < open) { i = end + 1; continue; } // "@import ...;"
      let depth = 1, close = open + 1;
      while (depth) { if (css[close] === "{") depth++; if (css[close] === "}") depth--; close++; }
      const head = css.slice(i, open).trim().replace(/\s+/g, " ");
      if (/^@(?:media|supports)/.test(head)) read(open + 1, close - 1, [media, head].filter(Boolean).join(" and "));
      else if (!head.startsWith("@")) {
        const set: Record<string, string> = {};
        for (const line of split(css.slice(open + 1, close - 1), ";")) {
          const colon = line.indexOf(":");
          if (colon > 0) set[line.slice(0, colon).trim()] = line.slice(colon + 1).replace(/!important/, "").trim().replace(/\s+/g, " ");
        }
        const at = open - (css.slice(i, open).length - css.slice(i, open).search(/\S/));
        rules.push({ selectors: split(head, ","), set, media, where: `src/app/${name}:${css.slice(0, at).split("\n").length}` });
      }
      i = close;
    }
  };
  read(0, css.length, "");
  return rules;
}
