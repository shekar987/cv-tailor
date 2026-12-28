import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import Wordmark from "@/components/ui/Wordmark";

// The frame the two legal pages and /how-we-check share: wordmark home, title,
// the date, the text, and a footer with the legal pages. Server component; the text
// is static. Anything a lawyer or the owner has to decide is written in the
// page as a visible "TODO(owner)" line rather than guessed.
//
// `short` (JH-126) is for a long text: a few lines first, each of which the text itself says too
// (tests/privacySpacing holds the two together), then the list of its sections. That list is made from
// the headings of the text, so the two cannot differ.
export default function LegalShell({
  title,
  updated,
  short,
  children,
}: {
  title: string;
  updated: string;
  short?: readonly string[];
  children: React.ReactNode;
}) {
  const sections: { id: string; name: string }[] = [];
  const text = !short ? children : Children.map(children, (child) => {
    if (!isValidElement<{ children?: ReactNode }>(child) || child.type !== "h2" || typeof child.props.children !== "string") return child;
    const name = child.props.children, id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    sections.push({ id, name });
    return cloneElement(child as ReactElement<{ id?: string }>, { id });
  });
  return (
    <main className="page legalPage" id="content">
      <div className="container">
        <header className="legalHead">
          <Wordmark href="/" className="authWordmark authWordmarkLink" />
          <h1 className="pageTitle">{title}</h1>
          <p className="tagline">Last updated {updated}. Plain English, on purpose.</p>
        </header>
        {short && <>
          <section className="legalShort" aria-labelledby="in-short">
            <h2 id="in-short">In short</h2>
            <ul>{short.map((line) => <li key={line}>{line}</li>)}</ul>
          </section>
          <nav aria-label="On this page" className="legalNav">
            <p>On this page</p>
            <ul>{sections.map(({ id, name }) => <li key={id}><a href={"#" + id}>{name}</a></li>)}</ul>
          </nav>
        </>}
        <article className="legalBody">{text}</article>
        <footer className="lpFooter legalFoot">
          <span>Built by Soma Shekar Keesari</span>
          <nav className="lpFooterLinks" aria-label="Legal">
            <Link href="/privacy">Privacy notice</Link>
            <Link href="/terms">Terms of use</Link>
            <Link href="/graduate-jobs-licensed-sponsors">Jobs at licensed sponsors</Link>
            <Link href="/">Home</Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}

// A decision only the owner can make, shown in the page until it is made so
// nothing here claims what has not been decided.
export function OwnerTodo({ children }: { children: React.ReactNode }) {
  return (
    <p className="legalTodo" data-owner-todo>
      <strong>TODO(owner):</strong> {children}
    </p>
  );
}
