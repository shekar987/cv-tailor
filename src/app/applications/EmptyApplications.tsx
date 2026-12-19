import Link from "next/link";

export default function EmptyApplications() {
  return <section className="noApplications">
    <p>Jobs you apply for appear here.</p>
    <Link className="emptyApply" href="/app">Tailor a CV</Link>
  </section>;
}
