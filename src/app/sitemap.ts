import type { MetadataRoute } from "next";

const BASE = "https://www.jobhuntz.app";

// The pages a search engine may index. The tool pages are behind
// sign-in and are not listed (see robots.ts).
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${BASE}/`, changeFrequency: "monthly", priority: 1 },
    { url: `${BASE}/check`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE}/try`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE}/graduate-jobs-licensed-sponsors`, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE}/auth/login`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE}/how-we-check`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE}/terms`, changeFrequency: "yearly", priority: 0.2 },
  ];
}
