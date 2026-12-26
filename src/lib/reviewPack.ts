const prompt = "Review this CV and cover letter against the job. Score each out of 10. List the five most useful fixes as before -> after. Use only facts already in the CV; never invent any. Say apply, fix first or skip.";
const failure = "We could not prepare this. Copy the CV yourself.";
type Contact = Partial<Record<"name" | "phone" | "email" | "location" | "address" | "postalAddress" | "linkedin" | "github" | "website" | "printedName", string | null>>;
type Documents = { cv: string; letter?: string | null; printedName?: string };

function literal(value: string) {
  return value.trim().split(/\s+/).map(part => part.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&")).join("\\s+");
}

// Keep phone separators on a single line so adjacent dates and counts stay separate.
const ukPhone = /(\b(?:\d{1,2}[-.]\d{1,2}[-.]\d{4}|\d{4}[-.]\d{1,2}[-.]\d{1,2})\b)|(?<![\d.])(?:\(?(?:\+?44|0044)\)?(?:[ \t\u00a0\u202f().-]*0)?|\(?0)(?:[ \t\u00a0\u202f().-]*\d){9,10}(?!\d)/g;
const postcode = /\b(?:GIR\s*0AA|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/gi;
// Street names are capitalised. "3 juniors and helped drive" is a CV line, not an address.
const street = /\b(?:(?:[Ff]lat|[Uu]nit|[Aa]partment|[Aa]pt)\s*[\w-]+,?\s*)?\d+[a-z]?(?:-\d+)?[ \t]+(?:\p{Lu}[\p{L}'’.-]*[ \t]+){1,4}(?:Road|Rd|Street|St|Lane|Ln|Avenue|Ave|Way|Close|Drive|Dr|Crescent|Court|Square|Place|Terrace|Gardens|Grove|Park|Boulevard|Mews|Row|Walk|Hill)\b\.?(?:,[ \t]*[\p{L}'’-]+(?:[ \t]+[\p{L}'’-]+){0,2}(?=,?[ \t]*(?:[A-Z]{1,2}\d|$|[|•]))){0,2}/gmu;

function clean(text: string, contact: Contact | null) {
  const names = [contact?.name, contact?.printedName].flatMap(name => name?.trim() || []);
  const parts = names.flatMap(name => name.split(/\s+/)).filter(part => part.length > 2);
  const personal = (site: string) => /\.(?:dev|me|site|xyz|info|design|online|portfolio)(?:\/|$)/i.test(site) ||
    parts.some(part => site.toLowerCase().includes(part.toLowerCase()));
  let out = text
    .replace(/\b(?:postal |home )?address\s*:[^\n|•;]*/gi, "")
    .replace(/(?:mailto:)?[^\s<>()|,;]+@[^\s<>|,;]+/gi, "")
    .replace(/(?:https?:\/\/|www\.|(?:[\w-]+\.)*(?:linkedin\.com|github\.com|gitlab\.com|bitbucket\.org)\b)[^\s<>|]*/gi, "")
    // Keep products and employers such as ASP.NET, Socket.io and Booking.com.
    .replace(/\b(?:[\w-]+\.)+[a-z]{2,}\b(?:\/[^\s<>|]*)?/gi, site => personal(site) ? "" : site);
  for (const key of ["postalAddress","address","location","email","website","linkedin","github"] as const) {
    const value = contact?.[key]?.trim();
    // A town alone is not an address, and the job needs it.
    if (value && (key !== "location" || /\d|,(?!\s*(?:UK|United Kingdom|England|Scotland|Wales|Northern Ireland)\s*$)/i.test(value))) out = out.replace(new RegExp("(?<![\\p{L}\\d])"+literal(value)+"(?![\\p{L}\\d])","giu"), "");
  }
  out = out.replace(ukPhone, (_, date) => date ?? "");
  const digits = contact?.phone?.replace(/\D/g,"").replace(/^(?:0044|44|0)0?(?=\d{10}$)/, "");
  if (digits && digits.length >= 7) {
    const phone = digits.split("").join("[ \\t().-]*");
    out = out.replace(new RegExp("(?<!\\d)\\(?\\+?"+phone+"(?!\\d)","g"), "");
  }
  out = out.replace(street,"").replace(postcode,"");
  for (const name of names) {
    out = out.replace(new RegExp("(?<![\\p{L}\\d])"+literal(name)+"(?![\\p{L}\\d])","giu"), "the candidate");
  }
  // A letter is often signed with one name.
  for (const part of parts) out = out.replace(new RegExp("^[ \\t]*"+literal(part)+"[,.]?[ \\t]*$","gimu"), "the candidate");
  return out.replace(/^[ \t|·•,]+$|[ \t]+$/gm,"").replace(/\n{3,}/g,"\n\n").trim();
}

export function reviewPack(job: string, cv: string, letter: string | null | undefined, contact: Contact | null) {
  if (!cv?.trim()) return null;
  const body = clean(cv,contact);
  if (!body) return null;
  const note = clean(letter ?? "",contact);
  return [prompt, "JOB\n"+clean(job,contact), "CV\n"+body, ...(note ? ["LETTER\n"+note] : [])].join("\n\n");
}

export async function copyReview(job: string, read: () => Documents, contact: Contact | null, write: (text:string)=>Promise<void>) {
  try {
    const {cv,letter,printedName} = read();
    const pack = reviewPack(job,cv,letter,{...contact, printedName: printedName || contact?.printedName});
    if (!pack) return failure;
    await write(pack);
    return "Copied without your name or contact details.";
  } catch {
    return failure;
  }
}
