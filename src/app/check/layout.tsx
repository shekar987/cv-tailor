import { publicMeta } from "@/lib/publicMeta";
import Paper from "../Paper";

const title = "Check any UK job advert: visa, clearance and experience rules | Jobhuntz";
export const metadata = {
  ...publicMeta({
    title,
    description: "Paste a UK job advert. See the rules that can stop you before you apply.",
    path: "/check",
  }),
  title: { absolute: title },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Paper>{children}</Paper>;
}
