import AppHeader from "@/components/ui/AppHeader";
import type { ReactNode } from "react";

export default function ApplicationsHeading({phone, summary, addBtn, outcomeBtn, exportBtn, cleanupBtn}: {
  phone: boolean; summary: ReactNode; addBtn: ReactNode; outcomeBtn: ReactNode; exportBtn: ReactNode; cleanupBtn: ReactNode;
}) {
  return (
        <AppHeader
          title="Applications"
          tagline={summary}
          actions={
            phone ? (
              <div className="appsMainActions" data-apps-main-actions>
                {addBtn}
                {outcomeBtn}
              </div>
            ) : (
              <>
                {exportBtn}
                {cleanupBtn}
                {outcomeBtn}
                {addBtn}
              </>
            )
          }
        />
  );
}
