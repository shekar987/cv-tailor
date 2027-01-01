import { CATEGORY_LABEL } from "@/lib/knockouts";
import { statusLabel } from "@/lib/tracker";
import Link from "next/link";
import { exampleLine } from "@/lib/atsMatch";
import { coveredByTool } from "@/lib/coverage";
import { gapFor } from "@/lib/gapCheck";
import { fallbackNotice } from "@/lib/fallbackRoute";
import { JD_PARTIAL_NOTICE } from "@/lib/limits";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import StatusText from "@/components/ui/StatusText";
import Badge from "@/components/ui/Badge";
import FormCheck from "./FormCheck";
import { type TailorView, formatDay, READ_LABEL, EVIDENCE_LABEL, TailorProvider, PROVIDER_LABELS, hasOwnNotice } from "./useTailor";

export default function JobChecks({ view }: { view: TailorView }) {
  const { gateError, preCheck, jdInfo, research, runFullTailor, loading, gaps, savingGap, answerGap, gateInfo, researchBinding, gateExtras, seniorityBlocks, gateRead, gateVerdicts, formCheck, formStop, companyHits, companyBlocks, smartMode, coreGaps, gapBlocks, variants, variantPick, variantOverride, setVariantOverride, poolRunLine, isUnlimited, provider, setProvider, ranProvider, error, errorType } = view;
  return (<>
            {/* The pre-check call itself failed — don't block on it, just let
                them proceed straight to the full run (which re-runs Step 1 fresh). */}
            {gateError && !preCheck && (
              <Card variant="dashed">
                <p className="gateNote" role="alert" style={{ marginBottom: 'var(--space-3)' }}>{gateError}</p>
                {jdInfo.partial && (
                  <p className="gateNote" style={{ marginBottom: 'var(--space-3)' }}>{JD_PARTIAL_NOTICE}</p>
                )}
                {research?.profile?.company_name && (
                  <p className="gateNote" style={{ marginBottom: 'var(--space-3)' }}>
                    Without the check we can&apos;t confirm this job is at{" "}
                    <strong>{research.profile.company_name}</strong>, so your research won&apos;t be applied to this CV.
                  </p>
                )}
                <div className="gateActions">
                  <Button variant="secondary" onClick={() => void runFullTailor()} disabled={loading}>
                    {loading ? "Tailoring…" : "Tailor without the check →"}
                  </Button>
                </div>
              </Card>
            )}

            {/* Step 2: the gate result. Never blocks below 10/15 — just informs. */}
            {preCheck && (
              <Card variant="dashed">
                {gaps.length > 0 && <div className="gateNote">
                  <strong>This job also wants:</strong>
                  {gaps.map(name => <div key={name} style={{marginBlock:12}}>
                    <div>{name}</div>
                    <div className="stackChips">{([["Used at work","production"],["Used in a project","project"],["Studied it","familiar"],["Not yet",null]] as const)
                      .map(([label,level]) => <button key={label} type="button" className="claimChip" disabled={savingGap} onClick={()=>answerGap(name,level)}>{label}</button>)}</div>
                  </div>)}
                </div>}
                {gateInfo && (
                  <p className="gateRole">
                    Looks like: <strong>{gateInfo.role || "this role"}</strong>
                    {gateInfo.company && <> at <strong>{gateInfo.company}</strong></>}
                    . If that is not the job you meant, fix the job description above before you continue.
                  </p>
                )}
                {researchBinding && (
                  <p className="gateNote" data-research-binding={researchBinding.status}>
                    {researchBinding.status === "match" && (
                      <>Company research for <strong>{researchBinding.company}</strong> will be used in this CV.</>
                    )}
                    {researchBinding.status === "mismatch" && (
                      <>
                        Your research is for <strong>{researchBinding.company}</strong>; this job looks like{" "}
                        <strong>{researchBinding.jobCompany}</strong>. The research will not be applied to this CV.
                      </>
                    )}
                    {researchBinding.status === "unknown" && (
                      <>
                        Couldn&apos;t tell which company this job is at, so your research for{" "}
                        <strong>{researchBinding.company}</strong> won&apos;t be applied to this CV.
                      </>
                    )}
                  </p>
                )}
                {gateExtras?.duplicateOf && (
                  <div className="limitNotice" role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-duplicate>
                    You already saved this exact job description:{" "}
                    {gateExtras.duplicateOf.map((d, i) => (
                      <span key={d.id}>
                        {i > 0 ? "; " : ""}
                        <strong>{d.company_name} — {d.role}</strong>, {d.date_applied ? `applied ${formatDay(d.date_applied)}` : "not sent yet"}
                      </span>
                    ))}
                    . Continue only if this is a genuinely new application.
                  </div>
                )}
                {gateExtras?.companyWindow && gateExtras.companyWindow.level !== "ok" && (
                  <div className="limitNotice" role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-company-window={gateExtras.companyWindow.level}>
                    {gateExtras.companyWindow.message}
                    {gateExtras.companyWindow.matches.length > 0 && (
                      <ul>
                        {gateExtras.companyWindow.matches.map((m) => (
                          <li key={m.id}>
                            <strong>{m.company_name} — {m.role}</strong>
                            {m.date_applied ? `, applied ${formatDay(m.date_applied)}` : ""} ({statusLabel(m.status) || m.status})
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {jdInfo.partial && (
                  <div className="limitNotice" role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-partial>
                    {JD_PARTIAL_NOTICE}
                  </div>
                )}
                {gateExtras?.relatedEmployer && gateExtras.companyHits?.jd === view.jobDescription && (
                  <p className="gateNote" role="status">
                    This advert also names {gateExtras.relatedEmployer.name}. You have {gateExtras.relatedEmployer.count} live application{gateExtras.relatedEmployer.count === 1 ? "" : "s"} there.
                  </p>
                )}
                {gateExtras?.fallback && (
                  <p className="gateNote" data-fallback-notice>
                    {fallbackNotice(gateExtras.fallback)}
                  </p>
                )}
                {gateExtras?.seniority && gateExtras.seniority.level !== "unknown" && (
                  <div
                    className={seniorityBlocks ? "limitNotice" : "gateNote"}
                    role="status"
                    style={{ marginBottom: 'var(--space-4)' }}
                    data-gate-seniority={gateExtras.seniority.level}
                    data-gate-seniority-fits={String(gateExtras.seniority.fits)}
                  >
                    {gateExtras.seniority.reason}
                    {gateExtras.seniority.signals.length > 0 && (
                      <>
                        {" "}Read from: {gateExtras.seniority.signals.map((s) => `${s.kind === "title" ? "title" : s.kind === "years" ? "years" : s.kind === "salary" ? "salary" : s.kind === "label" ? "the job description's level" : "ownership"} (${s.text})`).join(", ")}.
                      </>
                    )}
                  </div>
                )}
                {gateExtras?.knockouts && (
                  <>
                    <div className="gateLabel">Our advice for this job</div>
                    <Badge variant="value" tone={gateRead === "apply" ? "success" : "neutral"} data-gate-read={gateRead}>
                      {READ_LABEL[gateRead]}
                    </Badge>
                    <p className="gateNote">
                      {formStop && gateExtras.knockouts.read.read !== "skip" ? formStop.reason : gateExtras.knockouts.read.reason}
                      {!gateExtras.knockouts.profileSet && (
                        <>
                          {" "}Answer the Eligibility questions on{" "}
                          <Link href="/customize" className="customizeLink">My CV</Link> (about 2 minutes). This check then tells you if you meet each job&apos;s requirements, before you use a tailored CV.
                        </>
                      )}
                    </p>
                    {gateVerdicts.length > 0 && (
                      <div className="atsGroup">
                        <div className={"atsGroupLabel " + (gateExtras.knockouts.verdicts.some((x) => x.verdict === "hard") ? "misses" : "recs")}>
                          Requirements in this job ({gateVerdicts.length})
                        </div>
                        <ul className="atsList" data-gate-list>
                          {gateVerdicts.map((x, i) => (
                            <li key={i} data-gate-verdict={x.verdict}>
                              <Badge variant="dot" tone={x.verdict === "hard" ? "miss" : x.verdict === "pass" ? "hit" : "rec"}>
                                {x.verdict === "hard" ? "✕" : x.verdict === "pass" ? "✓" : x.verdict === "soft" ? "→" : "?"}
                              </Badge>
                              <span>
                                <strong>{CATEGORY_LABEL[x.gate.category]}:</strong> &ldquo;{x.gate.requirement}&rdquo; — {x.reason}
                                {x.wording && <span className="fitEvidence" style={{ display: "block" }}>Say: {x.wording}</span>}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
                <FormCheck items={formCheck} />
                <div className="gateLabel" style={gateExtras?.knockouts ? { marginTop: 'var(--space-5)' } : undefined}>
                  Rough keyword match, before tailoring
                </div>
                <Badge variant="value" tone={preCheck.matched >= 10 ? "success" : "neutral"}>
                  {preCheck.matched}/{preCheck.total}
                </Badge>
                <p className="gateNote">
                  {preCheck.matched >= 10
                    ? "Good overlap with this role's top keywords, from your CV as it stands today."
                    : "Your CV has fewer than 10 of this job's key words. Tailoring can help by showing related skills you really have. A gap this big can also mean the job is not a good match."}
                  {" "}The same {preCheck.total} terms. We count them the same way as the score after tailoring, but here we count them in your main CV. After tailoring, the score card shows both numbers.
                </p>
                {preCheck.missedKeywords.length > 0 && (
                  <p className="gateNote" data-precheck-missing>
                    Not in your main CV by name: {preCheck.missedKeywords.join(", ")}.
                  </p>
                )}
                {gateExtras?.required && gateExtras.required.total > 0 && (
                  <>
                    <div className="gateLabel">Required skills in your CV</div>
                    <Badge variant="value" tone={gateExtras.required.matched / gateExtras.required.total >= 0.5 ? "success" : "neutral"}>
                      {gateExtras.required.matched}/{gateExtras.required.total}
                    </Badge>
                    {!gateExtras.evidence && (
                      <p className="gateNote">
                        {gateExtras.required.missedKeywords.length > 0
                          ? `Not in your CV as it stands: ${gateExtras.required.missedKeywords.join(", ")}.`
                          : "Every required skill the job description names is in your CV."}
                      </p>
                    )}
                  </>
                )}
                {gateExtras?.evidence && gateExtras.evidence.items.length > 0 && (
                  <div className="atsGroup" data-evidence-map>
                    <div className="atsGroupLabel recs">What the job description asks for, and where your CV shows it</div>
                    <ul className="atsList">
                      {gateExtras.evidence.items
                        .filter((i) => i.importance !== "keyword" || i.status !== "gap" || i.kind !== "soft")
                        .slice(0, 16)
                        .map((i, n) => {
                          const gap = i.status === "gap" ? gapFor(gateExtras.gapCheck, i.term) : null;
                          return (
                          <li key={n} data-evidence-status={i.status} data-evidence-importance={i.importance} data-gap-class={gap?.class}>
                            <Badge variant="dot" tone={i.status === "experience" ? "hit" : i.status === "gap" || i.status === "learning" ? "miss" : "rec"}>
                              {i.status === "experience" ? "✓" : i.status === "gap" || i.status === "learning" ? "✕" : "◐"}
                            </Badge>
                            <span>
                              <strong>{i.term}</strong>
                              {i.importance === "required" ? " (required)" : i.importance === "preferred" ? " (preferred)" : ""} — {gap?.class === "rename" ? "not named in your CV" : EVIDENCE_LABEL[i.status]}
                              {i.where ? `: ${i.where}` : ""}
                              {i.evidence && (exampleLine(i.evidence, i.term) || coveredByTool(i.evidence, i.term)) && <> — “{i.evidence}”</>}
                              {gap?.class === "rename" && gap.line ? (
                                <>
                                  . Your CV may show it as &ldquo;{gap.line}&rdquo;{gap.where ? ` (${gap.where})` : ""}. If that is the same work, you can name it that way in your main CV.
                                </>
                              ) : null}
                              {gap?.class !== "rename" && i.status === "gap" && i.kind === "soft" ? ". Your CV never says it in words; show it with a real example if you have one." : ""}
                              {gap?.class !== "rename" && i.status === "gap" && i.kind !== "soft" ? ". Your CV does not show this at all. The tailored CV will not claim it. The letter may name your closest real experience instead." : ""}
                            </span>
                          </li>
                          );
                        })}
                    </ul>
                  </div>
                )}
                {companyHits.length > 0 && (
                  <div className={companyBlocks ? "limitNotice" : "gateNote"} role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-company-rules={companyBlocks ? "skip" : "review"}>
                    {companyBlocks ? "Skip" : "Review"}: {companyHits.map((h) => h.phrase).join("; ")}.
                    {companyBlocks ? (smartMode ? " The company said it will not accept this application." : " The company said it will not accept this application. Tailoring anyway still uses 1 tailored CV.") : ""}
                  </div>
                )}
                {coreGaps && (
                  <div className={coreGaps.blocks ? "limitNotice" : "gateNote"} role="status" style={{ marginBottom: 'var(--space-4)' }} data-gate-core-gaps={coreGaps.terms.length}>
                    {coreGaps.text}
                    {coreGaps.blocks && !smartMode ? " Tailoring anyway uses 1 tailored CV." : ""}
                  </div>
                )}
                <div className="gateActions">
                  {variants && variants.variants.length > 0 && (
                    <span className="providerPick" data-variant-pick={variantPick.variant?.id ?? "none"}>
                      <label htmlFor="variantSelect">Headline</label>
                      <select
                        id="variantSelect"
                        value={variantOverride ?? "auto"}
                        onChange={(e) => setVariantOverride(e.target.value === "auto" ? null : e.target.value)}
                        disabled={loading}
                        title={variantPick.reason}
                      >
                        <option value="auto">Auto{variantOverride ? "" : variantPick.variant ? ` — ${variantPick.variant.name}` : " — none"}</option>
                        {variants.variants.map((v) => (
                          <option key={v.id} value={v.id}>{v.name}</option>
                        ))}
                        <option value="none">None</option>
                      </select>
                    </span>
                  )}
                  {poolRunLine}
                  {isUnlimited && (
                    <span className="providerPick">
                      <label htmlFor="providerSelect">Provider</label>
                      <select
                        id="providerSelect"
                        value={provider}
                        onChange={(e) => setProvider(e.target.value as TailorProvider)}
                        disabled={loading}
                      >
                        <option value="anthropic">Claude</option>
                        <option value="openrouter">OpenRouter</option>
                      </select>
                      {ranProvider && ranProvider in PROVIDER_LABELS && (
                        <span className="providerRan">ran on {PROVIDER_LABELS[ranProvider as TailorProvider]}</span>
                      )}
                    </span>
                  )}
                </div>
                {error && !hasOwnNotice(errorType) && (
                  <StatusText style={{ marginTop: 'var(--space-3)' }} role="alert">{error}</StatusText>
                )}
              </Card>
            )}

  </>);
}
