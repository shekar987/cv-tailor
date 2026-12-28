// A bullet may only stand under its own project or job. On 27 December 2026 a finished
// CV printed three CampaignPulse bullets under RideX: every word was true, the place was not.
// The main CV is read block by block (each job, each project). A printed bullet whose words
// and figures belong to another block, and hardly to its own, is reported with both names.
import { parseMasterExperience, parseWorkSection } from "./bulletIds.ts";
import { roleNames } from "./letterFromEvidence.ts";

export type Misplaced = { bullet: string; printedUnder: string; belongsTo: string; source: string };

export const words = (s: string) => new Set((s.normalize("NFKC").toLowerCase().match(/[\p{L}\d][\p{L}\d+#.%-]*/gu) ?? [])
  .map((w) => w.replace(/[.%-]+$/, "")).filter((w) => w.length > 2 || /\d/.test(w)));
const key = (s: string) => s.normalize("NFKC").toLowerCase().split(/\s[—–|·]\s|\s\(|\s{2,}/)[0].replace(/[^\p{L}\d]+/gu, "");
const BULLET = /^\s*[-•*▪–]\s*/;
const HEADING = /^\s*(?:(?:work |professional |employment )?(?:experience|history)|education|skills|(?:technical )?skills|summary|profile|certificat\w+|awards|languages|interests|(?:personal |key |selected )?projects?)\s*:?\s*$/i;

type Block = { name: string; key: string; lines: string[]; kind: "project" | "job" };

/** Each named project's own lines, found by its name at the start of a line. */
function projectBlocks(master: string, names: readonly string[]): Block[] {
  const wanted = names.map((name) => ({ name: name.split(" | ")[0].trim(), key: key(name) })).filter((n) => n.key.length > 2);
  const blocks: Block[] = [];
  let open: Block | null = null;
  for (const raw of master.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const plain = line.replace(/\*\*/g, "");
    if (HEADING.test(plain)) { open = null; continue; }
    const head = BULLET.test(line) || plain.length > 140 ? undefined : wanted.find((n) => key(plain).startsWith(n.key));
    if (head) {
      open = blocks.find((b) => b.key === head.key) ?? null;
      if (!open) blocks.push((open = { ...head, lines: [], kind: "project" }));
    } else open?.lines.push(plain.replace(BULLET, ""));
  }
  return blocks.filter((b) => b.lines.length);
}

/** The project still has its heading in this text. False when it was renamed or taken out. */
export function headedIn(source: string, name: string): boolean {
  const wanted = key(name.split(" | ")[0].trim());
  return !!wanted && source.split(/\r?\n/).some((raw) => {
    const plain = raw.trim().replace(/\*\*/g, "");
    return !!plain && plain.length <= 140 && !BULLET.test(plain) && key(plain).startsWith(wanted);
  });
}

export function misplacedBullets(master: string, projectNames: readonly string[], projects: Record<string, readonly string[]>, experience = ""): Misplaced[] {
  const named = parseMasterExperience(master).map((role): Block => {
    const { title, employer } = roleNames(role.header);
    return { name: [title, employer].filter(Boolean).join(", "), key: "job:" + role.header, lines: role.bullets.map((b) => b.text), kind: "job" };
  });
  // Two jobs called "Staff Nurse" are told apart by the whole line.
  const jobs = named.map((job) => (job.name && named.filter((other) => other.name === job.name).length === 1 ? job : { ...job, name: job.key.slice(4) }));
  const blocks = [...projectBlocks(master, projectNames), ...jobs];
  if (blocks.length < 2) return [];
  const bags = blocks.map((b) => words(b.lines.join(" ")));
  // A word that every block shares ("built", "React") says nothing about the place.
  const weight = (word: string) => { const n = bags.filter((bag) => bag.has(word)).length; return n ? (/\d/.test(word) ? 2 : 1) / (n * n) : 0; };
  const score = (bullet: Set<string>, i: number) => [...bullet].reduce((sum, w) => sum + (bags[i].has(w) ? weight(w) : 0), 0);
  const out: Misplaced[] = [];
  const check = (bullet: string, own: number, printedUnder: string) => {
    const bag = words(bullet);
    if (bag.size < 4) return;
    const scores = blocks.map((_, i) => score(bag, i));
    const best = scores.indexOf(Math.max(...scores));
    if (best === own || scores[best] < 2 || scores[best] < 3 * (own < 0 ? 0 : scores[own])) return;
    const source = [...blocks[best].lines].sort((a, b) => overlap(bag, b) - overlap(bag, a))[0];
    if (overlap(bag, source) < 0.5) return;
    out.push({ bullet, printedUnder, belongsTo: blocks[best].name, source });
  };
  const overlap = (bag: Set<string>, line: string) => { const other = words(line); return [...bag].filter((w) => other.has(w)).length / bag.size; };
  for (const [id, bullets] of Object.entries(projects)) {
    const name = projectNames[Number(id)];
    if (!name) continue;
    const own = blocks.findIndex((b) => b.kind === "project" && b.key === key(name));
    for (const bullet of bullets) check(bullet, own, name.split(" | ")[0].trim());
  }
  for (const role of parseWorkSection(experience)) {
    const { title, employer } = roleNames(role.header);
    const same = (header: string) => { const r = roleNames(header); return key(r.title) === key(title) && key(r.employer) === key(employer); };
    const letters = (header: string) => header.normalize("NFKC").toLowerCase().replace(/[^\p{L}\d]+/gu, "");
    // The same line, or else the only job with that title and employer. With two of those nothing can be said.
    const alike = blocks.flatMap((b, i) => (b.kind === "job" && same(b.key.slice(4)) ? [i] : []));
    const own = blocks.findIndex((b) => b.kind === "job" && letters(b.key.slice(4)) === letters(role.header));
    const at = own < 0 && alike.length === 1 && key(title + employer) ? alike[0] : own;
    if (at < 0) continue;
    for (const bullet of role.bullets) check(bullet.text, at, blocks[at].name);
  }
  return out;
}

/**
 * The same document with every misplaced project bullet taken out, and the project's own
 * unused lines from the main CV put in its place. A job's bullets are only reported: their
 * place is locked while the CV is written, so a stray one there is for the user to see.
 */
export function placeBullets(master: string, projectNames: readonly string[], projects: Record<string, string[]>): Record<string, string[]> {
  const stray = misplacedBullets(master, projectNames, projects);
  if (!stray.length) return projects;
  const blocks = projectBlocks(master, projectNames);
  return Object.fromEntries(Object.entries(projects).map(([id, bullets]) => {
    const name = (projectNames[Number(id)] ?? "").split(" | ")[0].trim();
    const bad = new Set(stray.filter((m) => m.printedUnder === name).map((m) => m.bullet));
    if (!bad.size) return [id, bullets];
    const kept = bullets.filter((b) => !bad.has(b));
    const used = new Set(kept.map((b) => [...words(b)].sort().join(" ")));
    // The first line of a block is its list of tools, not a bullet.
    const own = (blocks.find((b) => b.key === key(name))?.lines ?? [])
      .filter((line) => /^[A-Z][a-z]+(?:ed|t|n|s|e)?\b/.test(line) && line.split(/\s+/).length >= 6 && line.split(",").length < 5 && !used.has([...words(line)].sort().join(" ")));
    return [id, [...kept, ...own.slice(0, bullets.length - kept.length)]];
  }));
}

/** What each project will print: its tailored bullets, or the ones read from the CV when it has none. */
export const printedBullets = (projects: readonly { originalBullets?: string[] }[], tailored: Record<string, readonly string[]> = {}): Record<string, string[]> =>
  Object.fromEntries(projects.map((p, i) => [String(i), tailored[String(i)]?.length ? [...tailored[String(i)]] : p.originalBullets ?? []]));

/** The saved details were read by a model, which can put one project's lines under the next. */
export function placeOriginals<P extends { name: string; originalBullets: string[] }>(master: string, projects: P[]): P[] {
  const placed = placeBullets(master, projects.map((p) => p.name), printedBullets(projects));
  return projects.map((p, i) => (placed[String(i)] === p.originalBullets ? p : { ...p, originalBullets: placed[String(i)] ?? p.originalBullets }));
}
