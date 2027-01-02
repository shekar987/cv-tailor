import { checkClaims, normalizeClaims, raiseGuesses } from "../claims.ts";
import { buildEvidenceMap, graftRules } from "../evidenceMap.ts";
import { parseJdKeywords } from "../smartMatch.ts";

export function safeDraft(text: string, cv: string, saved: string[], claims?: unknown) {
  if (!cv.trim() || !text.trim() || text.length > 2000) return false;
  const registry = raiseGuesses(normalizeClaims(claims), cv);
  const keywords = parseJdKeywords(text);
  const tools = [
    ...(text.match(/\b[A-Z][a-zA-Z0-9+#.]+\b/g) ?? []).filter((s) => s.length > 1),
    ...keywords.required,
    ...keywords.preferred,
    ...keywords.general,
  ];
  const evidence = buildEvidenceMap(
    {
      role_title: "",
      required_skills: tools,
      nice_to_have_skills: [],
      top_15_ats_keywords: [],
      key_responsibilities: [],
    },
    cv,
    null,
    registry,
  );
  const result = checkClaims(
    [{ where: "cv", text, experience: text }],
    registry,
    [cv, ...saved],
    graftRules(evidence),
  );
  return !result.numberViolations.length && !result.skillViolations.length;
}
