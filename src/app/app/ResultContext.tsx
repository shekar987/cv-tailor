import { type TailorView } from "./useTailor";

export default function ResultContext({ view }: { view: TailorView }) {
  const { result, resultInfo } = view;
  if (!result) return null;
  return (<>
            <p className="folio folio--text" aria-hidden="true">Tailored result</p>
            {result.keywordUsage && <p className="fitEvidence">{result.keywordUsage}</p>}
            {result.isFreeMatch && (
              <p className="fitEvidence" data-free-match>Free match: built from your own CV lines.</p>
            )}
            {resultInfo && (
              <div className="resultsContext">
                <span>
                  Tailored for <strong>{resultInfo.role || "this role"}</strong>
                  {resultInfo.company && <> at <strong>{resultInfo.company}</strong></>}
                  {result.variantName && (
                    <span data-variant-used={result.variantName}>
                      {" "}· headline: <strong>{result.variantName}</strong>
                      {result.variantReason && <span className="fitEvidence" style={{ display: "block" }}>{result.variantReason}</span>}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="inlineLink"
                  onClick={() => {
                    const jd = document.getElementById("jd");
                    jd?.scrollIntoView({ behavior: "smooth", block: "center" });
                    (jd as HTMLTextAreaElement | null)?.focus({ preventScroll: true });
                  }}
                >
                  Back to the job description ↑
                </button>
              </div>
            )}
  </>);
}
