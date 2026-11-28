// What a signed-in person is allowed to read of tracker notes (28 Nov 2026).
//
// New lines are stamped with the date and time only. Older lines, written
// before that, still contain "Agent: Grok" or "Agent: Claude sweep" in the
// stored text. Notes are append-only, so those marks stay in the database.
// A non-admin read hides them. An admin read (lib/admin) shows the stored text.
// The caller's name, when one was sent, lives in logged_by, not in the stamp.

const MARK = "Agent:";
const MAX_NAME = 40;

function isNameWord(word: string): boolean {
  return /^[\p{L}\p{N}][\p{L}\p{N}.'’_-]*$/u.test(word);
}

/**
 * How many characters of `after` are the name that follows "Agent:".
 * The name is one word, plus further lowercase words while a later word
 * starts with a capital (the note) or the line ends on the name.
 * "Grok Confirmation" → Grok. "Claude sweep Follow-up" → Claude sweep.
 * "Grok applied via the form" → Grok (the note is lowercase, so only the
 * first word is the name). 0 when what follows is not a name.
 */
function agentNameLength(after: string): number {
  const words = after.split(" ");
  if (!words[0] || !isNameWord(words[0]) || words[0].length > MAX_NAME) return 0;
  let name = words[0];
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    if (!word || !isNameWord(word) || /^[A-Z0-9]/.test(word)) break;
    const laterNote = words.slice(i + 1).some((w) => /^[A-Z0-9]/.test(w));
    const last = i === words.length - 1;
    if (!laterNote && !last) break;
    const next = `${name} ${word}`;
    if (next.length > MAX_NAME) break;
    name = next;
  }
  return name.length;
}

function stripLine(line: string): string {
  let out = line;
  for (let guard = 0; guard < 8; guard++) {
    const at = out.indexOf(MARK);
    if (at < 0) break;
    const before = out.slice(0, at);
    let rest = out.slice(at + MARK.length);
    if (rest.startsWith(" ")) rest = rest.slice(1);
    const n = agentNameLength(rest);
    if (n === 0) break;
    let after = rest.slice(n);
    if (after.startsWith(" ")) after = after.slice(1);
    const left = before.replace(/[ \t]+$/, "");
    out = left && after ? `${left} ${after}` : `${left}${after}`;
  }
  return out;
}

/** The notes with every "Agent: <name>" mark removed. Stored text is not changed. */
export function stripAgentMarks(text: string): string {
  if (!text.includes(MARK)) return text;
  return text.split("\n").map(stripLine).join("\n");
}

/** Notes for this reader: the admin sees the stored text, everyone else the hidden form. */
export function notesForViewer(text: string | null | undefined, admin: boolean): string | null | undefined {
  if (admin || typeof text !== "string") return text;
  return stripAgentMarks(text);
}

/**
 * A non-admin save sends the text they could see. Where that line is the
 * hidden form of a stored line, keep the stored line so the mark is not
 * wiped. A line they actually changed is kept as they wrote it.
 */
export function preserveAgentMarks(stored: string | null | undefined, submitted: string): string {
  const pool = new Map<string, string[]>();
  for (const line of (stored ?? "").split("\n")) {
    const key = stripLine(line);
    const list = pool.get(key);
    if (list) list.push(line);
    else pool.set(key, [line]);
  }
  return submitted
    .split("\n")
    .map((line) => {
      const list = pool.get(line);
      if (!list?.length) return line;
      return list.shift() as string;
    })
    .join("\n");
}

/**
 * The text to store for a non-admin replace. Unchanged visible notes keep the
 * stored marks. A restore of an earlier version keeps that version's marks
 * when the visible text matches it. Otherwise each unchanged line keeps its mark.
 */
export function reconcileNotes(stored: string | null | undefined, submitted: string, history: readonly string[] = []): string {
  const current = stored ?? "";
  if (stripAgentMarks(current) === submitted) return current;
  for (const old of history) {
    if (stripAgentMarks(old) === submitted) return old;
  }
  return preserveAgentMarks(current, submitted);
}

/** Drop loggedBy from a CV snapshot copy. The stored snapshot is not changed. */
export function snapshotWithoutCaller(snapshot: unknown): unknown {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return snapshot;
  if (!("loggedBy" in snapshot)) return snapshot;
  const copy = { ...(snapshot as Record<string, unknown>) };
  delete copy.loggedBy;
  return copy;
}
