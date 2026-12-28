import type { Metadata, Viewport } from "next";
import { charcoal } from "@/lib/design/tokens";

// The page itself is a client component, so its title lives here.
export const metadata: Metadata = {
  title: { absolute: "To do · Jobhuntz" },
  robots: { index: false, follow: false },
  alternates: { canonical: "/app/actions" },
};

export const viewport: Viewport = { themeColor: charcoal };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
