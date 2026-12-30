// The public list of graduate and junior jobs at licensed sponsors (JH-130). It opens without an
// account and is the same for everybody: static tabs, made again at most every three hours.
import SponsorList, { listProps } from "./SponsorList";
import { publicMeta } from "@/lib/publicMeta";

const TITLE = "UK graduate and junior jobs at licensed sponsors";
const PATH = "/graduate-jobs-licensed-sponsors";
export const metadata = publicMeta({
  title: TITLE,
  description: "Graduate, junior and internship jobs in the UK, from employers on the UK sponsor register. See what each advert says about sponsorship. The list changes every night.",
  path: PATH,
});

export const revalidate = 10800;

export default async function SponsorJobsPage() {
  return <SponsorList {...await listProps()} />;
}
