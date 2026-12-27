// A link to an employer's own careers page that shows a Greenhouse job, turned into the
// Greenhouse link, which Apply can fill (mthree.com/careers/job/?gh_jid=…, 27 Dec 2026).
import { fetchPage, FetchPageError, UnsafeUrlError } from "@/lib/fetchPage";
import { ownSiteGreenhouse, ownSiteJobId } from "@/lib/importJob/parse";

/** Each one is a page to read, so a long paste gets the first few. */
const MOST = 5;

export async function onGreenhouse(urls: string[]): Promise<string[]> {
  const read = new Set(urls.filter((url) => ownSiteJobId(url)).slice(0, MOST));
  return Promise.all(urls.map(async (url) => {
    if (!read.has(url)) return url;
    try {
      const page = await fetchPage(url, { timeoutMs: 12_000, maxBytes: 3_000_000 });
      return (page.status === 200 && ownSiteGreenhouse(url, page.body)) || url;
    } catch (error) {
      if (error instanceof UnsafeUrlError || error instanceof FetchPageError) return url;
      throw error;
    }
  }));
}
