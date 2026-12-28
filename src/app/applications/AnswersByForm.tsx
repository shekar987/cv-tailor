"use client";

import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import { formsToShow, MIN_FORM_SENT, type FormRate } from "@/lib/replyRates";

export function FormTable({ forms }: { forms: FormRate[] }) {
  const shown = formsToShow(forms);
  if (shown.length === 0) return null;
  return (
    <Card data-answers-by-form>
      <div className="appsPanelHead">
        <span className="appsPanelTitle" id="answers-by-form">Where your answers came from</span>
      </div>
      <p className="fitEvidence">
        Read from the job link saved with an application. Applications without a clear link are not counted here. A form appears once you have sent {MIN_FORM_SENT} through it. Answered means any reply, even a rejection.
      </p>
      <div className="scoreTable">
        <table aria-labelledby="answers-by-form">
          <thead>
            <tr><th scope="col">Form</th><th scope="col">Sent</th><th scope="col">Answered</th><th scope="col">Interviews</th></tr>
          </thead>
          <tbody>
            {shown.map((form) => (
              <tr key={form.source}><td>{form.source}</td><td>{form.sent}</td><td>{form.replies}</td><td>{form.interviews}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Loads when Insights is open. Nothing is shown while loading, on an error, or below the minimum. */
export default function AnswersByForm() {
  const [forms, setForms] = useState<FormRate[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/applications/reply-rates?by=form", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.byForm)) setForms(data.byForm);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return <FormTable forms={forms} />;
}
