// Trading styles and legal names are separate exact keys. Keep meaningful words.
export function sponsorNames(input) {
  return input.toLowerCase().normalize("NFKC")
    .split(/\b(?:trading\s+as|t\s*\/\s*a)\b/u)
    .map(part => part.replace(/['’.]/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim().replace(/(?:^|\s+)(?:ltd|limited|plc|llp)$/u, "").trim())
    .filter(Boolean);
}
