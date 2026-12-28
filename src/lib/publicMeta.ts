// What a public page says about itself in a search result, and when its link is shared in a chat (JH-140).
// Without a card of its own, a shared link shows the home page's title and leads there. A card on a page takes the
// place of the site's whole card, so the picture (app/opengraph-image) is named again.
import type { Metadata } from "next";

export function publicMeta({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const card = { title, description, images: "/opengraph-image" };
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { ...card, url: path, siteName: "Jobhuntz", type: "website" },
    twitter: { ...card, card: "summary_large_image" },
  };
}
