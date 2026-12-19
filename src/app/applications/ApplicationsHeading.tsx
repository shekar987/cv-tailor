import AppHeader from "@/components/ui/AppHeader";
import type { ReactNode } from "react";

export default function ApplicationsHeading({ children }: { children: ReactNode }) {
  return <AppHeader title="Applications" actions={children} />;
}
