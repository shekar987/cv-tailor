import Badge from "@/components/ui/Badge";
import { formGates, formLine, type FormItem } from "@/lib/formCheck";

// What the application form asks (lib/formCheck), under the advice: the stops
// and risks, or one line when there are none, and the rest behind one link.
export default function FormCheck({ items }: { items: FormItem[] | null }) {
  if (!items?.length) return null;
  const gates = formGates(items);
  const rest = items.filter((i) => !gates.includes(i));
  return (
    <div className="atsGroup" data-form-check={gates[0]?.state ?? "clear"}>
      {gates.length > 0 ? (
        <>
          <div className="gateLabel" style={{ marginBottom: "var(--space-3)" }}>What the form will ask</div>
          <ul className="atsList">
            {gates.map((i, n) => (
              <li key={n} data-form-state={i.state}>
                <Badge variant="dot" tone={i.state === "stop" ? "miss" : "rec"}>{i.state === "stop" ? "✕" : "→"}</Badge>
                <span>
                  &ldquo;{i.question}&rdquo; {i.reason}
                  {i.yourAnswer && <span className="fitEvidence" style={{ display: "block" }}>Your answer: {i.yourAnswer}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="gateNote">{formLine(items)}</p>
      )}
      {rest.length > 0 && (
        <details className="tailor-more">
          <summary>All form questions</summary>
          <ul className="atsList">
            {rest.map((i, n) => (
              <li key={n} data-form-state={i.state}>
                <span>
                  {i.question}{i.required ? "" : " (optional)"}
                  <span className="fitEvidence" style={{ display: "block" }}>
                    {i.yourAnswer ? `Your answer: ${i.yourAnswer}` : i.state === "fine" ? "Pick the choice that is true for you." : "Yours to answer."}
                    {i.reason ? ` ${i.reason}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="gateNote" style={{ marginTop: "var(--space-4)" }}>We leave out consent, criminal-record and diversity questions. Those are yours alone.</p>
        </details>
      )}
    </div>
  );
}
