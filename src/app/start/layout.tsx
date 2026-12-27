import type { Metadata } from "next";
import Paper from "../Paper";

// The page itself is a client component, so its title lives here. Behind
// sign-in, so never indexed.
export const metadata: Metadata = {
  title: "Get started",
  robots: { index: false, follow: false },
  alternates: { canonical: "/start" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Paper>{children}</Paper>;
}
