import type { Metadata, Viewport } from "next";
import { bigShouldersStencilClass } from "../fonts/bigShouldersStencil";
import { verdictFontClass } from "../design/fonts";
import AppHeader from "@/components/ui/AppHeader";
import "../today/today.css";
import "./settings.css";
import { verdict } from "@/lib/design/tokens";

// The page itself is a client component, so its title lives here. Behind
// sign-in, so never indexed; the canonical is its own path (or none for a
// per-application page).
export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
  alternates: { canonical: "/settings" },
};

export const viewport: Viewport = { themeColor: verdict.paper };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className={bigShouldersStencilClass}>
    <div data-look="verdict" className={verdictFontClass+" td-root"}>
      <AppHeader />
      <main id="content" className="td-main settings">{children}</main>
    </div>
  </div>;
}
