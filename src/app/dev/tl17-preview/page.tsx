import { notFound } from "next/navigation";
import CvPreview from "../../CvPreview";
import type { Profile } from "@/lib/profile";

// Dev-only preview of a tailored junior AI CV for a fictional MSc student.
// Renders the real preview (download enabled, no claims card) so a screenshot
// does not need a signed-in tailor. 404 in production.

export const dynamic = "force-static";

const profile: Profile = {
  name: "PRIYA NAIR",
  tagline: "MSc student, AI engineering",
  location: "London",
  phone: "07700 900456",
  email: "priya.nair@example.com",
  linkedin: "linkedin.com/in/priya-nair",
  github: "github.com/priya-nair",
  website: "",
  education: [
    { degree: "MSc Artificial Intelligence", dates: "Sep 2025 – Jan 2027", institution: "University of Hartwell", note: "Modules in machine learning and natural language processing." },
  ],
  certifications: [],
  projects: [{ name: "StudyBuddy", tech: "Python, FastAPI", links: [], originalBullets: [] }],
  rightToWork: [],
};

export default function Tl17PreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="page" id="content">
      <div className="container">
        <section className="results">
          <div className="resultsMain">
            <p className="folio folio--text" aria-hidden="true">Tailored result</p>
            <div className="resultsContext">
              <span>
                Tailored for <strong>Junior AI Engineer</strong> at <strong>Northwind Labs</strong>
              </span>
            </div>
            <CvPreview
              data={{
                summary: "MSc Artificial Intelligence student with project experience building Python services and retrieval workflows.",
                skills: "Technical Tools: Python | FastAPI | SQL",
                experience: "AI Placement | Hartwell Research | Jun 2025 – Sep 2025\n• Built a Python service that summarised lab notes for the research group.",
                projects: { "0": ["Built StudyBuddy, a revision tool, with Python and FastAPI."] },
              }}
              profile={profile}
              fileBaseName="Priya_Nair_CV"
              downloadsDisabled={false}
              appliedLabel="I applied. Save to Applications"
              pagesNote="About 1 page"
              claimsLeftOut={[
                { item: "40%", reason: "This figure is not in your CV", cvLine: "Built a Python service that summarised lab notes for the research group." },
                { item: "Kubernetes", reason: "Your CV does not show this", cvLine: null },
              ]}
            />
          </div>
        </section>
      </div>
    </main>
  );
}
