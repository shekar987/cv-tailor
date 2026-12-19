import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import { type TailorView, clip } from "./useTailor";

export default function Quality({ view }: { view: TailorView }) {
  const { partialIssues, quality, qualityIssues, overOnePage, recheckLatest } = view;
  return (<>
            {partialIssues.length > 0 && (
              <div className="limitNotice" role="status">
                {partialIssues.join(" ")} Tailoring the same job description again retries those steps. It counts as a new tailored CV.
              </div>
            )}
            {quality && qualityIssues > 0 && (
              <div className="limitNotice" role="status" data-quality-check>
                <div className="limitNotice__title">Before you send</div>
                <div className="limitNotice__body">
                  <ul className="atsList">
                    {quality.placeholders.length > 0 && (
                      <li data-quality-placeholders={quality.placeholders.length}>
                        <Badge variant="dot" tone="miss">✕</Badge>
                        <span>
                          Template text left in the document:{" "}
                          <strong>{quality.placeholders.slice(0, 4).join(", ")}</strong>
                          {quality.placeholders.length > 4 ? " and more" : ""}. Write the real figure from your CV, or reword the
                          line without one, before you send it.
                        </span>
                      </li>
                    )}
                    {quality.pages.overBudget && (
                      <li>
                        <Badge variant="dot" tone="miss">✕</Badge>
                        <span>
                          About <strong>{quality.pages.pages} pages</strong> — over the two-page limit even at the tightest
                          spacing. Cut the least relevant bullets in the preview below.
                        </span>
                      </li>
                    )}
                    {overOnePage && !quality.pages.overBudget && (
                      <li data-quality-one-page={quality.pages.fitsOnePage ? "stretched" : "over"}>
                        <Badge variant="dot" tone="miss">✕</Badge>
                        <span>
                          About <strong>{quality.pages.pages} pages</strong>. That is over the one page you chose on My CV.{" "}
                          Cut the least relevant bullets and projects in the preview below, or switch the CV length back to two pages.
                        </span>
                      </li>
                    )}
                    {quality.longBullets.length > 0 && (
                      <li data-quality-long={quality.longBullets.length}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.longBullets.length === 1 ? "One bullet runs" : `${quality.longBullets.length} bullets run`} past two printed lines:{" "}
                          <strong>{clip(quality.longBullets[0], 90)}</strong>
                          {quality.longBullets.length > 1 ? " and more" : ""}. Cut words, never facts.
                        </span>
                      </li>
                    )}
                    {quality.repeats.length > 0 && (
                      <li data-quality-repeats={quality.repeats.length}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.repeats.length === 1 ? "One bullet repeats" : `${quality.repeats.length} bullets repeat`} a word:{" "}
                          <strong>{quality.repeats[0].word}</strong> in &ldquo;{clip(quality.repeats[0].bullet, 80)}&rdquo;
                          {quality.repeats.length > 1 ? " and more" : ""}. Say it once.
                        </span>
                      </li>
                    )}
                    {quality.duplicates.map((d, i) => (
                      <li key={`d${i}`}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          <strong>{d.text}</strong>{" "}
                          {d.kind === "project_in_experience"
                            ? "is a project and also appears under Experience — keep it in one place."
                            : d.kind === "project_in_education"
                              ? "is a project and also appears under Education — keep it in one place."
                              : "appears twice."}
                        </span>
                      </li>
                    ))}
                    {quality.weakBullets.length > 0 && (
                      <li>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.weakBullets.length === 1 ? "One bullet carries" : `${quality.weakBullets.length} bullets carry`}{" "}
                          no number,
                          scale or named system: &ldquo;{quality.weakBullets[0].slice(0, 90)}
                          {quality.weakBullets[0].length > 90 ? "…" : ""}&rdquo;
                          {quality.weakBullets.length > 1 ? " and more" : ""}. Add the evidence from your CV, or cut it.
                        </span>
                      </li>
                    )}
                    {quality.inflation.length > 0 && (
                      <li>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          Empty words that recruiters skip:{" "}
                          {quality.inflation.map((h) => `${h.word}${h.count > 1 ? ` ×${h.count}` : ""}`).join(", ")}. Cut or replace with what you did.
                        </span>
                      </li>
                    )}
                    {quality.boltOns.length > 0 && (
                      <li data-quality-boltons={quality.boltOns.length}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          {quality.boltOns.length === 1 ? "One bullet ends" : `${quality.boltOns.length} bullets end`}{" "}
                          by explaining why it matters to
                          the employer: &ldquo;…{quality.boltOns[0].slice(-80)}&rdquo;
                          {quality.boltOns.length > 1 ? " and more" : ""}. This kind of ending looks machine-written. Cut it and end the bullet on the result.
                        </span>
                      </li>
                    )}
                  </ul>
                  <p className="fitEvidence">Edit the preview below; this read updates when you click away or re-check.</p>
                </div>
                <div className="limitNotice__cta">
                  <Button variant="secondary" onClick={recheckLatest} data-quality-recheck>Check again</Button>
                </div>
              </div>
            )}

  </>);
}
