// Questions the applicant must read themselves before a form goes out, whatever was saved
// before. "Apply in one click" stops on every one of them. Written against real UK forms:
// when in doubt it stops, but a question about a tool or a sector is not one of these.

/** Short forms that only mean a clearance in capitals: "SC cleared", never "BSc". */
const CLEARANCE = /\b(?:SC|DV|eDV|CTC|BPSS|NPPV\d?|STRAP)\b/;
const NAMED_ACCOUNT = /\b(git ?hub|git ?lab|bitbucket|stack ?overflow|kaggle|hugging ?face|linkedin|twitter|leetcode)\b/i;

const KINDS: readonly [RegExp, string][] = [
  [/\b(convict\w*|criminal\w*|offen[cs]es?|offend\w*|unspent|cautions?|cautioned|arrest\w*|charged (?:with|for|by)|(?:pending|criminal|outstanding) charges?|charges? (?:pending|against)|police (?:record|check|investigation)|prosecut\w*|dbs|disclosure and barring|barred|bankrupt\w*|insolven\w*|ccjs?|county court|court (?:order|judge?ment|proceeding)s?|individual voluntary|iva|litigation|lawsuit|tribunal|disciplinary|dismissed|gross misconduct|asked to (?:leave|resign)|under (?:\w+ )?investigation|investigated)\b/i, "a legal question"],
  [/\b(sanction\w*|vett(?:ed|ing)|clearances?|security[ -]cleared|politically exposed|pep|export controls?|embargo\w*|(?:background|credit|security|reference|financial|identity|pre-?employment|right to work) (?:checks?|checking|screening)|screening|references? (?:checks?|be taken|from))\b/i, "a checks question"],
  [/\b(?:lived|living|reside[ds]?|residing|resident|residen(?:ce|cy))\b.*\b(?:\d+|three|five|ten|continuous\w*|consecutive|last|past)\b.*\byears?\b|\b(?:\d+|three|five|ten|last|past)\b.*\byears?\b.*\b(?:lived|living|reside[ds]?|resident|residen(?:ce|cy))\b/i, "a residence question"],
  [/\b(conflicts? of interest|non-?compet\w*|non-?solicit\w*|restrictive covenants?|post-?termination|(?:contractual|legal|employment) restrictions?|directorships?|outside (?:interests?|employment|activities)|other employment|secondary employment|gifts? (?:or|and) hospitality)\b|\b(?:relat(?:ed|ives?|ions?|ionships?)|family member|friends?|know (?:anyone|someone|anybody))\b.*\b(?:employ\w*|staff|directors?|works? (?:at|for|here|with)|working (?:at|for|here|with)|colleagues?|clients?|officials?)\b/i, "a conflict of interest question"],
  [/\b(medical (?:conditions?|history|questionnaire|examinations?|checks?|issues?)|medication|health (?:conditions?|issues?|problems?|questions?|declaration|status|history)|(?:mental|physical) health|long[- ]term condition|impairments?|illness\w*|sickness|sick (?:days|leave)|disab\w*|pregnan\w*|adjustments?|(?:reasonable|any|special|require|need) accommodations?|accommodations? (?:for|to|during|at) (?:the |your |an? )?(?:interview|assessment|application|recruitment|process|work)|neurodiver\w*)\b/i, "a health question"],
  [/\b(passport|national insurance|ni (?:number|no)\b|nino|utr|unique taxpayer|share code|brp|biometric|residence permit|national (?:id|identity|identification)|(?:id|identity|document|visa|reference|licen[cs]e|payroll|account) (?:card )?number|social security|(?:date|year|country|place|city|town) of birth|birth ?(?:date|day|place)|d\.?o\.?b|how old are you|your age|nationalit\w*|citizenships?|citizen|marital status|maiden name|bank (?:account|details|statements?|name)|sort code|iban)\b/i, "a question about your identity"],
  [/\b(password|passcode|create (?:an |your )?account|security question)\b|\buser ?(?:name|id)\b/i, "an account question"],
  [/\b(robot|captcha|are you (?:a |an )?(?:real )?(?:human|bot|person|ai)|human being|(?:\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last) (?:word|letter|character)|code ?word|secret (?:word|phrase|code)|pass ?phrase|(?:type|enter|write|include|copy) (?:the |this |in the )?(?:following )?(?:word|number|phrase|code|answer|text)|(?:word|phrase|code) (?:from|in|hidden in) (?:the|this|our) (?:advert|ad|job|description|posting|page)|leave (?:this|it) (?:field )?(?:blank|empty)|do not (?:fill|complete|answer))\b/i, "a check that a person is answering"],
  [/\bwhat(?:'s|’s| is)? (?:the (?:sum|answer|result) (?:of|to) )?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) ?(?:[+x×*÷/-]|plus|minus|times|and|add|multiplied by|divided by) ?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i, "a check that a person is answering"],
  [/\b(?:did|do|have|will|was|were|are|is)\b.*\b(?:ai|a\.i\.|artificial intelligence|chat ?gpt|gpt|copilot|claude|gemini|llms?|language models?)\b.*\b(?:appl\w+|answers?|cv|resume|cover letter|form|responses?|assessment|interview)\b|\b(?:did|have) you used?\b[^?]*\b(?:generative ai|chat ?gpt|gpt|ai|copilot|claude|gemini|llms?)\s*\??\s*$|\bai[- ](?:generated|written|assisted)\b|\b(?:written|completed|generated|assisted) (?:by|with|using) (?:generative )?(?:ai|chat ?gpt)\b|\bwithout (?:the )?(?:use|help|aid) of (?:generative )?(?:ai|chat ?gpt)\b/i, "a question about using AI for this application"],
  [/\b(declar\w*|certif(?:y|ies)|attest|swear|solemnly|i (?:can )?(?:confirm|warrant|guarantee|understand that|authori[sz]e)|hereby|signature|signed|sign (?:here|below)|e-?sign\w*|initials|type your (?:full )?name|(?:true|accurate|correct|complete|truthful)(?:,? (?:and|&) (?:true|accurate|correct|complete|truthful))+|to the best of my knowledge)\b/i, "a declaration"],
];

/** What kind of question this is, or null for an ordinary one. */
export function ownEyes(label: string): string | null {
  if (CLEARANCE.test(label)) return "a checks question";
  for (const [shape, kind] of KINDS) {
    if (!shape.test(label)) continue;
    if (kind === "an account question" && NAMED_ACCOUNT.test(label) && !/password|passcode/i.test(label)) continue;
    return kind;
  }
  return null;
}

const PRIVACY = /\b(privacy|gdpr|data protection|data consent|data processing|personal (?:data|information)|(?:my|your|candidate|applicant)(?: personal)? (?:data|information))\b/i;
/** Anything beyond "I have read how you use my data for this application". */
const BEYOND = /\b(terms|conditions|contract|true|accurate|correct|complete|truthful|declar\w*|certif\w*|references?|shar(?:e|ed|ing)|third[- ]part\w+|partners?|affiliates?|group companies|transfer\w*|united states|u\.?s\.?a?|abroad|overseas|outside|international\w*|marketing|newsletters?|promotion\w*|future|other (?:roles?|jobs?|opportunit\w+|vacanc\w+)|similar (?:roles?|jobs?)|talent|pool|retain\w*|retention|keep(?:ing)?|\d+|months?|years?|arbitrat\w*|record(?:ed|ing|ings)|automated|profiling|ai|artificial intelligence|interviews?|checks?|screening|contact (?:me|you)|sms|whatsapp|calls?|waive\w*|release|agreements?|updates?|news|alerts?|special categor(?:y|ies)|sensitive|health|biometric|indemnif\w*|liab\w*|social media|photo\w*|image|video)\b/i;
const OPENING = /^(?:(?:yes,? )?i (?:have |hereby )*(?:read|acknowledged?|agreed?|accept(?:ed)?|consent(?:ed)?|understood|understand|confirm)\b|by (?:ticking|checking|submitting|applying|clicking)\b|please (?:confirm|read|acknowledge|review|tick|accept)\b|do you (?:agree|consent|accept|acknowledge)\b|(?:[\w’'&.-]+ ){0,5}(?:privacy|data protection|gdpr|data consent|data processing)\b)/i;

/** A notice about the applicant's data for this application and nothing else, judged on the
 *  wording and on the option that would be picked. Unknown wording is the user's to accept. */
export function privacyOnly(label: string, value = "Yes") {
  const text = [label, /^(?:yes|i agree|i accept|i acknowledge|i consent|agree|accept|acknowledge)\.?$/i.test(value.trim()) ? "" : value].join(" ").replace(/\s+/g, " ").trim();
  return text.length <= 300 && OPENING.test(label.trim()) && PRIVACY.test(text) && !BEYOND.test(text);
}
