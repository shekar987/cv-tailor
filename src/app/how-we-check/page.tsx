import type { Metadata } from "next";
import LegalShell from "../LegalShell";
import { registerDate } from "@/lib/sponsorRegister";

export const metadata: Metadata = {
  title: "How we check",
  description: "What each Jobhuntz check reads, what it cannot tell, and what it never does.",
  alternates: { canonical: "/how-we-check" },
};

type Check = { name: string; reads: string; cannotTell: string; never: string };

// Each line describes what the code does today: lib/knockouts, lib/sponsorRegister,
// lib/formCheck, lib/claims with lib/claimsHold, lib/retiredClaims and lib/atsMatch, in that order.
// When a check changes, change its line in the same commit (tests/homeHonesty).
function checks(registerCopy: string | null): Check[] {
  return [
    {
      name: "Eligibility conditions",
      reads:
        "what the advert says about right to work, security clearance, years of experience, location, degree, graduation date, licences, languages and contract type. We compare it with what you gave us on My CV.",
      cannotTell: "what the advert leaves out, or how strict the employer will be.",
      never: "guesses an answer you have not given. We leave that one for you to check.",
    },
    {
      name: "Sponsor register",
      reads: `the company name, if you need a visa sponsor now or may need one later. We look for it or its legal name in our copy of the UK sponsor register${registerCopy ? `, dated ${registerCopy}` : ""}.`,
      cannotTell: "whether this job comes with sponsorship. The company may also be listed under another legal name.",
      never: "changes the verdict.",
    },
    {
      name: "The application form",
      reads: "the questions on the employer's form, for jobs added with a Greenhouse link. We compare them with your saved answers.",
      cannotTell: "how the employer uses your reply. Most other job boards do not share their forms with us.",
      never: "answers for you, and never reads diversity or criminal-record questions.",
    },
    {
      name: "Claims in your CV and letter",
      reads: "numbers and tools against your main CV and project list. We compare job titles, employers, dates, degrees, grades and certificates with your main CV and saved details.",
      cannotTell: "whether your main CV is right. Only you know that.",
      never: "offers the download while it finds a number or tool you have not shown us.",
    },
    {
      name: "Wording you ruled out",
      reads: "your own list on My CV, against the finished CV and letter.",
      cannotTell: "when the same idea is said in other words.",
      never: "offers a download that still has a phrase from your list.",
    },
    {
      name: "Search terms",
      reads: "the key words in the advert, and counts how many are in your CV.",
      cannotTell: "what a recruiter will search for, or who else applied.",
      never: "counts a near miss. Java is not JavaScript.",
    },
  ];
}

export default function HowWeCheckPage() {
  return (
    <LegalShell title="How we check" updated="28 December 2026">
      <p>We do not give a match percentage. Employers&apos; systems do not share one, so any number would be ours, not theirs.</p>
      <p>You get a verdict and the reason for it. AI helps to read the advert. Fixed rules do these six checks.</p>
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
      <p>Company research is separate. If you ask for it, it gives a verdict in words on how your CV fits the company, with the reasons. That verdict is only our own reading.</p>
    </LegalShell>
  );
}
