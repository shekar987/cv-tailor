// A PDF page holds words at positions, not sentences. This turns them back into the
// lines the person wrote: words into printed lines, two columns read one after the
// other, and a bullet that was printed over two lines made one bullet again.
//
// Position decides, not wording: the second line of a bullet starts where the
// bullet's text starts, and its first word had no room on the line above.
import { BULLET, DATE_RANGE, LOOSE_END, rejoin, STUDY, TITLE, tidyGlyph, undated, verbFirst, words } from "./cvLines.ts";
import { sectionOf } from "./cvHeadings.ts";
import { needsSpace } from "./textRuns.ts";

export type TextItem = { str: string; x: number; y: number; width: number; height: number; fontSize: number; hasEOL: boolean };
type Printed = { text: string; x: number; /** Where the words start, after a bullet mark. */ textX: number; right: number; cell: number | null; /** Width of the first word. */ first: number; size: number; y: number; page: number; column: number };

const widthOf = (item: TextItem, chars: number) => ((item.width || 0) / Math.max(1, item.str.length)) * chars;
const end = (item: TextItem) => item.x + (item.width || 0);

function printedLines(items: readonly TextItem[], page: number, column: number): Printed[] {
  const rows: { y: number; items: TextItem[] }[] = [];
  for (const item of items) {
    // Tolerance scales with the type size so tight CV layouts and large headings
    // both group correctly; superscripts stay on their parent line.
    const tolerance = Math.max(2, (item.height || item.fontSize || 10) * 0.5);
    const row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
    if (row) {
      row.items.push(item);
      // Track the row's baseline as the mean, so drift doesn't accumulate.
      row.y = (row.y * (row.items.length - 1) + item.y) / row.items.length;
    } else rows.push({ y: item.y, items: [item] });
  }
  rows.sort((a, b) => b.y - a.y); // top of page first
  return rows.map(({ y, items: row }) => {
    row.sort((a, b) => a.x - b.x);
    let text = "";
    let previousEnd: number | null = null;
    let cell: number | null = null; // where the last cell of a row starts, when a wide gap sets it apart
    const starts: { x: number; width: number }[] = [];
    for (const item of row) {
      // A gap wider than a fraction of the type size is a real space; PDFs
      // frequently omit space glyphs between separately positioned runs.
      // A narrower gap across a word seam ("APIs" then "LlamaIndex") is one too (lib/textRuns).
      const gap = previousEnd === null ? 0 : (item.x - previousEnd) / (item.fontSize || 10);
      // "Pine Dock Ltd          Leeds" or "...     Jul 2021 – Oct 2024", set apart at the right edge, is not one name.
      if (gap > 2.5 && !BULLET.test(tidyGlyph(text.trim())) && text.trim().length > 1 && !/\|\s*$/.test(text) && /^\s*(?:[A-Z(]|\d)/.test(item.str)) text += " | ";
      else if (previousEnd !== null && (needsSpace(text, item.str, gap) || (/[a-z)]$/.test(text) && /^(?:\d{1,2}\/)?(?:19|20)\d\d\b/.test(item.str)))) text += " ";
      for (const word of item.str.matchAll(/\S+/g)) {
        const joined = word.index === 0 && text !== "" && !/\s$/.test(text);
        if (joined && starts.length) starts[starts.length - 1].width = item.x + widthOf(item, word[0].length) - starts[starts.length - 1].x;
        else starts.push({ x: item.x + widthOf(item, word.index), width: widthOf(item, word[0].length) });
      }
      text += item.str;
      previousEnd = end(item);
      if (gap > 2.5 && starts.length) cell = item.x;
    }
    text = tidyGlyph(text.replace(/\s+/g, " ").trim());
    const said = BULLET.test(text) && starts.length > 1 ? starts[1] : starts[0];
    return { text, x: starts[0]?.x ?? 0, textX: said?.x ?? 0, cell, first: said?.width ?? 0, right: Math.max(...row.filter((i) => i.str.trim()).map(end)), size: Math.max(...row.map((i) => i.fontSize || 10)), y, page, column };
  }).filter((line) => line.text !== "");
}

/** The white strip between two columns of text, or between the dates and their jobs. Null for an ordinary page. */
function gutterOf(items: readonly TextItem[]): { x: number; between: "columns" | "dates" } | null {
  const from = Math.min(...items.map((i) => i.x)), to = Math.max(...items.map(end));
  const chars = (list: readonly TextItem[]) => list.reduce((sum, i) => sum + i.str.trim().length, 0);
  const all = chars(items);
  const strips = new Map<string, { x: number; crossing: number }>();
  // A narrow column of skills can start after four fifths of the page.
  for (let x = from + (to - from) * 0.1; x <= from + (to - from) * 0.92; x += 3) {
    const crossing = chars(items.filter((i) => i.x < x && end(i) > x));
    if (crossing > all * 0.2) continue;
    const left = chars(items.filter((i) => end(i) <= x)), right = chars(items.filter((i) => i.x >= x));
    if (left < all * 0.03 || right < all * 0.03) continue;
    const same = `${left} ${right}`;
    if (!strips.has(same)) strips.set(same, { x, crossing });
  }
  // The strip with the least text across it, when it does have a column on each side.
  for (const { x } of [...strips.values()].sort((a, b) => a.crossing - b.crossing).slice(0, 12)) {
    // Dates beside their jobs: no strip a little further on is a gutter then.
    const kind = sidesOf(items, x);
    if (kind !== "neither") return { x, between: kind };
  }
  return null;
}

function sidesOf(items: readonly TextItem[], gutter: number): "columns" | "dates" | "neither" {
  // The gap after a row of bullet marks is not a gutter.
  const marks = (line: Printed) => line.text.length < 3;
  const before = printedLines(items.filter((i) => end(i) <= gutter), 0, 0), after = printedLines(items.filter((i) => i.x >= gutter), 0, 1);
  if (before.filter((l) => marks(l) && after.some((r) => Math.abs(r.y - l.y) < 3 && r.x - l.right < l.size * 3)).length > 2) return "neither";
  const left = before.filter((l) => !marks(l)), right = after.filter((l) => !marks(l));
  // Dates in a strip of their own belong to the jobs and the degrees beside them.
  const beside = (lines: Printed[], others: Printed[]) => {
    const dated = lines.filter((l) => l.text.length < 32 && /\b(?:19|20)\d\d\b/.test(l.text));
    // A column of its own holds more than dates: skills, certificates, contact details.
    return dated.length * 3 < lines.length ? 0 : dated.filter((l) => others.some((o) => Math.abs(o.y - l.y) < 3 && (TITLE.test(o.text) || (!undated(l.text) && STUDY.test(o.text))))).length;
  };
  if (beside(left, right) > 1 || beside(right, left) > 1) return "dates";
  // Two columns each have headings of their own ("Skills" here, "Experience" there).
  const headed = (lines: Printed[]) => lines.length >= 5 && lines.some((l) => sectionOf(l.text) !== null && !/^[a-z]/.test(l.text) && words(l.text) < 6);
  if (!headed(left) || !headed(right)) return "neither";
  // Text that runs on across the strip is one wide line, not two columns: its pieces start anywhere,
  // while the lines of a column start in the same place.
  const runsOn = left.filter((l) => right.some((r) => Math.abs(r.y - l.y) < 2 && r.x - l.right < l.size * 0.9)).length;
  const together = Math.max(...right.map((r) => right.filter((other) => Math.abs(other.x - r.x) <= 3).length));
  return runsOn > left.length * 0.2 && together < right.length * 0.5 ? "neither" : "columns";
}

const HALF_A_DATE = /\b(?:19|20)\d\d\s*(?:[-–—]|to)\s*(?:[A-Za-z]{3,9}\.?|\d{1,2}[/.])?$/i, OTHER_HALF = /^(?:[A-Za-z]{3,9}\.? |\d{1,2}[/.])?(?:(?:19|20)\d\d|present|current|now)\)?$/i;
/** "Jun 2024 – Aug" over "2024" in a narrow cell is one date: its second half goes up beside the first. */
function wholeDates(items: readonly TextItem[], gutter: number): TextItem[] {
  let out = [...items];
  for (const side of [items.filter((i) => end(i) <= gutter), items.filter((i) => i.x >= gutter)]) {
    const lines = printedLines(side, 0, 0);
    lines.forEach((line, k) => {
      const rest = lines[k + 1];
      if (!rest || line.text.length > 31 || line.y - rest.y > line.size * 1.9 || DATE_RANGE.test(line.text) || !HALF_A_DATE.test(line.text) || !OTHER_HALF.test(rest.text)) return;
      const last = side.filter((i) => Math.abs(i.y - line.y) < 2).sort((a, b) => end(b) - end(a))[0];
      out = out.filter((i) => !(side.includes(i) && Math.abs(i.y - rest.y) < 2)).map((i) => (i === last ? { ...i, str: `${i.str.trimEnd()} ${rest.text}` } : i));
    });
  }
  return out;
}

function pageLines(items: readonly TextItem[], page: number): Printed[] {
  const visible = items.filter((item) => item.str && item.str.trim() !== "");
  if (!visible.length) return [];
  const strip = gutterOf(visible);
  if (!strip) return printedLines(visible, page, 0);
  const gutter = strip.x;
  if (strip.between === "dates") return printedLines(wholeDates(visible, gutter), page, 0);
  // A name across the top is read first, then the left column, then the right one.
  const wide = visible.filter((i) => i.x < gutter && end(i) > gutter).sort((a, b) => b.y - a.y);
  const out: Printed[] = [];
  let above = Infinity;
  const between = (low: number) => {
    const part = visible.filter((i) => !wide.includes(i) && i.y < above && i.y > low);
    out.push(...printedLines(part.filter((i) => end(i) <= gutter), page, 1), ...printedLines(part.filter((i) => i.x >= gutter), page, 2));
  };
  for (const item of wide) {
    if (item.y >= above) continue; // read already, with its line
    // What stands beside it on the same line is read with it.
    const row = visible.filter((i) => i.y < above && Math.abs(i.y - item.y) < 2), ys = row.map((i) => i.y);
    between(Math.max(...ys));
    out.push(...printedLines(row, page, 0));
    above = Math.min(...ys);
  }
  between(-Infinity);
  return out;
}

/** Without the page number, or the name printed on every page: they cut a bullet that runs on to the next page in two. */
function withoutPageMarks(pages: readonly Printed[][]): Printed[] {
  if (pages.length < 2) return pages.flat();
  const plain = (line: Printed) => line.text.replace(/\d+/g, "0").toLowerCase();
  const foot: Printed[] = [];
  const kept = pages.map((lines, page) => {
    const top = Math.max(...lines.map((line) => line.y)), bottom = Math.min(...lines.map((line) => line.y));
    return lines.filter((line) => {
      if (line.y !== top && line.y !== bottom) return true;
      if (/^(?:page\s*)?\d{1,2}(?:\s*(?:of|\/)\s*\d{1,2})?$/i.test(line.text)) return false;
      if (/\b(?:19|20)\d\d\b/.test(line.text) || !pages.some((others, at) => at !== page && others.some((other) => Math.abs(other.y - line.y) < 3 && plain(other) === plain(line)))) return true;
      if (page === 0 && line.y === bottom) foot.push(line);
      return page === 0 && line.y === top;
    });
  });
  return [...kept.flat(), ...foot];
}

/** Each page's text, one written line per line. */
export function pagesToText(pages: readonly (readonly TextItem[])[], splitsWords = false): string {
  const lines = withoutPageMarks(pages.map((items, page) => pageLines(items, page)));
  // Where the text of each column ends on the right, and where its plain lines start on the left.
  const edges = new Map<number, { right: number; left: number }>();
  for (const line of lines) {
    const edge = edges.get(line.column) ?? { right: -Infinity, left: Infinity };
    edges.set(line.column, { right: Math.max(edge.right, line.right), left: Math.min(edge.left, line.x) });
  }
  // Lines that start together share a right edge, which can be well inside the page's own.
  const rightOf = (line: Printed, edge: { right: number; left: number }) => {
    const ends = lines.filter((other) => other.column === line.column && Math.abs(other.textX - line.x) <= 3).map((other) => other.right).sort((a, b) => b - a);
    const width = ends[0] - line.x;
    // Three lines that stop at about the same place show an edge; one long line does not.
    return width > (edge.right - edge.left) * 0.4 && ends[2] > ends[0] - width * 0.12 ? ends[0] : edge.right;
  };
  let out = "";
  let above: (Printed & { marked: boolean }) | null = null;
  for (const line of lines) {
    const marked = BULLET.test(line.text);
    if (above && !marked && continues(above, line, edges.get(line.column)!, rightOf)) {
      out = rejoin(out, line.text, splitsWords);
      above = { ...line, cell: line.cell ?? (above.cell !== null && Math.abs(line.x - above.cell) <= 2 ? above.cell : null), marked: above.marked };
      continue;
    }
    out += (above ? (above.page === line.page ? "\n" : "\n\n") : "") + line.text;
    above = { ...line, marked };
  }
  return out;
}

function continues(above: Printed & { marked: boolean }, line: Printed, edge: { right: number; left: number }, rightOf: (line: Printed, edge: { right: number; left: number }) => number): boolean {
  const { text } = line;
  if (above.column !== line.column || Math.abs(above.size - line.size) > 0.6) return false;
  // Under the bullet's own words, a little either side of where they start. Straight under the mark itself is less sure.
  const flush = Math.abs(line.x - above.x) <= 2;
  const inCell = above.cell !== null && Math.abs(line.x - above.cell) <= 2 && line.x > edge.left + 3 && !DATE_RANGE.test(line.text);
  if (!flush && !inCell && !(BULLET.test(above.text) && line.x > above.x && line.x <= above.textX + line.size)) return false;
  // Set in from the edge, under a bullet's own words: nothing but the rest of the bullet stands there.
  const hangs = above.marked && line.x > edge.left + 3 && !(flush && BULLET.test(above.text));
  // The next word had no room: the break is the page's, not the writer's. (Printed widths are a little off the measured ones.)
  const loose = LOOSE_END.test(above.text), small = /^[a-z(&]/.test(text) && !/^(?:[ei][A-Z]|npm\b)/.test(text);
  const slack = (above.right - above.x) * (hangs || inCell || loose ? 0.08 : 0.015) + 1;
  // Small letters under a bullet's own words are the rest of it, however short the line above is in a narrow column.
  if ((above.text.length < 25 && !(hangs && small)) || above.right + line.size * 0.2 + line.first <= rightOf(line, edge) - slack) return false;
  if (above.page !== line.page) {
    if (/[.!?]$/.test(above.text) || !(small || loose || hangs)) return false;
  } else if (above.y - line.y > line.size * 1.9) return false;
  if (small) return !/[!?]$/.test(above.text);
  // A heading or a dated line starts something new, wherever it stands.
  if (DATE_RANGE.test(text) || sectionOf(text) || (text.length < 60 && text === text.toUpperCase() && /[A-Z]{4}/.test(text))) return false;
  if (hangs || inCell) return true;
  if (/[.!?:;]$/.test(above.text) || verbFirst(text)) return false;
  // With no bullet marks on the page, a capital after a full line can be the next bullet: only a loose end is sure.
  return loose;
}
