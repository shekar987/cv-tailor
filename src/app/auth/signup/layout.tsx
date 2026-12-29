import type { Metadata } from "next";
import { SIGN_UP_INTRO } from "@/lib/authCopy";
import { publicMeta } from "@/lib/publicMeta";

// A shared link opens this page. It is the same form as /auth/login, so that one is the page a search engine lists.
export const metadata: Metadata = {
  ...publicMeta({ title: "Create account", description: SIGN_UP_INTRO, path: "/auth/signup" }),
  alternates: { canonical: "/auth/login" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
