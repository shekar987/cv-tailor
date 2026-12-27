// A line we reworded, put back into the user's own words (JH-112). Used only when the
// rewording cannot be proved from the main CV: the true line goes out, and nobody is asked.
import { words } from "../placedBullets.ts";

const SMALL = new Set("and the for with that this from into over was were are has have had which while using use used our their its all new".split(" "));
const telling = (line: string) => new Set([...words(line)].filter((word) => !SMALL.has(word)));

/** The user's line that this one was made from, or null when it is not plain which. */
export function ownLine(line: string, own: readonly string[]): string | null {
  const bag = telling(line);
  if (bag.size < 4) return null;
  const ranked = own.map((text) => {
    const other = telling(text);
    const shared = [...bag].filter((word) => other.has(word)).length;
    return { text, shared, alike: (2 * shared) / (bag.size + other.size) };
  }).sort((a, b) => b.alike - a.alike);
  const [best, next] = ranked;
  return best && best.shared >= 3 && best.alike >= 0.45 && (!next || best.alike >= next.alike * 1.25) ? best.text : null;
}

const bare = (line: string) => line.replace(/\*\*/g, "").replace(/^\s*[•\-*▪–]\s*/, "").replace(/\s+/g, " ").trim().toLowerCase();
/** One line of a project exchanged for another. A line that is already there is not printed twice. */
export function swapLine(lines: readonly string[], from: string, to: string): string[] {
  const twice = lines.some((line) => bare(line) === bare(to));
  return lines.flatMap((line) => bare(line) !== bare(from) ? [line] : twice ? [] : [(/^\s*[•\-*▪–]\s*/.exec(line)?.[0] ?? "") + to]);
}
