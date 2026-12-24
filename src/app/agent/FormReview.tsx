import { useState } from "react";
import type { FormReview as Review } from "../../../extension/src/lib/formReview";

function Question({ label, index, skipped, draft }: {
  label: string; index: number; skipped: boolean; draft?: string;
}) {
  const [skip, setSkip] = useState(skipped);
  return <fieldset style={{ minWidth: 0, margin: 0, border: 0, padding: 0 }}>
    <legend style={{ maxWidth: "100%" }}>{label}</legend>
    <label><input type="radio" name={`choice-${index}`} value="answer"
      checked={!skip} onChange={() => setSkip(false)} /> Answer</label>{" "}
    <label><input type="radio" name={`choice-${index}`} value="skip"
      checked={skip} onChange={() => setSkip(true)} /> Skip</label>
    {draft && !skip && <p>Check this draft before saving.</p>}
    <textarea className="textInput" name={`answer-${index}`} aria-label={label} hidden={skip}
      disabled={skip} required={!skip} maxLength={4000} defaultValue={draft} />
  </fieldset>;
}

export default function FormReview({review, draft}: {review: Review; draft?: string}) {
  return <>
    {!!review.open.length && <>
      <strong>Questions only you can answer</strong>
      {review.open.map((label, index) => <Question key={label} label={label} index={index}
        skipped={!!review.skipped?.includes(label)} draft={index === 0 ? draft : undefined} />)}
    </>}
    {!!review.choices.length && <>
      <strong>Choices and consent</strong>
      <p>Check these yourself in the job tab.</p>
      <ul>{review.choices.map(label => <li key={label}>{label}{review.optionalChoices?.includes(label) && " (optional)"}</li>)}</ul>
    </>}
    <p>Nothing is sent unless Submit for real is on in the extension.</p>
  </>;
}
