import { normalizeFormatStyle, FORMAT_STYLE_LABELS } from "@/lib/formatStyles/ids";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import { type TailorView, TailorProvider, hasOwnNotice } from "./useTailor";

export default function RunOptions({ view }: { view: TailorView }) {
  const { preCheck, gateLoading, loading, poolRunLine, isUnlimited, provider, setProvider, runStyle, setStyleOverride, error, errorType } = view;
  return (<>
            {!preCheck && (
              <div className="actions">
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
