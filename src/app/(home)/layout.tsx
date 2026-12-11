import type { Metadata } from "next";
import { trace } from "@/lib/design/tokens";
import { traceFontClass } from "../design/fonts";
import "./home.css";

// The landing page is mostly server markup. Its canonical lives here. A
// route group: the URL stays "/". The root layout sets no canonical, so the
// 404, the error boundary and the auth error page never claim to be the home.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
  title: { absolute: "Matched to the job. Nothing made up. · Jobhuntz" },
  description:
    "Paste a job. Jobhuntz tailors your CV and cover letter using only what's already in your CV, and shows you where each line came from.",
  openGraph: {
    title: "Matched to the job. Nothing made up.",
    description:
      "Paste a job. Jobhuntz tailors your CV and cover letter using only what's already in your CV, and shows you where each line came from.",
    url: "/",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div data-look="trace" className={`${traceFontClass} jh-home`}>
      <style>{`html:has(.jh-home){background:${trace.paper};color-scheme:light}`}</style>
      {children}
    </div>
  );
}
