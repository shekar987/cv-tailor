import type { MetadataRoute } from "next";

// Only the public pages are for crawlers. Everything behind sign-in (and the
// API) is disallowed — it renders a login redirect anyway, and the tool pages
// hold a user's own data. /design is the token preview, so it is disallowed too.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/try", "/check", "/graduate-jobs-licensed-sponsors", "/how-we-check", "/privacy", "/terms", "/auth/login"],
      disallow: ["/app", "/applications", "/interviews", "/customize", "/start", "/settings", "/today", "/api/", "/auth/callback", "/auth/update-password", "/auth/error", "/design"],
    },
    sitemap: "https://www.jobhuntz.app/sitemap.xml",
  };
}
