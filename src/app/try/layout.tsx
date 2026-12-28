import { publicMeta } from "@/lib/publicMeta";
import Paper from "../Paper";

// Open to anyone, and to search engines (sitemap.ts).
export const metadata = publicMeta({
  title: "See jobs you can win",
  description: "Add your CV and see UK jobs that fit it. No account needed.",
  path: "/try",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Paper>{children}</Paper>;
}
