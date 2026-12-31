export default function CalendarActions({active, known, busy, act}: {
  active: boolean | null | undefined;
  known: boolean;
  busy: boolean;
  act: (action: "google" | "copy" | "replace") => void;
}) {
  if (active === undefined) return <span role="status">Checking</span>;
  if (!known && active !== false) return <>
    <p>{active ? "Your calendar already has a link. A new one stops the old one."
      : "We could not check your calendar link. A new one stops any old one."}</p>
    <button type="button" className="cta secondary" disabled={busy} data-cal-generate onClick={() => act("replace")}>Make a new link</button>
  </>;
  return <div className="actions">
    <button type="button" className="cta" disabled={busy} data-cal-generate onClick={() => act("google")}>Add to Google Calendar</button>
    <button type="button" className="inlineLink" disabled={busy} onClick={() => act("copy")}>Copy link</button>
  </div>;
}
