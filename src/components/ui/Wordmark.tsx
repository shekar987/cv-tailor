import Link from "next/link";
import LogoMark from "./LogoMark";

// The one wordmark: the smiling mark beside the name. Used by the app header,
// the auth cards, the 404 and error pages and the legal pages, so the mark is
// drawn in exactly one place. Those screens sit on the dark chrome, so the
// outline is the paper variant.
export default function Wordmark({
  href = "/",
  className = "wordmark",
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link href={href} className={className} aria-label="Jobhuntz home">
      <LogoMark variant="dark" size={32} className="wordmarkMark" decorative />
      <span>Jobhuntz</span>
    </Link>
  );
}
