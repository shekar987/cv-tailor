import Link from "next/link";

// The one wordmark: the app icon (src/app/icon.png, the teal J with the copper
// arrow) beside the name. Used by the app header, the auth cards, the 404 and
// error pages, the legal pages and the landing nav, so the mark is drawn in
// exactly one place.
export default function Wordmark({
  href = "/",
  className = "wordmark",
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link href={href} className={className} aria-label="Jobhuntz home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="wordmarkMark" src="/icon.png" alt="" aria-hidden="true" width={22} height={22} />
      <span>Jobhuntz</span>
    </Link>
  );
}
