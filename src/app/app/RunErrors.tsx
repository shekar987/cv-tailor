import Button from "@/components/ui/Button";
import { type TailorView } from "./useTailor";

export default function RunErrors({ view }: { view: TailorView }) {
  const { contactBlock, errorType, error, errorStep, runSmartMatch, loading } = view;
  return (<>
            {/* The shared AI service is down, or the free AI CVs are used.
                Smart Match still tailors from the CV itself. */}
            {/* ── A contact detail that is not an address ("Gmail" printed as
                the email on every CV, 17–22 Oct 2026): shown as soon as the
                profile loads, and what a refused click points at. */}
            {(contactBlock || errorType === "contact_invalid") && (
              <div className="limitNotice" role="alert" data-contact-block>
                <div className="limitNotice__title">Fix your contact details before tailoring.</div>
                <div className="limitNotice__body">
                  {contactBlock || error} Every CV and download is held until it is fixed.
                </div>
                <Button href="/customize" className="limitNotice__cta">
                  Open Your details →
                </Button>
              </div>
            )}

            {errorType === "provider_credit" && (
              <div className="limitNotice" role="alert" data-provider-credit>
                <div className="limitNotice__title">{errorStep === "pre-check" ? "The free check" : "Tailoring"} is temporarily unavailable.</div>
                <div className="limitNotice__body">
                  Our free AI service is not available right now. This is not a problem with your account, and it did not use one of your tailored CVs. Smart Match can still tailor this CV for free.
                </div>
                <div style={{ marginTop: "var(--space-3)" }}>
                  <Button variant="secondary" onClick={runSmartMatch} disabled={loading}>
                    {loading ? "Matching…" : "Tailor free (Smart Match)"}
                  </Button>
                  <div className="limitNotice__sub">Reorders your own CV for this job. Nothing is added or invented.</div>
                </div>
              </div>
            )}

            {errorType === "key_decrypt_failed" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">That could not be read.</div>
                <div className="limitNotice__body">
                  Smart Match can still tailor this CV for free.
                </div>
              </div>
            )}

            {errorType === "needs_keys" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">Your free AI CVs are used.</div>
                <div className="limitNotice__body">
                  Every CV from now on is free with Smart Match.
                </div>
                <div style={{ marginTop: "var(--space-3)" }}>
                  <Button variant="secondary" onClick={runSmartMatch} disabled={loading}>
                    {loading ? "Matching…" : "Tailor free (Smart Match)"}
                  </Button>
                  <div className="limitNotice__sub">Reorders your own CV for this job. Nothing is added or invented.</div>
                </div>
              </div>
            )}

            {/* ── Has a Gemini key, but Gemini can't complete a run ── */}
            {errorType === "needs_openrouter_key" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">This CV can be tailored free.</div>
                <div className="limitNotice__body">
                  Smart Match reorders your own CV for this job. Nothing is added or invented.
                </div>
              </div>
            )}

            {errorType === "user_key_limit" && (
              <div className="limitNotice" role="alert">
                <div className="limitNotice__title">That&apos;s today&apos;s limit.</div>
                <div className="limitNotice__body">
                  Smart Match CVs are still free.
                </div>
              </div>
            )}

            {/* ── Other limit states (daily cap, provider quota) ── */}
            {error && (errorType === "user_limit" || errorType === "provider_limit" || errorType === "claude_limit_reached") && (
              <div className="limitNotice" role="alert">{error}</div>
            )}
  </>);
}
