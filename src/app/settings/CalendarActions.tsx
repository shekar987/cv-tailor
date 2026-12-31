export default function CalendarActions({active, known, busy, act}: {
  active: boolean | null;
  known: boolean;
  busy: boolean;
  act: (action: "google" | "copy" | "replace") => void;
}) {
  if (!known && active !== false) return <>
    <p>Your calendar already has a link. A new one stops the old one.</p>
    <button type="button" className="cta" disabled={busy} data-cal-generate onClick={() => act("replace")}>Make a new link</button>
  </>;
  return <div className="actions">
    <button type="button" className="cta" disabled={busy} data-cal-generate onClick={() => act("google")}>Add to Google Calendar</button>
    <button type="button" className="inlineLink" disabled={busy} onClick={() => act("copy")}>Copy link</button>
  </div>;
}
