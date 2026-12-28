// CV file parsing: PDF / DOCX / TXT -> plain text. Runs on the server for a signed-in
// upload, and in the visitor's own browser on /try (JH-118), so it uses nothing that only
// Node has: no Buffer, no fs.
//
// The output feeds the SAME master-CV textarea the paste flow uses, so the
// tailoring chain downstream is unchanged. That chain detects sections by their
// heading lines (EXPERIENCE, SKILLS, ...) and by bullet structure, so the one
// thing this module must not do is collapse the document into a paragraph.
//
// Nothing here ever logs file bytes or extracted text.

// Relative .ts paths, not "@/": tests/cvRoundTrip runs this module under
// node:test, which resolves no alias.
import { MAX_CV_CHARS, MAX_UPLOAD_BYTES, UPLOAD_TOO_LARGE } from "./limits.ts";
import { pagesToText, type TextItem } from "./pdfLines.ts";
import { applyLinkTargets, type LinkTarget } from "./linkTargets.ts";

export const MAX_FILE_BYTES = MAX_UPLOAD_BYTES;
export { MAX_CV_CHARS };

export type CvFileKind = "pdf" | "docx" | "txt";

export type CvParseErrorCode =
  | "too_large"
  | "unsupported_type"
  | "too_long"
  | "no_text_layer"
  | "empty"
  | "unreadable"
  | "timeout";

export class CvParseError extends Error {
  code: CvParseErrorCode;

  constructor(message: string, code: CvParseErrorCode) {
    super(message);
    this.name = "CvParseError";
    this.code = code;
  }
}

// ── File type detection ──────────────────────────────────────────────────────
// Sniff the actual bytes rather than trusting the extension or the browser's
// Content-Type, both of which the client controls.

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, i) => bytes[offset + i] === byte);
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // "%PDF"
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // "PK\x03\x04"
// Empty/spanned zip variants — valid archives, but never a real .docx payload.
const ZIP_EMPTY = [0x50, 0x4b, 0x05, 0x06];
const ZIP_SPANNED = [0x50, 0x4b, 0x07, 0x08];

// A .docx is a zip whose payload includes word/document.xml. Checking for that
// marker keeps a renamed .xlsx or a random archive from reaching the parser.
function looksLikeDocx(bytes: Uint8Array): boolean {
  if (!startsWith(bytes, ZIP_MAGIC)) return false;
  // The central directory holds the entry names; scan the raw bytes for the
  // marker rather than unzipping (which is the expensive, attackable part).
  const needle = "word/";
  const read = (part: Uint8Array) => new TextDecoder("latin1").decode(part);
  return read(bytes.subarray(0, 64 * 1024)).includes(needle) || read(bytes.subarray(-64 * 1024)).includes(needle);
}

function isProbablyText(bytes: Uint8Array): boolean {
  // Reject anything with NUL bytes or a high proportion of control characters —
  // that is a binary file wearing a .txt extension.
  const sample = bytes.subarray(0, 4096);
  let control = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20)) control++;
  }
  return control / Math.max(1, sample.length) < 0.1;
}

export function detectFileKind(bytes: Uint8Array, filename: string): CvFileKind {
  if (startsWith(bytes, PDF_MAGIC)) return "pdf";
  if (looksLikeDocx(bytes)) return "docx";

  if (startsWith(bytes, ZIP_EMPTY) || startsWith(bytes, ZIP_SPANNED) || startsWith(bytes, ZIP_MAGIC)) {
    throw new CvParseError(
      "That looks like a zip archive rather than a Word document. Upload a .docx, .pdf, or .txt file.",
      "unsupported_type"
    );
  }

  // .doc (the old OLE format) is a common mistake worth naming explicitly.
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    throw new CvParseError(
      "That's an old-style .doc file. Save it as .docx or PDF and try again.",
      "unsupported_type"
    );
  }

  if (/\.txt$/i.test(filename) && isProbablyText(bytes)) return "txt";
  if (isProbablyText(bytes)) return "txt";

  throw new CvParseError(
    "Unsupported file. Upload a PDF, Word (.docx), or plain text file.",
    "unsupported_type"
  );
}

// ── PDF ──────────────────────────────────────────────────────────────────────

type PdfLinkAnnotation = { subtype?: string; url?: string; rect?: number[] };

// A link's visible label: the words drawn inside its rectangle, left to
// right. Only the target is in the annotation; the words are in the page
// text — and pdf.js often merges a whole row into one item ("London | Gmail
// | GitHub"), so each word's place is estimated from its character offset
// across the item's width, and a word counts when its centre is inside.
function labelInRect(items: TextItem[], rect: number[]): string {
  const [x1, y1, x2, y2] = rect;
  const left = Math.min(x1, x2) - 1, right = Math.max(x1, x2) + 1;
  const bottom = Math.min(y1, y2) - 2, top = Math.max(y1, y2) + 2;
  const words: { x: number; word: string }[] = [];
  for (const item of items) {
    if (!item.str.trim() || item.y < bottom || item.y > top) continue;
    const perChar = (item.width || 0) / Math.max(1, item.str.length);
    for (const m of item.str.matchAll(/\S+/g)) {
      const centre = item.x + (m.index + m[0].length / 2) * perChar;
      if (centre >= left && centre <= right) words.push({ x: centre, word: m[0] });
    }
  }
  return words.sort((a, b) => a.x - b.x).map((w) => w.word).join(" ");
}

async function parsePdf(bytes: Uint8Array): Promise<{ text: string; links: LinkTarget[] }> {
  const { extractTextItems, getDocumentProxy } = await import("unpdf");
  let pages: TextItem[][];
  const links: LinkTarget[] = [];
  let splitsWords = false;
  try {
    // pdf.js detaches the buffer it reads: parse a copy (CLAUDE.md, "pdf.js
    // empties the buffer it reads").
    const doc = await getDocumentProxy(bytes.slice());
    const result = await extractTextItems(doc);
    pages = result.items as unknown as TextItem[][];
    const { info } = (await doc.getMetadata().catch(() => ({ info: null }))) as { info: { Producer?: string; Creator?: string } | null };
    splitsWords = /tex\b|typst/i.test(`${info?.Producer ?? ""} ${info?.Creator ?? ""}`);
    // The link targets (lib/linkTargets): a mailto: behind "Gmail" is the
    // email, and the page text alone never carries it.
    for (let i = 0; i < pages.length; i++) {
      const annotations = (await (await doc.getPage(i + 1)).getAnnotations()) as PdfLinkAnnotation[];
      for (const a of annotations) {
        if (a.subtype !== "Link" || typeof a.url !== "string" || !Array.isArray(a.rect)) continue;
        const label = labelInRect(pages[i], a.rect);
        if (label) links.push({ label, href: a.url });
      }
    }
  } catch {
    throw new CvParseError(
      "That PDF couldn't be read. It may be corrupted or password-protected.",
      "unreadable"
    );
  }

  // Fragments come with no line structure, so lib/pdfLines rebuilds it from their
  // positions: that keeps "EXPERIENCE" on its own line and a long bullet in one piece.
  return { text: pagesToText(pages, splitsWords), links };
}

// ── DOCX ─────────────────────────────────────────────────────────────────────

type DocxElement = { type?: string; value?: string; href?: string; numbering?: unknown; children?: DocxElement[] };

function docxText(el: DocxElement): string {
  if (el.type === "text") return el.value ?? "";
  if (el.type === "tab") return "\t";
  if (el.type === "break") return "\n";
  return (el.children ?? []).map(docxText).join("");
}

function docxHyperlinks(el: DocxElement, out: LinkTarget[]): void {
  if (el.type === "hyperlink" && typeof el.href === "string") {
    const label = docxText(el).trim();
    if (label) out.push({ label, href: el.href });
    return;
  }
  for (const child of el.children ?? []) docxHyperlinks(child, out);
}

// The document's lines. Word keeps a list's marks outside the text, so mammoth's own
// raw text drops them and a job's employer looked like its first bullet: here a list
// item starts with "• ", a tab to the right edge is " | ", and a table row whose first
// cell is only the dates is one line with the job beside it.
function docxLines(el: DocxElement): string[] {
  if (el.type === "paragraph") {
    const text = docxText(el);
    if (el.numbering && text.trim()) return [`• ${text.replace(/\s+/g, " ").trim()}`];
    return text.split("\n").map((line) => {
      const cells = line.split(/\t+/).map((cell) => cell.trim()).filter(Boolean);
      return cells.length > 1 && cells.length <= 3 && line.length < 140 && !/^[-•*]/.test(cells[0]) ? cells.join(" | ") : line;
    });
  }
  if (el.type === "tableRow") {
    const cells = (el.children ?? []).map((cell) => docxLines(cell).filter((line) => line.trim())).filter((lines) => lines.length);
    if (cells.length > 1 && cells.slice(0, -1).every((lines) => lines.length === 1)) {
      return [cells.map(([first]) => first.replace(/^• /, "")).join(" | "), ...cells[cells.length - 1].slice(1)];
    }
    return cells.flat();
  }
  return (el.children ?? []).flatMap(docxLines);
}

async function parseDocx(bytes: Uint8Array): Promise<{ text: string; links: LinkTarget[] }> {
  const mammoth = (await import("mammoth")).default;
  const links: LinkTarget[] = [];
  let lines: string[] = [];
  // mammoth reads `buffer` in Node and `arrayBuffer` in a browser. Both take the same bytes.
  const input = { buffer: bytes, arrayBuffer: bytes.slice().buffer } as unknown as { arrayBuffer: ArrayBuffer };
  try {
    // The HTML conversion runs only to walk the document model; its HTML is discarded.
    await mammoth.convertToHtml(input, { transformDocument: (doc: DocxElement) => {
      docxHyperlinks(doc, links);
      lines = docxLines(doc);
      return doc;
    } });
  } catch {
    lines = [];
  }
  if (lines.some((line) => line.trim())) return { text: lines.join("\n"), links };
  try {
    // extractRawText emits "\n\n" after every paragraph; halving it restores normal spacing.
    return { text: (await mammoth.extractRawText(input)).value.replace(/\n{2}/g, "\n"), links };
  } catch {
    throw new CvParseError(
      "That Word file couldn't be read. Try re-saving it as .docx, or paste the text instead.",
      "unreadable"
    );
  }
}

// ── Cleanup ──────────────────────────────────────────────────────────────────

function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    // A glyph the PDF cannot name comes back as a control character, and the database refuses a zero byte.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/ /g, " ") // non-breaking spaces confuse keyword matching
    // Mammoth emits a blank line after every paragraph; collapse the resulting
    // runs so the text reads normally without losing paragraph separation.
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .trim();
}

// A PDF that is a scanned image has no text layer: PDF.js returns almost
// nothing, or a handful of stray ligatures. Detect that rather than handing the
// user a blank textarea, and never attempt OCR.
function looksLikeScannedImage(text: string): boolean {
  const stripped = text.replace(/\s/g, "");
  if (stripped.length < 100) return true;
  // Real CVs are mostly letters. A page of extraction artefacts is not.
  const letters = (stripped.match(/[a-zA-Z]/g) || []).length;
  return letters / stripped.length < 0.5;
}

// ── Entry point ──────────────────────────────────────────────────────────────

export async function parseCvFile(
  bytes: Uint8Array,
  filename: string
): Promise<{ text: string; kind: CvFileKind }> {
  if (bytes.length === 0) {
    throw new CvParseError("That file is empty.", "empty");
  }
  if (bytes.length > MAX_FILE_BYTES) {
    throw new CvParseError(UPLOAD_TOO_LARGE, "too_large");
  }

  const kind = detectFileKind(bytes, filename);

  let raw: string;
  let links: LinkTarget[] = [];
  if (kind === "pdf") {
    ({ text: raw, links } = await parsePdf(bytes));
  } else if (kind === "docx") {
    ({ text: raw, links } = await parseDocx(bytes));
  } else {
    raw = new TextDecoder().decode(bytes);
  }

  // A link's target written over its label where the label is not the
  // address ("Gmail" → the address behind it) — lib/linkTargets.
  const text = tidy(applyLinkTargets(raw, links).text);

  if (kind === "pdf" && looksLikeScannedImage(text)) {
    throw new CvParseError(
      "This PDF appears to be a scanned image. Please paste your CV text instead.",
      "no_text_layer"
    );
  }

  if (text.length === 0) {
    throw new CvParseError(
      "No text could be read from that file. Please paste your CV text instead.",
      "empty"
    );
  }

  if (text.length > MAX_CV_CHARS) {
    throw new CvParseError(
      `That CV is ${text.length.toLocaleString()} characters — the limit is ${MAX_CV_CHARS.toLocaleString()}. Shorten it, or paste just the relevant sections.`,
      "too_long"
    );
  }

  return { text, kind };
}
