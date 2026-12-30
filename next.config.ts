import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/securityHeaders";
import { authRedirects } from "./src/lib/authRedirects";

// The app is reachable at several Vercel-issued hostnames (per-deployment,
// per-branch, per-project) in addition to the real domain. Users should
// never see one of those in the address bar — bookmark it, share it, or
// land on it after a stale link, and it should bounce straight to the real
// domain, path and query preserved. permanent: true (308) so browsers and
// search engines cache the redirect rather than re-checking it forever.
// Production deployments only (VERCEL_ENV, set by Vercel at build time): a
// preview deployment's own *.vercel.app URL must serve its own build, or no
// branch can be checked before it merges — until 24 Oct every preview
// forwarded to www.jobhuntz.app, i.e. to the code already in production.
const nextConfig: NextConfig = {
  // src/lib/pdfText.ts reads these at runtime (fs.readFileSync) to embed a
  // Unicode font in generated PDFs. That call isn't statically traceable by
  // Next's serverless bundler (the path is built at runtime, not a literal),
  // so without this the font files build and work locally but go missing
  // from the actual Vercel deployment.
  outputFileTracingIncludes: {
    "/*": ["./src/lib/fonts/**/*", "./src/lib/brand/**/*"],
  },
  // Security headers on every page (lib/securityHeaders, tested): nosniff,
  // frame denial, referrer policy, HSTS, a report-only CSP, and a
  // permissions policy (microphone allowed — it is per document, so it cannot
  // be scoped to the interview route; camera and the rest off).
  async headers() {
    return securityHeaders({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV !== "production" });
  },
  async rewrites() {
    const path = "/graduate-jobs-licensed-sponsors";
    return {
      beforeFiles: ["software", "data", "business", "internships"].map((kind) => ({
        source: path,
        has: [{ type: "query" as const, key: "kind", value: kind }],
        destination: path + "/" + kind,
      })),
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    if (process.env.VERCEL_ENV !== "production") return authRedirects;
    return [
      ...authRedirects,
      {
        // Vercel Cron calls the vercel.app host and does not follow redirects.
        source: "/:path((?!api/cron/).*)",
        has: [{ type: "host", value: "^.*\\.vercel\\.app$" }],
        destination: "https://www.jobhuntz.app/:path",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
