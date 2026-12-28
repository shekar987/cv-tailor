import type { Metadata } from "next";
import Paper from "../Paper";

// Open to anyone. The home page is the one for search engines: this is a step after it.
export const metadata: Metadata = {
  title: "See jobs you can win",
  description: "Add your CV and see UK jobs that fit it. No account needed.",
  robots: { index: false, follow: true },
  alternates: { canonical: "/try" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Paper>{children}</Paper>;
}
