// Fictional example data for the VerdictBoard on the landing page.
// Rules: no real company names, no '%', every verdict is APPLY | STRETCH | SKIP.

export type Verdict = "APPLY" | "STRETCH" | "SKIP";

export interface VerdictCard {
  id: string;
  title: string;
  company: string;
  location: string;
  tags: string[];
  verdict: Verdict;
  reason: string;
  evidence?: string[];
}

// The one-off scan is decorative. The verdict is available immediately.
export interface ScanCard extends VerdictCard {
  scanning: true;
}

export type BoardCard = VerdictCard | ScanCard;

export function isScanCard(c: BoardCard): c is ScanCard {
  return "scanning" in c;
}

export const SAMPLE_CARDS: BoardCard[] = [
  {
    id: "s1",
    title: "Graduate Backend Engineer",
    company: "Kestrel Pay",
    location: "London",
    tags: ["Python", "SQL"],
    verdict: "APPLY",
    reason: "Python and SQL both in your CV",
    evidence: [
      "Built REST APIs in Python (Django REST Framework), Kestrel Pay Ltd, 2024",
      "Wrote SQL queries and schema migrations for PostgreSQL, Larch Labs, 2023",
    ],
  },
  {
    id: "s2",
    title: "Senior Platform Engineer",
    company: "Orbit Freight",
    location: "Remote",
    tags: ["Kubernetes", "5+ yrs"],
    verdict: "SKIP",
    reason: "Asks for 5+ years",
  },
  {
    id: "s3",
    title: "Customer Service Adviser",
    company: "Willow Quay",
    location: "London",
    tags: ["Customer care", "Phone support"],
    verdict: "SKIP",
    reason: "No visa sponsorship, now or later",
  },
  {
    id: "s4",
    title: "Marketing Assistant",
    company: "Pebble Orchard",
    location: "London",
    scanning: true,
    tags: ["Email campaigns", "SEO"],
    verdict: "APPLY",
    reason: "Your CV shows email campaigns and SEO",
    evidence: ["Ran email campaigns and reviewed SEO for Willow Quay, 2024"],
  },
];
