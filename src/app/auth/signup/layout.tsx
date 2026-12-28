import type { Metadata } from "next";

// The same form as /auth/login, so that page is the one a search engine lists.
export const metadata: Metadata = {
  title: "Create account",
  alternates: { canonical: "/auth/login" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
