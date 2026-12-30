import { answer, elsewhere, normal, UK, VISA } from "../../../extension/src/lib/questions.ts";
import { normaliseQuestion, QUESTION_BANK } from "../answerBank.ts";
import { normalizeEligibility, type Eligibility } from "../knockouts.ts";
import type { Profile } from "../profile.ts";

export type ManualAnswer = {label:string; value:string|null; fix?:string; checkCountry?:boolean; /** A statement to confirm in the form itself. My CV cannot answer it. */ declare?:boolean};
/** A visa answer is about the UK. The extension's own reading says when a question may be about another country. */
const aboutUk = (label: string, ukJob: boolean) =>
  !!answer(label, {[normal(label)]:"saved"}, normalizeEligibility({}), ukJob);

/** Another country is named, or none is and the job may be anywhere. Not every question we cannot answer. */
const HERE = /\b(?:Northern Ireland|Student|Manchester|Birmingham|Leeds|Liverpool|Bristol|Sheffield|Newcastle|Nottingham|Leicester|Edinburgh|Glasgow|Aberdeen|Cardiff|Belfast|Cambridge|Oxford|Reading|Brighton|York)\b/g;
const countryUnclear = (label: string, ukJob: boolean) => {
  const plain = label.replace(HERE, "London");
  return elsewhere(plain) || (!ukJob && !UK.test(plain));
};

type Facts = Partial<Omit<Eligibility,"rightToWork">> & {rightToWork?:Pick<Eligibility["rightToWork"],"status">};

// The options on My CV, verbatim. Do not turn a visa status into a Yes or No.
const permission = {
  unknown: "",
  full: "Full right to work — permanent, no sponsorship ever needed",
  time_limited: "Time-limited visa — no sponsorship needed to start, will need it later",
  needs_sponsorship: "I need visa sponsorship",
};

export function manualAnswers(asks: {label:string; own?:boolean}[], decisions: {question:string;value:string}[],
  saved: Record<string,string>, person: Partial<Profile>, facts: Facts, ukJob = false): ManualAnswer[] {
  const details: Record<string,string|undefined> = {
    Name:person.name, Email:person.email, Phone:person.phone, Location:person.location,
    LinkedIn:person.linkedin, GitHub:person.github, Website:person.website,
  };
  const visa = permission[facts.rightToWork?.status ?? "unknown"];
  const general = {
    ...details, "Right to work in the UK":visa, "Salary expectation":facts.salaryExpectation,
    "Office days and commute":facts.officeDays, "What you owned at work":facts.ownedAtWork,
    "Available from":facts.availability?.status === "from" ? facts.availability.from : facts.availability?.status === "now" ? "Now" : null,
    "Full time":facts.canWorkFullTime === "yes" ? "Yes" : facts.canWorkFullTime === "no" ? "No" : null,
  };
  if (!asks.length) return [...Object.entries(general), ...Object.entries(saved).filter(([key])=>!key.startsWith("@"))]
    .flatMap(([label,value])=>value?.trim() ? [{label,value}] : []);

  const bank = new Map(Object.entries(general).map(([label,value])=>[normal(label),value]));
  bank.set("full name", person.name);
  bank.set("email address", person.email);
  bank.set("phone number", person.phone);
  return asks.map(({label,own}) => {
    const key = normal(label);
    const exact = decisions.find(d=>normal(d.question)===key)?.value;
    if (exact) return {label,value:exact};
    if (VISA.test(label) && !aboutUk(label, ukJob)) return countryUnclear(label, ukJob) ? {label,value:null,checkCountry:true} : {label,value:null,declare:true};
    if (own) return {label,value:null};
    // Parenthetical qualifiers can change units, country or duration.
    const kind = /[()]/.test(label) ? null : QUESTION_BANK[normaliseQuestion(label)];
    const fallback = kind === "salary_expectation" ? facts.salaryExpectation :
      kind === "office_days" ? facts.officeDays : kind === "owned_at_work" ? facts.ownedAtWork :
      kind === "full_time" ? general["Full time"] : kind === "start_date" ? general["Available from"] :
      kind && ["sponsorship","sponsorship_future","visa_details","right_to_work"].includes(kind) && (ukJob || VISA.test(label)) ? visa : null;
    const value = (Object.hasOwn(saved,key) && saved[key]) || bank.get(key) || fallback || null;
    const fix = /^(?:full name|name|email(?: address)?|phone(?: number)?|location|linkedin|github|website)$/.test(key)
      ? "/customize#your-details" : "/customize#eligibility";
    return {label,value,fix};
  });
}
