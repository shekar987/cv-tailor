// JH-87: what changed between the main CV and the tailored CV, from the
// bulletChanges the tailor already works out (lib/bulletIds). Counts,
// groups, putting a left-out bullet back, and the dates line. Import-free
// apart from bulletIds types, so node:test can run it.

import type { BulletChanges, HeaderLock, RoleChanges } from "./bulletIds.ts";

export type WhatChangedSource = {
  experience: BulletChanges | null;
  projects: RoleChanges[];
  headers?: HeaderLock | null;
};

export type WhatChangedCounts = { kept: number; reworded: number; leftOut: number; notYours: number };

export type LeftOutItem = {
  kind: "leftOut";
  id: string;
  text: string;
  role: string;
  where: "experience" | "project";
  projectIndex: number | null;
};

export type RewordedItem = {
  kind: "reworded";
  oldWords: string;
  newWords: string;
  master: string;
  output: string;
  role: string;
};

export type KeptItem = { kind: "kept"; text: string; role: string };

export type WhatChangedGroup =
  | { id: "notYours"; title: "Not in your main CV"; items: KeptItem[] }
  | { id: "leftOut"; title: "Left out"; items: LeftOutItem[] }
  | { id: "reworded"; title: "Reworded"; items: RewordedItem[] }
  | { id: "kept"; title: "Kept"; items: KeptItem[] };

export type CvSections = { experience: string; projects: Record<string, string[]> };

const HEADER_LINE = /^[^•\-*\s].*\|.*\|/;
const BULLET_LINE = /^\s*[-•*]\s+/;

export function whatChangedCounts(src: WhatChangedSource | null | undefined): WhatChangedCounts | null {
  if (!hasData(src)) return null;
  const roles = allRoles(src!);
  let kept = 0, reworded = 0, leftOut = 0, notYours = 0;
  for (const role of roles) {
    for (const b of role.bullets) {
      if (b.status === "edited") reworded += 1;
      else if (b.status === "kept" || b.status === "reverted") kept += 1;
      else notYours += 1;
    }
    leftOut += role.dropped.length;
  }
  return { kept, reworded, leftOut, notYours };
}

export function whatChangedLine(src: WhatChangedSource | null | undefined): string | null {
  const counts = whatChangedCounts(src);
  if (!counts) return null;
  return `Kept ${counts.kept}, reworded ${counts.reworded}, left out ${counts.leftOut}${counts.notYours ? `, ${counts.notYours} not in your main CV` : ""}. See what changed`;
}

export function whatChangedGroups(src: WhatChangedSource | null | undefined): WhatChangedGroup[] | null {
  if (!hasData(src)) return null;
  const notYours: KeptItem[] = [];
  const leftOut: LeftOutItem[] = [];
  const reworded: RewordedItem[] = [];
  const kept: KeptItem[] = [];
  const experienceRoles = src!.experience?.roles ?? [];
  for (const role of experienceRoles) collectRole(role, "experience", null, notYours, leftOut, reworded, kept);
  src!.projects.forEach((role, i) => {
    const fromId = role.dropped[0]?.id ?? role.bullets.find((b) => b.id)?.id ?? "";
    const m = /^P(\d+)\./.exec(fromId);
    const projectIndex = m ? Number(m[1]) - 1 : i;
    collectRole(role, "project", projectIndex, notYours, leftOut, reworded, kept);
  });
  return [
    // A line we cannot trace is the one the user most needs to see.
    ...(notYours.length ? [{ id: "notYours" as const, title: "Not in your main CV" as const, items: notYours }] : []),
    { id: "leftOut", title: "Left out", items: leftOut },
    { id: "reworded", title: "Reworded", items: reworded },
    { id: "kept", title: "Kept", items: kept },
  ];
}

// The check did not run: say nothing. It ran and corrected a header: say so.
export function headersMatchNote(headers: HeaderLock | null | undefined): string | null {
  if (!headers) return null;
  if (headers.locked.length === 0) return null;
  return "Dates, titles and employers match your main CV";
}

export function putBackBullet(sections: CvSections, item: LeftOutItem): CvSections {
  if (item.where === "project") {
    const key = String(item.projectIndex ?? 0);
    const list = [...(sections.projects[key] ?? [])];
    if (!list.some((b) => sameBullet(b, item.text))) list.push(item.text);
    return { experience: sections.experience, projects: { ...sections.projects, [key]: list } };
  }
  return { experience: insertExperienceBullet(sections.experience, item.role, item.text), projects: sections.projects };
}

export function undoPutBack(sections: CvSections, item: LeftOutItem): CvSections {
  if (item.where === "project") {
    const key = String(item.projectIndex ?? 0);
    const list = [...(sections.projects[key] ?? [])];
    const at = lastIndexOfBullet(list, item.text);
    if (at >= 0) list.splice(at, 1);
    return { experience: sections.experience, projects: { ...sections.projects, [key]: list } };
  }
  return { experience: removeExperienceBullet(sections.experience, item.role, item.text), projects: sections.projects };
}

export function pageLimitNote(
  pages: { overBudget: boolean; fitsOnePage: boolean; pages: number },
  targetPages: 1 | 2,
): string | null {
  if (targetPages === 1 && (!pages.fitsOnePage || pages.pages > 1)) return "This CV is now longer than one page.";
  if (targetPages === 2 && pages.overBudget) return "This CV is now longer than the two-page limit.";
  return null;
}

// Same path as a hand edit: append the exact main-CV text in the preview DOM
// and fire input, so collectPayload, downloads, checks and the saved copy
// all read it.
export function putBackInPreview(root: HTMLElement, item: LeftOutItem): boolean {
  const li = makeBullet(root.ownerDocument, item);
  if (item.where === "project") {
    const wrap = projectWrap(root, item);
    if (!wrap) return false;
    let ul = wrap.querySelector("ul");
    if (!ul) {
      ul = root.ownerDocument.createElement("ul");
      wrap.appendChild(ul);
    }
    ul.appendChild(li);
  } else {
    const header = experienceHeader(root, item.role);
    if (!header) return false;
    const ul = bulletsAfter(header, root.ownerDocument);
    ul.appendChild(li);
  }
  root.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

export function undoPutBackInPreview(root: HTMLElement, item: LeftOutItem): boolean {
  const mark = root.querySelector(`[data-put-back="${cssEscape(item.id)}"]`);
  if (!mark) return false;
  const ul = mark.parentElement;
  mark.remove();
  if (ul && ul.tagName === "UL" && ul.children.length === 0) ul.remove();
  root.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

function hasData(src: WhatChangedSource | null | undefined): boolean {
  if (!src) return false;
  if (src.experience) return true;
  return Array.isArray(src.projects) && src.projects.length > 0;
}

function allRoles(src: WhatChangedSource): RoleChanges[] {
  return [...(src.experience?.roles ?? []), ...(src.projects ?? [])];
}

function collectRole(
  role: RoleChanges,
  where: "experience" | "project",
  projectIndex: number | null,
  notYours: KeptItem[],
  leftOut: LeftOutItem[],
  reworded: RewordedItem[],
  kept: KeptItem[],
) {
  for (const d of role.dropped) {
    leftOut.push({ kind: "leftOut", id: d.id, text: d.text, role: role.role, where, projectIndex });
  }
  for (const b of role.bullets) {
    if (b.status === "edited") {
      reworded.push({
        kind: "reworded",
        oldWords: b.master || b.from.join(" "),
        newWords: b.output || b.to.join(" "),
        master: b.master,
        output: b.output,
        role: role.role,
      });
    } else if (b.status === "kept" || b.status === "reverted") {
      kept.push({ kind: "kept", text: b.output || b.master, role: role.role });
    } else {
      notYours.push({ kind: "kept", text: b.output, role: role.role });
    }
  }
}

function foldHeader(h: string): string {
  return h.toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
}

function sameBullet(a: string, b: string): boolean {
  return a.replace(BULLET_LINE, "").trim() === b.replace(BULLET_LINE, "").trim();
}

function lastIndexOfBullet(list: string[], text: string): number {
  for (let i = list.length - 1; i >= 0; i--) if (sameBullet(list[i], text)) return i;
  return -1;
}

function isHeaderLine(line: string): boolean {
  const t = line.trim();
  if (!t || BULLET_LINE.test(t)) return false;
  if (t.startsWith("@@JOB@@")) return true;
  return HEADER_LINE.test(t);
}

function headerMatches(line: string, role: string): boolean {
  const t = line.trim();
  if (t.startsWith("@@JOB@@")) {
    const parts = t.replace("@@JOB@@", "").split("@@");
    return foldHeader(`${parts[0] ?? ""} | ${parts[1] ?? ""}`) === foldHeader(role) || foldHeader(parts[0] ?? "") === foldHeader(role);
  }
  return foldHeader(t) === foldHeader(role);
}

function roleRange(lines: string[], role: string): { start: number; end: number } | null {
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!isHeaderLine(lines[i])) continue;
    if (start === -1 && headerMatches(lines[i], role)) start = i;
    else if (start !== -1) return { start, end: i };
  }
  return start === -1 ? null : { start, end: lines.length };
}

function insertExperienceBullet(experience: string, role: string, text: string): string {
  const lines = experience.split("\n");
  const range = roleRange(lines, role);
  if (!range) return experience;
  let insertAt = range.end;
  while (insertAt > range.start + 1 && !lines[insertAt - 1].trim()) insertAt--;
  const bullet = BULLET_LINE.test(text) ? text : `• ${text}`;
  lines.splice(insertAt, 0, bullet);
  return lines.join("\n");
}

function removeExperienceBullet(experience: string, role: string, text: string): string {
  const lines = experience.split("\n");
  const range = roleRange(lines, role);
  if (!range) return experience;
  for (let i = range.end - 1; i > range.start; i--) {
    if (sameBullet(lines[i], text)) {
      lines.splice(i, 1);
      return lines.join("\n");
    }
  }
  return experience;
}

function makeBullet(doc: Document, item: LeftOutItem): HTMLLIElement {
  const li = doc.createElement("li");
  li.className = "cvBullet";
  li.setAttribute("data-polish", "bullet");
  li.setAttribute("data-put-back", item.id);
  li.textContent = item.text.replace(BULLET_LINE, "").trim();
  return li;
}

function sectionKids(root: HTMLElement, name: string): HTMLElement[] {
  const kids = Array.from(root.children) as HTMLElement[];
  const start = kids.findIndex((el) => el.tagName === "H2" && (el.textContent || "").trim().toLowerCase() === name);
  if (start === -1) return [];
  let end = kids.length;
  for (let i = start + 1; i < kids.length; i++) {
    if (kids[i].tagName === "H2") { end = i; break; }
  }
  return kids.slice(start + 1, end);
}

function previewHeader(el: HTMLElement): string {
  const role = (el.querySelector(".cvJobRole")?.textContent || "").trim();
  const date = (el.querySelector(".cvJobDate")?.textContent || "").trim();
  return [role, date].filter(Boolean).join(" | ");
}

function experienceHeader(root: HTMLElement, role: string): HTMLElement | null {
  for (const el of sectionKids(root, "experience")) {
    if (el.classList.contains("cvJobHeader") && foldHeader(previewHeader(el)) === foldHeader(role)) return el;
  }
  return null;
}

function bulletsAfter(header: HTMLElement, doc: Document): HTMLUListElement {
  let n: Element | null = header.nextElementSibling;
  let lastUl: HTMLUListElement | null = null;
  while (n && n.tagName !== "H2" && !(n as HTMLElement).classList?.contains("cvJobHeader")) {
    if (n.tagName === "UL") lastUl = n as HTMLUListElement;
    n = n.nextElementSibling;
  }
  if (lastUl) return lastUl;
  const ul = doc.createElement("ul");
  header.insertAdjacentElement("afterend", ul);
  return ul;
}

function projectWrap(root: HTMLElement, item: LeftOutItem): HTMLElement | null {
  const wraps = sectionKids(root, "projects").filter((el) => el.hasAttribute("data-proj-index"));
  const want = foldHeader(item.role);
  const titleOf = (el: HTMLElement) => foldHeader(el.querySelector(".cvProjTitle")?.textContent || el.querySelector(".cvJobRole")?.textContent || "");
  const same = (el: HTMLElement) => { const t = titleOf(el); return !!t && !!want && (t === want || t.startsWith(want) || want.startsWith(t)); };
  // The name decides: after a swap the same place can hold another project.
  const at = wraps.find((el) => item.projectIndex !== null && el.getAttribute("data-proj-index") === String(item.projectIndex));
  if (at && (same(at) || !titleOf(at) || !want)) return at;
  return wraps.find(same) ?? null;
}

function cssEscape(id: string): string {
  return id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
