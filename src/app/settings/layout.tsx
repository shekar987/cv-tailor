import type { Metadata, Viewport } from "next";
import { charcoal } from "@/lib/design/tokens";

// The page itself is a client component, so its title lives here. Behind
// sign-in, so never indexed; the canonical is its own path (or none for a
// per-application page).
export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
  alternates: { canonical: "/settings" },
};

export const viewport: Viewport = { themeColor: charcoal };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
