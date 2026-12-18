// Maps a user Profile → concrete answers for each known field key.
// Import-free, pure (no DOM).

import type { FieldKey, Profile } from "./types.ts";

export type AnswerMap = Partial<Record<FieldKey, string>>;

/** Build a lookup of field-key → answer string from the user's saved profile. */
export function buildAnswerMap(profile: Profile): AnswerMap {
  const map: AnswerMap = {};

  if (profile.firstName) map["first_name"] = profile.firstName;
  if (profile.lastName) map["last_name"] = profile.lastName;
  if (profile.email) map["email"] = profile.email;
  if (profile.phone) map["phone"] = profile.phone;
  if (profile.location) map["location"] = profile.location;
  if (profile.linkedin) map["linkedin"] = profile.linkedin;
  if (profile.github) map["github"] = profile.github;
  if (profile.website) map["website"] = profile.website;
  // portfolio falls back to website when no dedicated portfolio URL
  if (profile.website) map["portfolio"] = profile.website;
  if (profile.noticePeriod) map["notice_period"] = profile.noticePeriod;

  return map;
}

/** Look up an answer for a given field key; returns null when unknown. */
export function getAnswer(map: AnswerMap, key: FieldKey): string | null {
  return map[key] ?? null;
}

/** True when we have a concrete answer ready (no AI or user input needed). */
export function hasAnswer(map: AnswerMap, key: FieldKey): boolean {
  return getAnswer(map, key) !== null;
}
