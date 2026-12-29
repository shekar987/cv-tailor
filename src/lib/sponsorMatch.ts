import { sponsorNames } from "./sponsorNames.mjs";
import { sponsorAliases } from "./sponsorAliases.ts";

// `legalName` is set when the register has the employer under another name: show it,
// so the user can check that it is the same company.
export type SponsorMatch = { legalName?: string };

// What a UK arm adds to a group's name. Words such as "technologies" or "services"
// are not here: in the register they are usually somebody else's company. Nor are "group" and
// "holdings": "Protective Care Group" is not every "Protective Care". The checked table has those we know.
const UK_ARM = new Set(["uk", "gb", "united kingdom", "great britain", "europe", "emea", "uk and ireland", "uk ireland",
  "uk branch", "london branch", "uk holdings", "uk services", "uk operations"]);
const GENERAL = new Set(["the", "a", "of", "and", "for", "in", "co", "company", "group", "holdings", "services"]);
// A word in more register names than this says little about whose company it is. "Combined Services GB"
// often has that name because "Combined Services" was somebody else.
const RARE = 5;
// Ordinary words that are "<word> UK" on the register today. Another company can easily have the bare name.
const ORDINARY = new Set(("accuracy alphonso anomaly antithesis auberge bandstand basswood bertha bloods bullish carpus cashflows centroid centrum "
  + "cochlear coleridge commend contagious convene corgi deconstruct deputy duress explorer figment forage fount generics globetrotters goulds grandstand "
  + "headstrong hydrosphere inhabit innkeeper interworks jokey kukri laced lenience locality loungers luminal marvelous melvins millennia minibar "
  + "mnemonic monolith nibbles numerator ouster paddlers parser partly peerless plenary prodigious proponent rajab rational salesroom sapiens "
  + "schindlers scuffs sequent situation spaceships stormy straddle symbiotics takeoff unseen vaccination whippet wolverine worldview").split(" "));
const UK_FORM = / (?:ltd|limited|plc|llp|cic|cio)$/;
const FOREIGN_FORM = / (?:inc|incorporated|llc|corp|corporation|gmbh|pbc)$/;
const CAPITALS = new Set(["uk", "gb", "gbr", "ga", "emea", "ai", "na", "nv", "ab", "ag", "lp", "hq", "gfs", "cb", "bt", "hsbc", "ubs", "sap"]);
const SPELLING: Record<string, string> = { ankarai: "AnkarAI", jpmorgan: "JPMorgan", moonpigcom: "Moonpig.com", paddlecom: "Paddle.com",
  qmetric: "QMetric", sonarsource: "SonarSource", trainlinecom: "Trainline.com" };
const SMALL = new Set(["and", "of", "for", "in"]);

/** `names` must be sorted, as scripts/refresh-sponsor-register.mjs writes them. */
export function createSponsorMatcher(names: readonly string[]) {
  const exact = new Set(names);
  let uses: Map<string, number> | undefined;

  // In how many register names each word appears. Built once, on the first name that needs it.
  function count(word: string) {
    if (!uses) {
      uses = new Map();
      for (const name of names) for (const w of new Set(name.split(" "))) uses.set(w, (uses.get(w) ?? 0) + 1);
    }
    return uses.get(word) ?? 0;
  }

  const distinctive = (words: string[]) =>
    words.some(word => word.length > 2 && !GENERAL.has(word) && !ORDINARY.has(word) && count(word) <= RARE);

  // Every register name that is `name` and then more words. A binary search in the sorted list.
  function longerNames(name: string) {
    const prefix = name + " ";
    let low = 0, high = names.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (names[middle] < prefix) low = middle + 1; else high = middle;
    }
    let end = low;
    while (end < names.length && names[end].startsWith(prefix)) end++;
    return names.slice(low, end);
  }

  // The register has the UK arm of this name, and nobody else there uses the name.
  function ukArm(name: string): string | undefined {
    const words = name.split(" ");
    const single = words.length === 1;
    // Four letters are too often the initials of two different organisations.
    if (single && name.length < 5 || !distinctive(words)) return;
    const found = longerNames(name);
    if (!found.length || single && count(name) !== found.length + (exact.has(name) ? 1 : 0)) return;
    const added = (legal: string) => legal.slice(name.length + 1);
    if (!found.every(legal => UK_ARM.has(added(legal)))) return;
    return found.find(legal => added(legal) === "uk") ?? found[0];
  }

  // "The University of Oxford" and "University of Oxford". Never one word: "The Ramp" is not Ramp.
  function article(name: string): string | undefined {
    const bare = name.replace(/^the /, "");
    const words = bare.split(" ");
    if (words.length < 2 || words.length < 3 && !distinctive(words)) return;
    return [bare, "the " + bare].find(other => other !== name && exact.has(other));
  }

  function related(name: string): string | undefined {
    const other = article(name);
    // An advert that gives a full UK legal name means that company, not a similar one.
    if (other || UK_FORM.test(name)) return other;
    const home = name.replace(FOREIGN_FORM, "");
    const alias = sponsorAliases.get(name) ?? sponsorAliases.get(home);
    if (alias && exact.has(alias)) {
      // "Harvey LLC" is a full legal name too. It is Harvey AI only if nobody else here is called Harvey.
      const others = home !== name && !sponsorAliases.has(name) && longerNames(home).some(legal => legal !== alias);
      return others ? undefined : alias;
    }
    return ukArm(home);
  }

  return function match(company: string): SponsorMatch | null {
    const keys: string[] = sponsorNames(company);
    if (keys.some(key => exact.has(key))) return {};
    const full = withoutShortName(company);
    const fullKeys: string[] = full ? sponsorNames(full) : [];
    let legal = fullKeys.find(key => exact.has(key));
    // sponsorNames drops Ltd, so ask the text itself, however it is written: "Ltd", "L.T.D.", "(Ltd)".
    // "Smith Foods t/a Harvey" is Smith Foods, so a trading name gets no guess either.
    const legalForm = keys.length > 1 || UK_FORM.test(
      (full ?? company).toLowerCase().replace(/['’.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim());
    for (const key of [...fullKeys, ...keys]) legal ??= legalForm ? article(key) : related(key);
    return legal ? { legalName: written(legal, company) } : null;
  };
}

// "London School of Economics and Political Science (LSE)" without its own initials.
// Any other text in brackets may be part of the legal name, so it stays.
function withoutShortName(company: string): string | null {
  const text = company.trim();
  const open = text.lastIndexOf("(");
  if (open < 1 || !text.endsWith(")") || text.length - open > 12) return null;
  const short = text.slice(open + 1, -1).toLowerCase();
  const full = text.slice(0, open).trim();
  const words = full.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const initials = (skip: Set<string>) => words.filter(word => !skip.has(word)).map(word => word[0]).join("");
  const fits = short.length > 1 && [new Set<string>(), new Set(["the"]), new Set([...SMALL, "the"])]
    .some(skip => initials(skip).startsWith(short));
  return fits ? full : null;
}

// The register copy is in lower case. Use the employer's own capitals where we have them.
function written(legal: string, company: string) {
  const own = new Map(company.split(/\s+/).filter(word => word !== word.toLowerCase())
    .map(word => [sponsorNames(word)[0], word.replace(/^[^\p{L}\p{N}]|[^\p{L}\p{N}]$/gu, "")]));
  return legal.split(" ").map((word, i) => own.get(word) ?? SPELLING[word]
    ?? (CAPITALS.has(word) ? word.toUpperCase() : i && SMALL.has(word) ? word : word[0].toUpperCase() + word.slice(1))).join(" ");
}
