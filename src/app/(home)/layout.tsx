import type { Metadata } from "next";
import { bigShouldersStencilClass } from "../fonts/bigShouldersStencil.ts";

// The landing page is a client component, so its canonical lives here. A
// route group: the URL stays "/". The root layout sets no canonical, so the
// 404, the error boundary and the auth error page never claim to be the home.
// The stamp face is loaded here, the one server module for this route, so the
// client page never imports next/font for it.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className={bigShouldersStencilClass}>{children}</div>;
}
