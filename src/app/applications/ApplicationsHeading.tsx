import PageHead from "@/components/ui/PageHead";
import type { ReactNode } from "react";

export default function ApplicationsHeading({ children }: { children: ReactNode }) {
  return <PageHead title="Applications" actions={children} />;
}
