// A line we reworded, put back into the user's own words (JH-112). Used only when the
// rewording cannot be proved from the main CV: the true line goes out, and nobody is asked.
import { words } from "../placedBullets.ts";

/** The user's line that this one was made from, or null when it is not plain which. */
export function ownLine(line: string, own: readonly string[]): string | null {
  const bag = words(line);
  if (bag.size < 4) return null;
  const ranked = own.map((text) => {
    const other = words(text);
    const shared = [...bag].filter((word) => other.has(word)).length;
    return { text, shared, share: shared / Math.max(1, Math.min(bag.size, other.size)) };
  }).sort((a, b) => b.share - a.share || b.shared - a.shared);
  const [best, next] = ranked;
  return best && best.shared >= 3 && best.share >= 0.5 && (!next || best.share >= next.share * 1.25) ? best.text : null;
}

const bare = (line: string) => line.replace(/\*\*/g, "").replace(/^\s*[•\-*▪–]\s*/, "").replace(/\s+/g, " ").trim().toLowerCase();
/** One line exchanged for another. A line that is already there is not printed twice. */
export function swapLine(lines: readonly string[], from: string, to: string): string[] {
  const twice = lines.some((line) => bare(line) === bare(to));
  return lines.flatMap((line) => bare(line) !== bare(from) ? [line] : twice ? [] : [(/^\s*[•\-*▪–]\s*/.exec(line)?.[0] ?? "") + to]);
}
