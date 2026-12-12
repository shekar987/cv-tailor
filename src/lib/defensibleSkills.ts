// Defensible skills: skills implied by what the CV already shows.
// The candidate can back these up in an interview without inventing anything.
// Each pair is one-directional (FastAPI → Python, never Python → FastAPI).
// No `g` flag on any signal — avoids lastIndex state.

export type ImpliedPair = { signal: RegExp; implies: string };

export const IMPLIED_PAIRS: ImpliedPair[] = [
  // Python web frameworks → Python, REST APIs
  { signal: /\bFastAPI\b/i, implies: "Python" },
  { signal: /\bFastAPI\b/i, implies: "REST APIs" },
  { signal: /\bFlask\b/i, implies: "Python" },
  { signal: /\bFlask\b/i, implies: "REST APIs" },
  { signal: /\bDjango\b/i, implies: "Python" },
  { signal: /\bDjango\b/i, implies: "REST APIs" },
  { signal: /\bStarlette\b/i, implies: "Python" },
  { signal: /\bStarlette\b/i, implies: "REST APIs" },
  // Python data / ML libraries → Python
  { signal: /\bpandas\b/i, implies: "Python" },
  { signal: /\bNumPy\b/i, implies: "Python" },
  { signal: /\bscikit-learn\b/i, implies: "Python" },
  { signal: /\bPyTorch\b/i, implies: "Python" },
  { signal: /\bTensorFlow\b/i, implies: "Python" },
  { signal: /\bKeras\b/i, implies: "Python" },
  // JavaScript / TypeScript frontend → JavaScript, HTML, CSS
  { signal: /\bReact\b/i, implies: "JavaScript" },
  { signal: /\bReact\b/i, implies: "HTML" },
  { signal: /\bReact\b/i, implies: "CSS" },
  { signal: /\bNext\.js\b/i, implies: "JavaScript" },
  { signal: /\bNext\.js\b/i, implies: "HTML" },
  { signal: /\bVue\b/i, implies: "JavaScript" },
  { signal: /\bVue\b/i, implies: "HTML" },
  { signal: /\bAngular\b/i, implies: "TypeScript" },
  { signal: /\bAngular\b/i, implies: "JavaScript" },
  { signal: /\bTypeScript\b/i, implies: "JavaScript" },
  { signal: /\bSvelte\b/i, implies: "JavaScript" },
  { signal: /\bSvelte\b/i, implies: "HTML" },
  // Node.js frameworks → Node.js + language
  { signal: /\bExpress\b/i, implies: "Node.js" },
  { signal: /\bExpress\b/i, implies: "JavaScript" },
  { signal: /\bNestJS\b/i, implies: "Node.js" },
  { signal: /\bNestJS\b/i, implies: "TypeScript" },
  // Relational databases → SQL, relational databases
  { signal: /\bPostgreSQL\b/i, implies: "SQL" },
  { signal: /\bPostgreSQL\b/i, implies: "relational databases" },
  { signal: /\bMySQL\b/i, implies: "SQL" },
  { signal: /\bMySQL\b/i, implies: "relational databases" },
  { signal: /\bSQLite\b/i, implies: "SQL" },
  { signal: /\bSQLAlchemy\b/i, implies: "SQL" },
  { signal: /\bPrisma\b/i, implies: "SQL" },
  // Java ecosystem → Java
  { signal: /\bSpring\s+Boot\b/i, implies: "Java" },
  { signal: /\bHibernate\b/i, implies: "Java" },
  { signal: /\bJUnit\b/i, implies: "Java" },
  { signal: /\bMaven\b/i, implies: "Java" },
  { signal: /\bGradle\b/i, implies: "Java" },
  // Ruby
  { signal: /\bRuby\s+on\s+Rails\b/i, implies: "Ruby" },
  { signal: /\bRuby\s+on\s+Rails\b/i, implies: "REST APIs" },
  // PHP
  { signal: /\bLaravel\b/i, implies: "PHP" },
  { signal: /\bSymfony\b/i, implies: "PHP" },
  // CI/CD tools → CI/CD, Git
  { signal: /\bGitHub\s+Actions?\b/i, implies: "CI/CD" },
  { signal: /\bGitHub\s+Actions?\b/i, implies: "Git" },
  { signal: /\bGitLab\s+CI\b/i, implies: "CI/CD" },
  { signal: /\bGitLab\s+CI\b/i, implies: "Git" },
  { signal: /\bCircleCI\b/i, implies: "CI/CD" },
  { signal: /\bJenkins\b/i, implies: "CI/CD" },
  { signal: /\bTravis\s+CI\b/i, implies: "CI/CD" },
  // Git platforms → Git
  { signal: /\bGitHub\b/i, implies: "Git" },
  { signal: /\bGitLab\b/i, implies: "Git" },
  { signal: /\bBitbucket\b/i, implies: "Git" },
  // Containers → containers (never Kubernetes)
  { signal: /\bDocker\b/i, implies: "containers" },
  { signal: /\bDocker\s+Compose\b/i, implies: "containers" },
  // Cloud → cloud (never a specific cloud vendor the CV doesn't name)
  { signal: /\bAWS\b/i, implies: "cloud" },
  { signal: /\bAmazon\s+Web\s+Services\b/i, implies: "cloud" },
  // Testing frameworks → unit testing
  { signal: /\bpytest\b/i, implies: "unit testing" },
  { signal: /\bJest\b/i, implies: "unit testing" },
  { signal: /\bMocha\b/i, implies: "unit testing" },
  { signal: /\bJUnit\b/i, implies: "unit testing" },
  { signal: /\bVitest\b/i, implies: "unit testing" },
  { signal: /\bVitest\b/i, implies: "JavaScript" },
  { signal: /\bRSpec\b/i, implies: "unit testing" },
  // API patterns → API design
  { signal: /\bGraphQL\b/i, implies: "API design" },
  { signal: /\bgRPC\b/i, implies: "API design" },
  { signal: /\bREST\s+APIs?\b/i, implies: "API design" },
  // Shipped projects or version-controlled work → Git, debugging
  { signal: /\bGitHub\b/i, implies: "debugging" },
  { signal: /\bGitLab\b/i, implies: "debugging" },
];

export function impliedSkills(cvText: string, neverSay?: readonly string[]): string[] {
  const blocked = neverSay ? new Set(neverSay.map((s) => s.toLowerCase())) : new Set<string>();
  const seen = new Set<string>();
  const result: string[] = [];
  for (const { signal, implies } of IMPLIED_PAIRS) {
    if (seen.has(implies)) continue;
    if (blocked.has(implies.toLowerCase())) continue;
    if (!signal.test(cvText)) continue;
    seen.add(implies);
    result.push(implies);
  }
  return result;
}
