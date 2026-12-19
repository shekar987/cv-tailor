import { normalizeFormatStyle, FORMAT_STYLE_LABELS } from "@/lib/formatStyles/ids";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import { type TailorView, TailorProvider, hasOwnNotice } from "./useTailor";

export default function RunOptions({ view }: { view: TailorView }) {
  const { preCheck, result, handlePreCheck, gateLoading, loading, poolRunLine, isUnlimited, provider, setProvider, runStyle, setStyleOverride, error, errorType } = view;
  return (<>
            {/* Step 1: cheap pre-check (JD analysis only) — shown until a gate
                result exists. An unlimited account picks the provider here,
                before anything runs: the pre-check and the tailor both honour
                it (the picker used to sit only on the gate card, so when the
                pre-check itself failed there was no way to switch provider). */}
            {!preCheck && (
              <div className="actions">
                {/* Once a result exists the primary action is its download, so this steps back to an outline. */}
                <Button variant={result ? "secondary" : "primary"} onClick={handlePreCheck} disabled={gateLoading || loading}>
                  {gateLoading ? "Checking this job…" : "Check this job (free)"}
                </Button>
                {poolRunLine}
                {isUnlimited && (
                  <span className="providerPick" data-provider-pick="pre">
                    <label htmlFor="providerSelectPre">Provider</label>
                    <select
                      id="providerSelectPre"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value as TailorProvider)}
                      disabled={gateLoading || loading}
                    >
                      <option value="anthropic">Claude</option>
                      <option value="openrouter">OpenRouter</option>
                    </select>
                  </span>
                )}
                {/* The format style for the next run (lib/formatStyles) — the owner's
                    account only, while the two styles are compared. */}
                {isUnlimited && (
                  <span className="providerPick" data-style-pick={runStyle}>
                    <label htmlFor="styleSelect">Style</label>
                    <select id="styleSelect" value={runStyle} onChange={(e) => setStyleOverride(normalizeFormatStyle(e.target.value))} disabled={gateLoading || loading}>
                      <option value="ukji">{FORMAT_STYLE_LABELS.ukji}</option>
                      <option value="careerset">{FORMAT_STYLE_LABELS.careerset}</option>
                    </select>
                  </span>
                )}
                {error && !hasOwnNotice(errorType) && (
                  <StatusText as="span" role="alert">{error}</StatusText>
                )}
              </div>
            )}

  </>);
}
