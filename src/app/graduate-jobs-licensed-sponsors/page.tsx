// The public list of graduate and junior jobs at licensed sponsors (JH-130). It opens without an
// account and is the same for everybody: one static page, made again at most every three hours.
import { unstable_cache } from "next/cache";
import Link from "next/link";
import Wordmark from "@/components/ui/Wordmark";
import { formatDate } from "@/lib/formatDate";
import { publicJobs } from "@/lib/publicJobs";
import { publicMeta } from "@/lib/publicMeta";
import { registerDate } from "@/lib/sponsorRegister";
import JobList from "./JobList";

const TITLE = "UK graduate and junior jobs at licensed sponsors";
const PATH = "/graduate-jobs-licensed-sponsors";
export const metadata = publicMeta({
  title: TITLE,
  description: "Graduate, junior and internship jobs in the UK, from employers on the UK sponsor register. See what each advert says about sponsorship. The list changes every night.",
  path: PATH,
});

export const revalidate = 10800;
// Next keeps a page for the shortest time that anything on it asks for. An empty page asks for ten minutes, so a
// release that could not read the list does not stay empty for three hours.
const tryAgainSoon = unstable_cache(async () => true, ["public-jobs-empty"], { revalidate: 600 });

export default async function SponsorJobsPage() {
  const { jobs, checked } = await publicJobs();
  if (!checked) await tryAgainSoon();
  // The closed list at the end says "8 more jobs", so those are not in this number.
  const count = jobs.filter((job) => job.says !== "no").length || jobs.length;
  const register = registerDate();
  return (
    <div className="page sjPage">
      <div className="sj">
        <header className="tryHead">
          <Wordmark href="/" className="authWordmark authWordmarkLink" />
          <Link href="/auth/login?next=%2Ftoday">Sign in</Link>
        </header>
        <main id="content">
        <div className="sjTop">
          <h1>{TITLE}</h1>
          {checked ? <p className="sjLine">
            <strong className="sjDay">{count} {count === 1 ? "job" : "jobs"}, checked <span><time dateTime={checked}>{formatDate(checked, { year: false })}</time>.</span></strong>{" "}
            Employers are on the UK sponsor register.
          </p> : <p className="sjLine"><strong>Today&apos;s list is not ready yet.</strong></p>}
          <div className="sjAct">
            <Link href="/try" className="jh-btn jh-btn--primary sjCta">See which jobs fit my CV</Link>
            {checked && <p>A licence does not promise a visa. Ask the employer.</p>}
          </div>
        </div>
        {checked && <JobList jobs={jobs} checked={checked} path={PATH} />}
        <footer className="sjFoot">
          <p>
            Contains public sector information licensed under the Open Government Licence v3.0.
            {register && ` Our copy of the sponsor register is from ${register}.`}
          </p>
          <nav aria-label="Site">
            <Link href="/">Home</Link>
            <Link href="/how-we-check">How we check</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </nav>
        </footer>
        </main>
      </div>
    </div>
  );
}
