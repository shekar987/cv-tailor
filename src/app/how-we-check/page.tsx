import type { ReactNode } from "react";
import LegalShell from "../LegalShell";
import { publicMeta } from "@/lib/publicMeta";
import { registerDate } from "@/lib/sponsorRegister";
import { VISA_PAY, VISA_PAY_LESS, VISA_PAY_LESS_URL, VISA_PAY_READ_ON, VISA_PAY_URL } from "@/lib/visaSalary";

export const metadata = publicMeta({
  title: "How we check",
  description: "What each Jobhuntz check reads, what it cannot tell, and what it never does.",
  path: "/how-we-check",
});

type Check = { name: string; reads: ReactNode; cannotTell: string; never: string };

const pounds = (n: number) => "£" + n.toLocaleString("en-GB");

// Each line describes what the code does today: lib/knockouts, lib/sponsorRegister,
// lib/visaSalary, lib/formCheck, lib/claims with lib/claimsHold, lib/retiredClaims and lib/atsMatch, in that order.
// When a check changes, change its line in the same commit (tests/homeHonesty).
function checks(registerCopy: string | null): Check[] {
  return [
    {
      name: "Eligibility conditions",
      reads:
        "what the advert says about right to work, security clearance, years of experience, location, degree, graduation date, licences, languages and contract type, against your answers on My CV.",
      cannotTell: "what the advert leaves out, or how strict the employer is.",
      never: "guesses an answer you have not given. You check it.",
    },
    {
      name: "Sponsor register",
      reads: `the company's name or legal name in our copy of the UK sponsor register${registerCopy ? ` (${registerCopy})` : ""}, if you need a visa sponsor now or later.`,
      cannotTell: "whether this job comes with sponsorship. The company may be listed under another legal name.",
      never: "changes the verdict.",
    },
    {
      name: "Pay and visas",
      reads: (
        <>
          for the same people, the advert&apos;s basic yearly pay. A Skilled Worker visa usually needs <a href={VISA_PAY_URL}>{pounds(VISA_PAY)}</a>,{" "}
          for some people <a href={VISA_PAY_LESS_URL}>{pounds(VISA_PAY_LESS)}</a> (GOV.UK, {VISA_PAY_READ_ON}).
        </>
      ),
      cannotTell: "unstated pay, or the job's going rate, which may be higher. Health and education have other rules.",
      never: "says you will or will not get a visa.",
    },
    {
      name: "The application form",
      reads: "the employer's questions, for jobs added with a Greenhouse link, against your saved answers.",
      cannotTell: "how the employer uses your reply. Most other job boards share no forms.",
      never: "answers for you, or reads diversity or criminal-record questions.",
    },
    {
      name: "Claims in your CV and letter",
      reads: "numbers and tools against your main CV and project list. Job titles, employers, dates, degrees, grades and certificates against your main CV and saved details.",
      cannotTell: "whether your main CV is right.",
      never: "offers a download with a number or tool you have not shown us.",
    },
    {
      name: "Wording you ruled out",
      reads: "your list on My CV, against the finished CV and letter.",
      cannotTell: "the same idea in other words.",
      never: "offers a download with a phrase from your list.",
    },
    {
      name: "Search terms",
      reads: "how many of the advert's key words are in your CV.",
      cannotTell: "what a recruiter will search for, or who else applied.",
      never: "counts a near miss. Java is not JavaScript.",
    },
  ];
}

export default function HowWeCheckPage() {
  return (
    <LegalShell title="How we check" updated="28 December 2026">
      <p>We do not give a match percentage. Employers&apos; systems do not share one, so any number would be ours, not theirs.</p>
      <p>You get a verdict and the reason. AI helps to read the advert. Fixed rules do these checks.</p>
      {checks(registerDate()).map((check) => (
        <section key={check.name}>
          <h2>{check.name}</h2>
          <ul>
            <li><strong>Reads:</strong> {check.reads}</li>
            <li><strong>Cannot tell:</strong> {check.cannotTell}</li>
            <li><strong>Never:</strong> {check.never}</li>
          </ul>
        </section>
      ))}
      <p>Company research is separate: a verdict in words, with reasons, on how your CV fits the company, if you ask for it. It is only our own reading.</p>
    </LegalShell>
  );
}
