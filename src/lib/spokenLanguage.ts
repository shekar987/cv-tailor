// The human languages an advert needs, other than English, and the ones a CV shows (JH-133).
// An application pack was once made for a job that needed a second language, with nothing said.
//
// Import-free, and careful in both directions. "German" alone proves nothing: it can be a
// market, a bank or an office. A language counts only beside words about speaking it, and only
// when what follows is not a noun it describes ("knowledge of German tax law"). A language the
// advert only hopes for is left out. Whether the user speaks it is never guessed from silence.

const NAMES = [
  "Arabic", "Bengali", "Bulgarian", "Cantonese", "Catalan", "Chinese", "Croatian", "Czech", "Danish", "Dutch", "English", "Estonian",
  "Farsi", "Finnish", "Flemish", "French", "German", "Greek", "Gujarati", "Hebrew", "Hindi", "Hungarian", "Icelandic", "Indonesian",
  "Italian", "Japanese", "Korean", "Latvian", "Lithuanian", "Malay", "Mandarin", "Norwegian", "Persian", "Polish", "Portuguese",
  "Punjabi", "Romanian", "Russian", "Serbian", "Slovak", "Slovenian", "Spanish", "Swahili", "Swedish", "Tagalog", "Tamil", "Telugu",
  "Thai", "Turkish", "Ukrainian", "Urdu", "Vietnamese", "Welsh",
];
const BY_LOWER = new Map(NAMES.map((n) => [n.toLowerCase(), n]));
const NAME = `(?:${NAMES.join("|")})`;
const ANY_NAME = new RegExp(`\\b${NAME}\\b`, "gi");
// One language, or a list of them read whole: "German, French or Spanish", "English/Spanish".
// Text is single-spaced first, so each gap is at most one space.
const LIST = new RegExp(`\\b${NAME}\\b(?: ?(?:,|/|&|-) ?(?:and ?/ ?or |and |or )?${NAME}\\b| (?:and ?/ ?or|and|or|plus|as well as) (?:either )?${NAME}\\b)*`, "gi");

// Words that may stand between "fluent" and the language: "fluent in both written and spoken German".
const LINK = "(?:in|of|both|and|or|the|a|an|at|to|with|either|written|spoken|verbal|oral|speaking|reading|writing|speaker|skills?|level|standard|business|working|professional|native|fluent|fluency|proficiency|knowledge|command|understanding|least|one|more|following|languages?|other|another|additional|second|2nd|foreign|multiple|several|major|eu\\d?|plus|eg|like|such|as|including|particularly|especially|for|example|european|english|communication|near|full|very|good|excellent|high|modern|swiss|brazilian)";
const STRONG_BEFORE = new RegExp(`\\b(?:fluen(?:t|cy|tly)|native|bilingual|trilingual|multilingual|proficien(?:t|cy)|conversational|mother[- ]tongue|spoken|command|business[- ]level|(?:[abc][12]))(?:[ :,()/-]{1,3}${LINK}){0,12}[ :,()/-]{1,3}$`, "i");
const WEAK_BEFORE = new RegExp(`\\b(?:business|professional|working|advanced|intermediate|excellent|strong|good|solid|written|verbal|knowledge|understanding)(?:[ :,()/-]{1,3}${LINK}){0,8}[ :,()/-]{1,3}$`, "i");
const SPEAK_BEFORE = /\b(?:speaks?|speaking|conversations?|communicat(?:e|es|ing)|convers(?:e|ing|ant)|correspond(?:ing)?|negotiate|interpret|translate|read|write|work)(?: (?:and|or|read|write|speak|understand|in|from|to|into|fluently|fluent|good|excellent|both|business|native|confidently|clearly|daily|regularly|at|least|one|of|the|following|languages?|these|either)){0,8}[ :(]{1,2}$/i;
const NEED_BEFORE = /\b(?:must have|must know|requires?|required:|essential:|you(?:'ll| will)? need|must be an?|must be)(?: an?| the)? ?$/i;
const LABEL_BEFORE = /^\W{0,3}(?:(?:required|essential|spoken|additional|key) )?languages?(?: (?:skills?|required|requirements?|needed))? ?[:-] ?$/i;

// "An additional European language (French, German)": no level is given, so the user is asked.
const EXTRA_BEFORE = /\b(?:additional|another|second|2nd|other|foreign|european)\b[^.;:]{0,30}\blanguages?\b(?: skills?)? ?[(:,-]{0,2} ?(?:(?:eg|ie|such as|like|including|for example|particularly|especially),? )?$/i;
const EXTRA_AFTER = /^,? (?:or|and) (?:an?other|any other|other|an additional) (?:[a-z]+ )?languages?\b/i;

const LEVEL = "(?:[abc][12]\\b|(?:jlpt )?n[1-5]\\b|fluent\\b|fluency\\b|native\\b(?! (?:app|apps|mobile|ios|android|cloud))|bilingual\\b|business[- ](?:level|fluent|standard)|mother[- ]tongue|proficien(?:t|cy)\\b|conversational\\b|speakers?\\b|speaking\\b|skills?\\b)";
const LEVEL_AFTER = new RegExp(`^(?: ?[(:,/-]{1,2} ?| )(?:language )?(?:is |must be |should be )?(?:at |to )?(?:an? )?(?:min(?:imum|\\.)? |at least )?(?:of )?(?:level )?${LEVEL}`, "i");
const NEED_AFTER = /^(?: ?[(-] ?| )(?:language )?(?:skills? )?(?:(?:is|are|will be) )?(?:both )?(?:an? )?(?:absolutely |strictly )?(?:required|essential|mandatory|must\b|must[- ]have|needed|necessary|compulsory|non-negotiable)/i;
// The language describes the next word unless that word can follow a language that is spoken.
const FREE_AFTER = /^(?:$| ?[.,;:!?)/(|–—]| ?- |-speak| (?:languages?|skills?|speakers?|speaking|fluency|proficiency|level|abilit(?:y|ies)|is|are|and|or|at|to|with|for|in|as|on|both|also|would|when|while|because|since|so|who|that|this|will|must|required|essential|mandatory|needed|preferred|desirable|plus|native|fluent|written|spoken|verbal|ideally|fluently|daily|well|every)\b)/i;
// "German-speaking customers", "German language market": about them, not about you.
const OTHERS_AFTER = /^[ -]?(?:language|speaking|speakers?)?[ -]?(?:and [a-z]+ )?(?:customers?(?! (?:support|service|success|care|experience|operations))|clients?(?! (?:support|services?|success|manager))|markets?|countr(?:y|ies)|regions?|users?|audiences?|communit(?:y|ies)(?! (?:officer|manager|lead|worker))|territor(?:y|ies)|colleagues?|teams?|partners?|stakeholders?|students?|patients?|candidates? pool|lessons?|class(?:es)?|courses?|tuition|training|exams?|content|versions?|websites?|documents?|data|text|models?)\b/i;
// "French-speaking enterprise and mid-market customers"
const OTHERS_LATER = /^[ -]?(?:language|speaking)[ -](?:(?!(?:to|who|for|with|in|on|at)\b)[\w-]+ ){0,4}(?:customers|clients|prospects|accounts|partners|users|markets|restaurants)\b/i;
const DEMONYM_AFTER = /^(?: (?:and|or|&) |, ?|\/)(?:Swiss|Austrian|Belgian|British|American|European|Irish|Scottish|Nordic|Asian|African|Australian|Canadian|Indian|UK|US|EU)\b/;

const SOFT = "(?:(?:an? )?(?:strong |big |huge |real |distinct )?(?:plus\\b|bonus|advantage|asset|benefit\\b|nice[- ]to[- ]have)|(?:highly |strongly )?valued|preferred|preferable|desirable|desired|beneficial|advantageous|helpful|useful|welcome|optional|ideal\\b|good to have|great to have|not (?:required|essential|necessary|needed|mandatory|a requirement)|(?:isn't|aren't) (?:required|essential|necessary|needed))";
const SOFT_AFTER = new RegExp(`^(?:(?:(?! and (?!written|spoken))[^,;:.()]){0,60}?\\b${SOFT}| ?[,(–-]{1,2} ?(?:(?:but|while|although|though|this is|it is|is|are|also|highly|very|would be) ){0,3}${SOFT})`, "i");
const SOFT_BEFORE = /\b(?:ideally|preferabl[ey]|preferred|desirable|desired|nice[- ]to[- ]haves?|bonus(?: points)?|optional(?:ly)?|advantageous|a plus|not essential|great if|good if|helpful if|love it if|(?:skills?|languages?|are|is|highly) (?:welcome|valued|useful|helpful))\b[^.;]{0,100}$/i;
// "Helpful, not required: … or proficiency in German"
const SOFT_LABEL = /^\W*(?:helpful|useful|optional|desirable|desired|preferred|nice[- ]to[- ]have|bonus(?: points)?|not required|ideally)\b[^:.]{0,40}:/i;
const SOFT_ANYWHERE = /\b(?:nice[- ]to[- ]have|bonus points)\b/i;
const NOT_BEFORE = /\b(?:no|not|don't|doesn't|needn't|never|regardless of|with or without)\b(?! only\b)[^,;.]{0,40}$/i;
const REJECTS = /\b(?:consider|considered|proceed|progress|reject|rejected|accept|shortlist)\b/i;
const LEARN_BEFORE = /\b(?:learn(?:ing)?|improv(?:e|ing)|practi[sc](?:e|ing)|lessons?|class(?:es)?|courses?|tuition|become|teach(?:ing)?|support(?:s|ed)? for|translations?|locali[sz]\w+|available|versions?|documents?|content|website|app)\b[^,;.]{0,30}$/i;
// "A team of native Spanish speakers", "our founders are fluent in German".
const GROUP_BEFORE = /\b(?:teams?|groups?|community|communities|number|mix|network|hundreds|thousands|full|crowd|pool) of [^,;.]{0,30}$|\b(?:alongside|help(?:ing)?|serv(?:e|es|ing)|support(?:ing)?|work(?:ing)? with|meet|connect(?:s|ing)?) (?:our |the |many |some )?(?:fluent |native |bilingual )?$/i;
const THEM_BEFORE = /\b(?:our|we|us|the team|they|he|she|founders?|colleagues|customers|clients|users|people|staff|most of)\b[^,;.]{0,60}$/i;
const SEEK = /\b(?:looking for|seek(?:s|ing)?|need(?:s|ed)?|requir(?:e|es|ed)|hiring|recruit(?:s|ing)?|must|you|your|candidates?|applicants?|someone|essential|mandatory|search(?:ing)? for|wants?)\b/i;

export type LanguageUnit = {
  text: string;
  /** The line sits under a "nice to have" heading and does not say "must". */
  preferred?: boolean;
  /** The line sits under a "Languages" heading, so a bare "German" is about speaking it. */
  languageList?: boolean;
  /** A job title or another short line: "Graduate Analyst with Mandarin". */
  heading?: boolean;
};

const title = (name: string) => BY_LOWER.get(name.toLowerCase())!;
const tidy = (text: string) => text.replace(/\*\*|[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F]/gu, "").replace(/\be\.g\.?/gi, "eg").replace(/\bi\.e\.?/gi, "ie").replace(/[‘’]/g, "'").replace(/\s+/g, " ")
  .replace(/\bChinese (?=Mandarin\b|Cantonese\b)/gi, "").replace(/\b(Mandarin|Cantonese) \(?Chinese\b\)?|\bChinese \((Mandarin|Cantonese)\)/gi, "$1$2").trim();
// "Polish your CV" is a verb, and so is "polish" in small letters.
const isVerb = (name: string, after: string) =>
  /^polish$/i.test(name) && (name === "polish" || /^,? (?:and|your|the|up|our|it|this|every|each)\b(?! (?:English|German|French|Spanish|Ukrainian|Russian))/.test(after) && !/^ and (?:written|spoken)/.test(after));

// "English and German or French" needs [German or French]; "German, Italian, French" any of the
// three; "German and French" both. A group that offers English as a choice needs nothing.
function needGroups(list: string): string[][] {
  const all = /\band\b(?! ?\/ ?or)|&|\bplus\b|\bas well as\b/i;
  // "German, French and Italian": the commas stand for "and".
  const parts = /,/.test(list) && all.test(list) && !/\bor\b/i.test(list) ? list.split(/,|\band\b|&|\bplus\b/i) : list.split(new RegExp(all.source, "i"));
  const out: string[][] = [];
  for (const part of parts) {
    const names = [...new Set([...part.matchAll(ANY_NAME)].map((x) => title(x[0])))];
    const foreign = names.filter((n) => n !== "English");
    if (foreign.length && !(foreign.length < names.length && /\bor\b/i.test(part))) out.push(foreign);
  }
  return out;
}

/**
 * The languages this line needs, English left out. Each group is one need, and any language in a
 * group meets it: "fluent German or French" is [["German","French"]], "German and French" is
 * [["German"],["French"]]. Empty when the line needs none.
 */
export function requiredLanguages(unit: LanguageUnit): string[][] {
  const text = tidy(unit.text);
  const needs: string[][] = [];
  for (const m of text.matchAll(LIST)) {
    const at = m.index ?? 0;
    const names = [...m[0].matchAll(ANY_NAME)].map((x) => title(x[0]));
    const foreign = [...new Set(names.filter((n) => n !== "English"))];
    const groups = needGroups(m[0]);
    // "Fluent in English or German": English is enough, so nothing is left to ask.
    if (!groups.length) continue;
    const before = text.slice(Math.max(0, at - 120), at);
    const after = text.slice(at + m[0].length, at + m[0].length + 120);
    if (isVerb(m[0], after)) continue;

    const level = LEVEL_AFTER.test(after);
    const needed = NEED_AFTER.test(after);
    const free = FREE_AFTER.test(after) && !DEMONYM_AFTER.test(after);
    const strong = STRONG_BEFORE.test(before) || SPEAK_BEFORE.test(before) || NEED_BEFORE.test(before) || LABEL_BEFORE.test(before) ||
      (!!unit.heading && !after && / with $/.test(before)) ||
      // A title that ends "(German/English)".
      (text.length <= 90 && /\($/.test(before) && after === ")" && names.length > foreign.length);
    // "Strong German and international experience" is not about speaking German.
    const weak = WEAK_BEFORE.test(before) && !/^ (?:and|or|&) (?!written|spoken|verbal|oral|fluent)/i.test(after);
    const bare = !!unit.languageList && !before.trim() && free;
    // "Bilingual English/Spanish support agent": the job title may follow at once.
    const bilingual = /\b(?:bi|tri|multi)lingual[ :(,-]{0,3}(?:in )?$/i.test(before) && !DEMONYM_AFTER.test(after);
    if (!(level || needed || EXTRA_BEFORE.test(before) || EXTRA_AFTER.test(after) || bare || bilingual || (free && (strong || weak)))) continue;

    if (OTHERS_AFTER.test(after) || OTHERS_LATER.test(after) || LEARN_BEFORE.test(before) || GROUP_BEFORE.test(before)) continue;
    if (NOT_BEFORE.test(before) && !REJECTS.test(text)) continue;
    if (THEM_BEFORE.test(before) && !SEEK.test(before) && !needed) continue;
    // "(French, German, etc.) is a plus": what follows the bracket is about the language too.
    if (SOFT_AFTER.test(after.replace(/^[ ,]*(?:(?:etc\.?|other|\.{3}|…)[ ,]*\)?|\))/, "")) || SOFT_LABEL.test(text) || SOFT_AFTER.test(after) || SOFT_BEFORE.test(before) || SOFT_ANYWHERE.test(before)) continue;
    if (unit.preferred) continue;

    // "One of", "either", "a second language such as": any of them will do.
    const anyOne = /\b(?:one|either|another|second|2nd|additional|multiple|other)\b[^.;]{0,60}$/i.test(before) || EXTRA_AFTER.test(after);
    for (const need of anyOne ? [foreign] : groups)
      if (!needs.some((have) => have.join() === need.join())) needs.push(need);
  }
  return needs.slice(0, 6);
}

/** Cheap first look, so an advert with no such word costs one pass. */
export const namesALanguage = (text: string) => {
  for (const m of text.matchAll(ANY_NAME)) if (!/^english$/i.test(m[0])) return true;
  return false;
};

/** A line that says only a language, with or without a level: "German", "German (C1)". */
export const isLanguageLine = (text: string) =>
  new RegExp(`^${NAME}(?:[ :(,/-]{1,3}[a-z0-9 -]{1,24}\\)?)?$`, "i").test(text.slice(0, 80).trim());
export const LANGUAGES_HEADING = /^(?:(?:required|essential|spoken) )?languages?(?: (?:skills?|required|requirements?|needed))?:?$/i;

// ── The CV ───────────────────────────────────────────────────────────────────

const CV_WEAK = /\b(?:a1|a2|b1|b2|basic|beginner|elementary|limited|conversational|intermediate|learning|school|gcse|a[- ]level|some|studying)\b/i;
const CV_STRONG = /\b(?:c1|c2|fluent|native|bilingual|mother tongue|professional|business|full)\b/i;
const CV_SAYS_I = new RegExp(`(?:^|[^a-z])(?:fluent(?:ly)?(?: in)?|native|bilingual(?: in)?|speaks?|mother tongue:?) (?:both )?${NAME}\\b(?! ?-?(?:speaking|speakers?|customers?|clients?|teams?|users?))`, "i");

/** Languages the CV says the person speaks well. A low or unclear level is left out, so the user is asked. */
export function spokenLanguages(cvText: unknown): string[] {
  if (typeof cvText !== "string" || !namesALanguage(cvText)) return [];
  const found = new Set<string>();
  let listed = 0;
  for (const raw of cvText.split(/\r?\n/)) {
    const line = tidy(raw.slice(0, 400)).replace(/^[-•*·▪ ]{1,4}/, "");
    if (!line) continue;
    if (LANGUAGES_HEADING.test(line)) { listed = 8; continue; }
    const labelled = /^(?:spoken )?languages?(?: skills?)? ?[:|–-]/i.test(line);
    const inList = labelled || (listed > 0 && isListLine(line));
    listed = inList && !labelled ? listed - 1 : 0;
    const unclear = CV_WEAK.test(line);
    for (const part of line.split(/[,;|•]| and /)) {
      const names = [...part.matchAll(ANY_NAME)].map((x) => title(x[0]));
      if (!names.length || CV_WEAK.test(part)) continue;
      if (inList ? !unclear || CV_STRONG.test(part) : CV_SAYS_I.test(part)) names.forEach((n) => found.add(n));
    }
  }
  return [...found];
}
// Under a "Languages" heading: a line that opens with a language, not the next job or section.
const isListLine = (line: string) => new RegExp(`^(?:(?:fluent|native|basic|professional)(?: in)? )?${NAME}\\b`, "i").test(line);

const words = (names: string[], join: "or" | "and") =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${join} ${names[names.length - 1]}`;

/** What to ask the user about the needs their CV does not show, or null when it shows them all. */
export function languageQuestion(needs: string[][], speaks: readonly string[]): string | null {
  const open = needs.filter((need) => !need.some((n) => speaks.includes(n)));
  if (!open.length) return null;
  const list = words(open.map((need) => words(need, "or")), "and");
  const ask = open.length > 1 ? "Do you speak them?" : open[0].length > 1 ? "Do you speak one of them?" : "Do you speak it?";
  return `The advert asks for ${list}. ${ask}`;
}
