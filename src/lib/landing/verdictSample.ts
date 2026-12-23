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
    title: "Junior Full Stack Developer",
    company: "Larch Labs",
    location: "Hybrid",
    tags: ["React", "FastAPI"],
    verdict: "APPLY",
    reason: "React and FastAPI both in your CV",
    evidence: [
      "Built dashboard UI in React with TypeScript, Fernhill Labs, 2024",
      "Served ML predictions via FastAPI, Larch Labs, 2023",
    ],
  },
  {
    id: "s4",
    title: "Software Engineer",
    company: "Halden Systems",
    location: "London",
    tags: ["SC clearance"],
    verdict: "SKIP",
    reason: "Needs SC clearance",
  },
  {
    id: "s5",
    title: "Data Engineer, Graduate",
    company: "Fernhill Labs",
    location: "London",
    tags: ["dbt", "Spark"],
    verdict: "SKIP",
    reason: "No visa sponsorship, now or later",
  },
  {
    id: "s6",
    title: "Frontend Engineer",
    company: "Meridian Stack",
    location: "London",
    scanning: true,
    tags: ["React", "TypeScript"],
    verdict: "APPLY",
    reason: "Your CV shows React and TypeScript",
    evidence: ["Built a dashboard with React and TypeScript, Fernhill Labs, 2024"],
  },
];
