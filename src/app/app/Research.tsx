import { companyNamesMatch } from "@/lib/companyMatch";
import { ResearchDisclosure } from "./CalmTailor";
import { researchButtonLabel } from "@/lib/routingText";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import FormField from "@/components/ui/FormField";
import StatusText from "@/components/ui/StatusText";
import { fitTier } from "@/lib/fitScore";
import { FIT_LABELS } from "@/lib/visibilityVerdict";
import { type TailorView, FIT_COMPONENT_META, realValue } from "./useTailor";

export default function Research({ view, onChoose }: { view: TailorView; onChoose?: () => void }) {
  const { masterCvText, companyUrl, setCompanyUrl, handleResearch, researchLoading, loading, usage, researchError, research, showAllOpenings, applyOpening, setShowAllOpenings, runColdOutreachTailor, isUnlimited, recipientName, setRecipientName, personalNote, setPersonalNote, handleExtra, extrasLoading, coldEmail, result, coldEmailError, coldEmailCheck, copyColdEmail, emailCopied } = view;
  // Each part of the fit read goes under "What fits" or "What is missing" by the
  // same line that makes a low tier (JH-98). The part scores are never shown. Hard
  // skills are capped by the keyword match, so a low part can still name a tool the
  // CV shows: that line is not a gap.
  const fitLines = FIT_COMPONENT_META.flatMap(({ key, label }) => {
    const c = research?.fitScore?.components?.[key];
    return c?.evidence && typeof c.score === "number" ? [{ label, text: c.evidence, fits: fitTier(c.score) !== "low" || (key === "hard_skills" && !!research?.fitScore?.matched_stack?.length) }] : [];
  });
  const gaps = research?.fitScore?.honest_gaps;
  const fitGroups = [
    { title: "What fits", lines: fitLines.filter((l) => l.fits) },
    { title: "What is missing", lines: [...(gaps ? [{ label: "Honest gaps", text: gaps }] : []), ...fitLines.filter((l) => !l.fits)] },
  ];
  return (<>
        {masterCvText && (
          <Card>
            <ResearchDisclosure>
            <FormField
              label="Company website"
              htmlFor="companyUrl"
              help="Paste the company's website. We read the site and its job adverts, then say in words how well your CV fits the company, and why. This counts as 1 tailored CV: it uses one of your free ones, and one of today's 3. Looking up the same company again is free for 7 days."
            >
              <div className="researchRow">
                <Input
                  id="companyUrl"
                  value={companyUrl}
                  onChange={(e) => setCompanyUrl(e.target.value)}
                  placeholder="e.g. deliveroo.co.uk"
                  autoComplete="off"
                  spellCheck={false}
                />
                <Button variant="secondary" onClick={() => handleResearch()} disabled={researchLoading || loading}>
                  {researchLoading ? "Researching…" : researchButtonLabel(usage)}
                </Button>
              </div>
            </FormField>
            {researchError && (
              <StatusText style={{ marginTop: "var(--space-3)" }} role="alert">{researchError}</StatusText>
            )}

            {research && !researchLoading && (
              <Card variant="dashed">
                <div className="researchHead">
                  <div>
                    <div className="gateLabel">Company profile</div>
                    <div className="researchName">{research.profile?.company_name || companyUrl}</div>
                    {research.domain && <div className="fitEvidence">{research.domain}</div>}
                  </div>
                  <button type="button" className="inlineLink researchRefresh" onClick={() => handleResearch(true)}>
                    {research.cached ? "Saved result — research again" : "Research again"}
                  </button>
                </div>
                {research.profile?.what_they_build && (
                  <p className="gateNote">
                    {research.profile.what_they_build}
                    {research.profile.target_audience && <> Audience: {research.profile.target_audience}.</>}
                    {research.profile.ai_footprint && <> {research.profile.ai_footprint}</>}
                  </p>
                )}

                {research.fitScore && typeof research.fitScore.total === "number" && (
                  <div className="fitBlock">
                    <div className="fitHeader">
                      <span className="fitTierBadge">{FIT_LABELS[research.fitScore.tier ?? "low"]}</span>
                    </div>
                    {research.fitScore.headline && <p className="gateNote">{research.fitScore.headline}</p>}
                    {fitGroups.map(({ title, lines }) => lines.length > 0 && (
                      <div className="atsGroup" key={title}>
                        <div className="atsGroupLabel recs">{title}</div>
                        <ul className="atsList">
                          {lines.map((l) => (
                            <li key={l.label}><span><strong>{l.label}:</strong> {l.text}</span></li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}

                {Array.isArray(research.stackKeywords) && research.stackKeywords.length > 0 && (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">
                      Engineering stack — from {research.jobBoard?.count ?? research.openings?.length ?? 0} live job ads
                    </div>
                    <div className="stackChips">
                      {research.stackKeywords.map((k) => {
                        const matched = research.fitScore?.matched_stack?.some(
                          (m) => m.toLowerCase() === k.keyword.toLowerCase()
                        );
                        return (
                          <span key={k.keyword} className={"stackChip" + (matched ? " matched" : "")}>
                            {matched ? "✓ " : ""}{k.keyword}
                          </span>
                        );
                      })}
                    </div>
                    <p className="fitEvidence">✓ = already evidenced in your main CV.</p>
                  </div>
                )}

                {Array.isArray(research.websiteStack) && research.websiteStack.length > 0 && (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">Their website runs on</div>
                    <div className="stackChips">
                      {research.websiteStack.map((s) => (
                        <span key={s} className="stackChip muted">{s}</span>
                      ))}
                    </div>
                    <p className="fitEvidence">
                      Website tech ≠ engineering stack — the job ads above are the real hiring signal.
                    </p>
                  </div>
                )}

                {Array.isArray(research.openings) && research.openings.length > 0 && (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">
                      Open roles ({research.openings.length})
                      {research.jobBoard?.provider && <> — via {research.jobBoard.provider}</>}
                    </div>
                    <ul className="openingsList">
                      {(showAllOpenings ? research.openings : research.openings.slice(0, 6)).map((o, i) => (
                        <li key={i}>
                          <button
                            type="button"
                            className="openingBtn"
                            onClick={() => { applyOpening(o); onChoose?.(); }}
                            disabled={loading}
                            title="Use this job ad as the job description below"
                          >
                            <span className="openingTitle">{o.title}</span>
                            {o.location && <span className="openingLoc">{o.location}</span>}
                            <span className="openingUse">Use this job ↓</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {research.openings.length > 6 && (
                      <button
                        type="button"
                        className="inlineLink"
                        onClick={() => setShowAllOpenings((v) => !v)}
                      >
                        {showAllOpenings ? "Show fewer" : `Show all ${research.openings.length} roles`}
                      </button>
                    )}
                  </div>
                )}

              </Card>
            )}
            </ResearchDisclosure>
            <details data-outreach>
              <summary>Cold email</summary>
              {!research ? <p>Research the company first.</p> : <>
                {/* Cold outreach — a SEPARATE flow from the JD box: tailor
                    CV + cover letter straight from the research (no posted
                    job, no keyword gate), then draft the email to send with
                    the CV attached (email is owner-only; server enforces). */}
                {research.profile && (research.profile.company_name || research.profile.what_they_build) ? (
                  <div className="atsGroup">
                    <div className="atsGroupLabel recs">Contact the company directly (no job advert needed)</div>
                    <p className="gateNote" style={{ marginBottom: "var(--space-3)" }}>
                      Tailors your CV and cover letter to {research.profile.company_name || "this company"}&apos;s
                      real stack from the research — completely separate from the job description.
                    </p>
                    <div className="gateActions">
                      <Button variant="secondary" onClick={runColdOutreachTailor} disabled={loading || researchLoading}>
                        {loading
                          ? "Tailoring…"
                          : isUnlimited
                            ? "Tailor CV + cover letter + cold email"
                            : "Tailor CV + cover letter for this company"}
                      </Button>
                    </div>

                    {isUnlimited && (
                      <>
                        <div className="outreachInputs">
                          <Input
                            value={recipientName}
                            onChange={(e) => setRecipientName(e.target.value)}
                            aria-label="Recipient's name (optional)"
                            placeholder="Recipient's name (optional)"
                            maxLength={80}
                            autoComplete="off"
                          />
                          <Input
                            value={personalNote}
                            onChange={(e) => setPersonalNote(e.target.value)}
                            aria-label="One true line about how you know them (optional)"
                            placeholder="One TRUE line about how you know them (optional)"
                            maxLength={300}
                            autoComplete="off"
                          />
                        </div>
                        <p className="fitEvidence">
                          Left empty, the email skips the personal line — it never invents a connection.
                        </p>
                        <div className="gateActions" style={{ marginTop: "var(--space-3)" }}>
                          <Button
                            variant="secondary"
                            onClick={() => handleExtra("cold_email")}
                            disabled={extrasLoading !== ""}
                          >
                            {extrasLoading === "cold_email" ? "Writing…" : coldEmail ? "Rewrite cold email" : "Cold email draft"}
                          </Button>
                          <span className="fitEvidence">
                            {!result?.analysis
                              ? "No role selected — it pitches speculatively."
                              : companyNamesMatch(realValue(result.analysis.company_name), research.profile?.company_name)
                                ? "References the tailored role."
                                : "The tailored role is for a different company — it pitches speculatively."}
                          </span>
                          {coldEmailError && (
                            <StatusText as="span" role="alert">{coldEmailError}</StatusText>
                          )}
                        </div>
                        {coldEmail && (
                          <div className="extraBlock">
                            <div className="gateLabel">Ready to send — attach your downloaded CV</div>
                            <p className="extraText">{coldEmail}</p>
                            {coldEmailCheck && coldEmailCheck.skillViolations.length + coldEmailCheck.numberViolations.length > 0 && (
                              <p className="fitEvidence" role="status" data-email-claim-check>
                                Claims check:{" "}
                                {[
                                  ...coldEmailCheck.skillViolations.map((s) => `${s.skill} is marked learning`),
                                  ...coldEmailCheck.numberViolations.map((n) =>
                                    n.kind === "absent" ? `${n.figure} isn't on your CV` : `${n.figure} is used in a different context`
                                  ),
                                ].join("; ")}
                                . Rewrite the email or edit before sending.
                              </p>
                            )}
                            <button type="button" className="inlineLink" onClick={copyColdEmail}>
                              {emailCopied ? "Copied ✓" : "Copy email"}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className="atsGroup">
                    <p className="gateNote" style={{ marginBottom: 0 }}>
                      This research came back without company details, so tailoring and outreach are
                      unavailable for it — use &quot;research again&quot; above to refresh.
                    </p>
                  </div>
                )}
              </>}
            </details>
          </Card>
        )}
  </>);
}
