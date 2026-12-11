// Fictional home-page example. Labelled "Example" on the page.
// No real person, employer, or university. One requirement has no CV line.

export type TraceLink = {
  requirement: number;
  cvLine: number;
};

export const traceSample = {
  label: "Example",
  jobLabel: "Example job",
  requirements: [
    "Python services",
    "API tests in pytest",
    "PostgreSQL queries",
    "Git for the work",
    "A Kubernetes cluster",
  ],
  cvLabel: "Example CV",
  cvLines: [
    "Wrote a Python service for a class brief",
    "Tested the API with pytest",
    "Queried PostgreSQL for the notes",
    "Kept the code in Git",
  ],
  links: [
    { requirement: 0, cvLine: 0 },
    { requirement: 1, cvLine: 1 },
    { requirement: 2, cvLine: 2 },
    { requirement: 3, cvLine: 3 },
  ] as TraceLink[],
  /** Requirement index with no CV line. */
  miss: 4,
} as const;

/** 1-based CV line number, for the "↓ line 2" tag. */
export function cvLineNumber(cvLine: number): number {
  return cvLine + 1;
}

export function linkForRequirement(requirement: number): TraceLink | undefined {
  return traceSample.links.find((link) => link.requirement === requirement);
}

/** Every visible phrase in the example, for the name check. */
export function traceSampleText(): string {
  return [
    traceSample.label,
    traceSample.jobLabel,
    ...traceSample.requirements,
    traceSample.cvLabel,
    ...traceSample.cvLines,
  ].join("\n");
}
