import { detectGates } from "./knockouts.ts";
import { titleIn, type Advert } from "./agent/visitorCheck.ts";
import { advertEmployer } from "./advertEmployer.ts";

const topics = ["sponsorship", "clearance", "language", "licence", "years", "degree"] as const;
type Topic = typeof topics[number];
const labels = {
  clearance: "Security clearance", language: "Language", licence: "Licence or qualification",
  years: "Years of experience", degree: "Degree",
};
const visa = { unavailable: "No visa sponsorship", available: "They can sponsor a visa", unstated: "Right to work" };
type Row = { topic: Topic; label: string; quote: string };

function read(text: string, title?: string) {
  const gates = detectGates(title ? title + "\n" + text : text, { publicList: true });
  const rows: Row[] = [];
  for (const topic of topics) {
    const matches = gates.filter(g => g.category === topic);
    const gate = matches.find(g => g.strictness === "must") ?? matches[0];
    if (!gate) continue;
    const name = topic === "sponsorship" ? visa[gate.value.kind === "sponsorship" ? gate.value.sponsorship : "unstated"] : labels[topic];
    rows.push({ topic, label: name + (gate.strictness === "preferred" ? " (nice to have)" : ""), quote: gate.requirement });
  }
  const silent: string[] = [];
  if (!gates.some(g => g.value.kind === "sponsorship" && g.value.sponsorship !== "unstated")) silent.push("visa sponsorship");
  if (!rows.some(r => r.topic === "years")) silent.push("years of experience");
  return { rows, silent };
}

export function advertRules(text: string, title?: string) {
  return read(text, title).rows;
}

export function checkAdvert({ text, title, company }: Advert) {
  const role = title || titleIn(text);
  const employer = company || advertEmployer("", "", text, role);
  return { title: role || "Job advert", ...(employer ? { company: employer } : {}), ...read(text, title) };
}
export type PublicCheck = ReturnType<typeof checkAdvert>;
