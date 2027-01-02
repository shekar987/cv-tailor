// The section headings people really use on a CV, in any case. One list, so the
// CV reader and the letter reader agree on where the paid work starts and ends.
// Until 28 Dec only "Experience", "Work experience" and "Professional experience"
// were known: a CV that says "Employment history" lost every job on the free route.

export type Section = "profile" | "work" | "projects" | "other";

const LISTS: readonly [Section, RegExp][] = [
  ["profile", /^(?:(?:professional|personal|career|executive) )?(?:summary|profile|statement|objective)$|^about(?: me)?$/i],
  ["work", /^(?:(?:work|professional|relevant|employment|career|industry|other|additional|further|earlier|paid|clinical|teaching|nursing|retail|commercial|practical|previous|recent)(?: (?:and|&) [a-z]+)? )?(?:experience|history|employment)(?: history)?$|^(?:employment|work|career) (?:record|background)$|^professional background$/i],
  ["projects", /^(?:(?:personal|selected|technical|key|academic|university|side|recent|relevant|notable|software|data|group|portfolio) )*projects?(?: (?:experience|work))?$/i],
  ["other", /^(?:(?:technical|key|core|professional|other|additional|relevant|it|soft|hard|language|computer|digital|transferable|clinical|personal|academic|functional) )*(?:education|skills?|competenc(?:y|ies)|certifications?|certificates?|qualifications?|awards?|honou?rs|achievements?|interests?|hobbies|languages?|references?|publications?|volunteering|volunteer|(?:volunteer|voluntary|unpaid|community|charity) (?:experience|work|service|roles?)|hackathons?|training|courses?|coursework|modules|activities|leadership|information|memberships?|licen[cs]es?|registrations?|extracurricular(?: activities)?|positions of responsibility|tools|technologies|links|contact|declaration|patents|conferences)(?: (?:and|&) [a-z ]+)?$/i],
];
const BULLET = /^\s*(?:[-*•▪◦–·‣●○■□➢►✓]|\d{1,2}[.)])\s+/;

export function sectionOf(line: string): Section | null {
  if (line.length > 60 || BULLET.test(line)) return null;
  const said = line.replace(/^[#*_\s]+|[#*_:\s]+$/g, "").replace(/\s+/g, " ");
  if (!said || said.split(" ").length > 5) return null;
  return LISTS.find(([, re]) => re.test(said))?.[0] ?? null;
}
