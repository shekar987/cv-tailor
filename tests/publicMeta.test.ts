// JH-140: a link to a public page, shared in a chat, shows that page's own words and leads there. Before, every page
// but one showed the home page's title and address.
import test from "node:test";
import assert from "node:assert/strict";
import type { Metadata } from "next";
import { withServerOnly } from "./support/serverOnly.mjs";
import { withoutAssets } from "./support/withoutAssets.mjs";
import sitemap from "../src/app/sitemap.ts";
import robots from "../src/app/robots.ts";

const SITE = "https://www.jobhuntz.app";
const of = async (file: string): Promise<Metadata> => (await withoutAssets(() => withServerOnly(() => import(`../src/app/${file}.tsx`)))).metadata;
const SHARED: Record<string, string> = {
  "/check": "check/layout", "/try": "try/layout", "/graduate-jobs-licensed-sponsors": "graduate-jobs-licensed-sponsors/page", "/how-we-check": "how-we-check/page",
  "/privacy": "privacy/page", "/terms": "terms/page", "/auth/signup": "auth/signup/layout",
};

test("each public page has its own card: title, words, address and the site's picture", async () => {
  const titles = new Set<unknown>(), descriptions = new Set<unknown>();
  for (const [path, file] of Object.entries(SHARED)) {
    const { title: raw, description, openGraph, twitter } = await of(file);
    const title = raw && typeof raw === "object" && "absolute" in raw ? raw.absolute : raw;
    assert.ok(title && description, path);
    titles.add(title); descriptions.add(description);
    // A card on a page takes the place of the site's whole card, so every part is there again, the picture too.
    assert.deepEqual(openGraph, { title, description, images: "/opengraph-image", url: path, siteName: "Jobhuntz", type: "website" }, path);
    assert.deepEqual(twitter, { title, description, images: "/opengraph-image", card: "summary_large_image" }, path);
  }
  assert.deepEqual([titles.size, descriptions.size], [7, 7], "two pages with the same words");
});

test("a search engine is sent to one address for each page", async () => {
  for (const [path, file] of Object.entries(SHARED)) {
    // Sign up and sign in are one form, and the sign-in page is the one that is listed.
    assert.equal((await of(file)).alternates?.canonical, path === "/auth/signup" ? "/auth/login" : path, path);
  }
});

test("/try is in the sitemap and open to crawlers, and no page in the sitemap says that it must not be listed", async () => {
  assert.deepEqual(sitemap().find(({ url }) => url === SITE + "/try"), { url: SITE + "/try", changeFrequency: "weekly", priority: 0.9 });
  const rules = robots().rules as { allow: string[]; disallow: string[] };
  assert.ok(rules.allow.includes("/try"));
  assert.deepEqual(sitemap().find(({ url }) => url === SITE + "/check"), { url: SITE + "/check", changeFrequency: "weekly", priority: 0.9 });
  const files: Record<string, string> = { ...SHARED, "/": "(home)/layout", "/auth/login": "auth/login/layout" };
  for (const { url } of sitemap()) {
    const path = url.slice(SITE.length);
    assert.ok(rules.allow.includes(path) && !rules.disallow.some((closed) => path.startsWith(closed)), path);
    assert.equal((await of(files[path])).robots, undefined, path);
  }
});
