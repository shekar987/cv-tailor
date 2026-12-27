// The document a queued job's CV is printed from: the same details, links, labels,
// section order and page target as a CV made on Tailor. Until 27 Dec 2026 the queue
// printed the name alone, so an auto-apply CV had no email, projects or education.
import { documentLocation } from "../documentLocation.ts";
import { projectOrder } from "../dutyRank.ts";
import { graduateSectionOrder, isGraduateScheme } from "../graduateMode.ts";
import type { Eligibility } from "../knockouts.ts";
import { pageTargetFor, profileForDocument, type Preferences } from "../preferences.ts";
import { placeOriginals } from "../placedBullets.ts";
import type { Profile } from "../profile.ts";
import { projectLabels, withProjectLabels } from "../projectLabels.ts";
import { attachProjectLinks, projectKey } from "../projectLinks.ts";
import { applyRetiredToProfile, documentProjects } from "../retiredClaims.ts";

export type JobDocument = {
  profile: Profile;
  sectionOrder: unknown;
  targetPages: 1 | 2;
  formatStyle?: unknown;
  /** Kept first, by the project's place in the profile. */
  pinned: boolean[];
};

export function jobDocument(input: {
  profile: Profile | null;
  preferences: Preferences;
  eligibility: Eligibility;
  masterCv: string;
  role: string;
  jdText: string;
  workplace?: string;
  sectionOrder?: unknown;
  formatStyle?: unknown;
}): JobDocument | null {
  const { preferences: prefs, masterCv } = input;
  const base = profileForDocument(input.profile, prefs, input.eligibility);
  if (!base) return null;
  const rules = prefs.retiredClaims;
  const linked = attachProjectLinks(placeOriginals(masterCv, base.projects), prefs.projectLinks, [masterCv]);
  const projects = documentProjects(withProjectLabels(applyRetiredToProfile(linked, rules), projectLabels(masterCv)), rules);
  const graduate = isGraduateScheme(input.role, input.jdText) ? graduateSectionOrder(input.sectionOrder) : null;
  return {
    profile: {
      ...applyRetiredToProfile(base, rules),
      location: documentLocation(base.location, input.workplace ?? "", input.eligibility.location.relocateOk),
      projects,
    },
    sectionOrder: graduate?.changed ? graduate.order : input.sectionOrder,
    targetPages: pageTargetFor(prefs, {}),
    formatStyle: input.formatStyle,
    pinned: base.projects.map((p) => prefs.projectCards.some((c) => c.pinned && projectKey(c.name) === projectKey(p.name))),
  };
}

/** Whole projects in the order of the advert's duties. Names and bullets move together. */
export function orderJobProjects(doc: JobDocument, bullets: Record<string, string[]>, jdText: string): { document: JobDocument; projects: Record<string, string[]> } {
  const rows = doc.profile.projects;
  const order = projectOrder(rows.map((p, i) => ({ name: p.name, tech: p.tech, bullets: bullets[String(i)] ?? p.originalBullets, pinned: doc.pinned[i] })), jdText);
  return {
    document: { ...doc, profile: { ...doc.profile, projects: order.map((i) => rows[i]) }, pinned: order.map((i) => doc.pinned[i]) },
    projects: Object.fromEntries(order.flatMap((old, i) => (bullets[String(old)] ? [[String(i), bullets[String(old)]]] : []))),
  };
}
