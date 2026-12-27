"use server";

import { registerNote } from "@/lib/sponsorRegister";

export async function lookupRegisterNotes(companies: string[]): Promise<Record<string, string | null>> {
  const notes: Record<string, string | null> = {};
  for (const company of companies) {
    const name = company.trim();
    if (!name || name in notes) continue;
    notes[name] = registerNote(name);
  }
  return notes;
}
