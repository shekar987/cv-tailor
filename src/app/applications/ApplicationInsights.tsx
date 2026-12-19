import { MIN_DECIDED, MIN_FOR_VERDICT, insightsClosedLine, insightsOpenByDefault, seniorityOf, type Insights, type Bucket, type ScoreOutcome, type ScoreVerdict, type Seniority } from "@/lib/insights";
import { bandFor, type VisibilityBand } from "@/lib/visibilityVerdict";
import Card from "@/components/ui/Card";
import { normalizeStatus, hasProgressed, endedWithoutProgress } from "@/lib/tracker";
import { isColdOutreach } from "@/lib/coldEmails";
import { ROW_STYLE_LABELS } from "@/lib/formatStyles/ids";
import { useState } from "react";

// Does the score predict the outcome? Decided applications with a stored
// score, counted per band — the same weak / borderline / ready bands the
// score shows everywhere (lib/visibilityVerdict) — progressed against
// rejected, with the one honest statistic (the Mann-Whitney AUC) as a plain
// sentence and a fixed verdict label. Counts, never a model's grade; the
// panel says so when the score predicts nothing. The per-application list
// stays behind "As a table".
const VERDICT_LABEL: Record<ScoreVerdict, string> = { too_few: "Not enough results yet", no_signal: "No link found", weak: "Weak link", signal: "Clear link" };
const BAND_ROWS: { band: VisibilityBand; label: string; range: string }[] = [
  { band: "ready", label: "Ready", range: "75%+" },
  { band: "borderline", label: "Borderline", range: "50–74%" },
  { band: "weak", label: "Weak", range: "under 50%" },
];
function ScoreOutcomePanel({ s }: { s: ScoreOutcome }) {
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  const counts = BAND_ROWS.map((r) => {
    const inBand = s.points.filter((p) => bandFor(p.hits, p.total) === r.band);
    return { ...r, progressed: inBand.filter((p) => p.outcome === "progressed").length, rejected: inBand.filter((p) => p.outcome === "rejected").length };
  });
  const maxCount = Math.max(1, ...counts.flatMap((c) => [c.progressed, c.rejected]));
  const topProgressed = s.topOutcomes.filter((o) => o === "progressed").length;
  const topLine =
    s.points.length < s.topN
      ? null
      : s.topAllRejected
        ? `Your ${s.topN} highest-scoring applications with a result were all rejected.`
        : `Of your ${s.topN} highest-scoring applications with a result, ${topProgressed} progressed.`;
  const verdictLine =
    s.verdict === "too_few"
      ? `${s.points.length} scored application${s.points.length === 1 ? " has" : "s have"} a result${s.auc === null ? ", all of one kind" : ""}. We need ${MIN_FOR_VERDICT}, with both kinds of result, before we can say.`
      : s.verdict === "no_signal"
        ? "So far, a higher score has not meant a better result. Use the score as a checklist of the job's key words, not as a prediction."
        : s.verdict === "weak"
          ? "A weak relationship at best: higher scores progressed slightly more often."
          : "Higher scores have progressed more often.";
  return (
    <div className="scoreOutcome">
      <p className="fitEvidence scoreOutcome__read" data-score-read>
        {s.auc !== null && (
          <>
            Pick one progressed and one rejected application at random: the progressed one has the higher score{" "}
            <strong>{pct(s.auc)}</strong> of the time. 50% would mean the score tells you nothing.{" "}
          </>
        )}
        {verdictLine}
        {topLine ? ` ${topLine}` : ""}
      </p>
      <div className="scoreBands" role="img" aria-label="Decided applications by search-visibility band: progressed against rejected">
        <div className="scoreBands__legend" aria-hidden="true">
          <span><i className="scoreSwatch progressed" /> Progressed ({s.progressed})</span>
          <span><i className="scoreSwatch rejected" /> Rejected ({s.rejected})</span>
        </div>
        {counts.map((c) => (
          <div key={c.band} className="scoreBand" data-score-band={c.band}>
            <div className="scoreBand__label">
              <strong>{c.label}</strong>
              <span>{c.range}</span>
            </div>
            <div className="scoreBand__bars">
              {(["progressed", "rejected"] as const).map((o) => {
                const n = c[o];
                return (
                  <div key={o} className={"scoreBar " + o} title={`${n} ${o} with a ${c.label.toLowerCase()} score`}>
                    <div className="scoreBar__fill" style={{ width: `${Math.max(n ? 4 : 0, Math.round((n / maxCount) * 100))}%` }} />
                    <span className="scoreBar__n">{n}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <ul className="scoreOutcome__notes">
        <li>
          Mean score: rejected <strong>{pct(s.meanRejected)}</strong> across {s.rejected}; progressed <strong>{pct(s.meanProgressed)}</strong> across {s.progressed}.
        </li>
        {s.unscoredDecided > 0 && (
          <li>
            {s.unscoredDecided} application with a result{s.unscoredDecided === 1 ? " has" : "s have"} no stored score and {s.unscoredDecided === 1 ? "is" : "are"} not counted here.
          </li>
        )}
        {s.pendingScored > 0 && <li>{s.pendingScored} scored application{s.pendingScored === 1 ? " is" : "s are"} still open.</li>}
      </ul>
      <details className="scoreTable">
        <summary>As a table</summary>
        <table>
          <thead>
            <tr>
              <th>Company</th>
              <th>Role</th>
              <th>Score</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {s.points.map((p, i) => (
              <tr key={i} data-score-point={p.outcome}>
                <td>{p.company}</td>
                <td>{p.role}</td>
                <td>
                  {p.hits}/{p.total} ({Math.round(p.score * 100)}%)
                </td>
                <td>{p.outcome}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

// The "What's working" headline as tiles: the rate, what is open, what the
// bands can use, and what the data lacks — each a figure with its own
// label, instead of one paragraph of numbers.
const LANE_LABEL: Record<Seniority, string> = { junior: "Junior / graduate titles", mid: "Mid-level titles", senior: "Senior titles" };
type Lane = { level: Seniority; applied: number; decided: number; progressed: number; rate: number | null };

// Progression by the LEVEL the role title reads as (lib/insights seniorityOf,
// over every submitted row — hand-added ones too): the owner's 448 rows on
// 7 Oct read 351 mid-level with 1 progressed against 88 junior with 5, and
// nothing else in the tracker separated outcomes at all. A rate shows only
// from MIN_DECIDED decided applications, as every other bucket.
export function laneStats(rows: { role: string; status: string; source?: string | null }[]): Lane[] {
  return (["junior", "mid", "senior"] as Seniority[]).map((level) => {
    // Cold emails and speculative outreach name no job, so they sit in no lane.
    const lane = rows.filter((r) => { const s = normalizeStatus(r.status); return s !== "saved" && s !== "withdrawn" && !isColdOutreach(r) && seniorityOf(r.role) === level; });
    const progressed = lane.filter((r) => hasProgressed(r.status)).length;
    const decided = progressed + lane.filter((r) => endedWithoutProgress(r.status)).length;
    return { level, applied: lane.length, decided, progressed, rate: decided >= MIN_DECIDED ? progressed / decided : null };
  });
}

function LaneTile({ lanes }: { lanes: Lane[] }) {
  const rated = lanes.filter((l) => l.rate !== null);
  if (rated.length === 0) return null;
  const best = [...rated].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0))[0];
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  return (
    <div className="statTile" data-stat="lane" data-lane-best={best.level}>
      <span className="statTile__value">{pct(best.rate ?? 0)}</span>
      <span className="statTile__label">{LANE_LABEL[best.level]} progress most</span>
      <span className="statTile__sub">
        {lanes
          .map((l) => `${LANE_LABEL[l.level].replace(" titles", "")}: ${l.rate === null ? `${l.decided} of ${MIN_DECIDED} results needed` : `${pct(l.rate)} of ${l.decided} with a result`} (${l.applied} applied)`)
          .join(" · ")}. Read off each application&apos;s title.
      </span>
    </div>
  );
}

// Progression by format style (lib/insights byStyle): the question the
// CareerSet trial asks. A style's rate shows only from MIN_DECIDED decided
// applications; rows with no recorded style are counted, never compared.
function StyleTile({ insights }: { insights: Insights }) {
  if (insights.byStyle.length === 0) return null;
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  const rated = insights.byStyle.filter((b) => b.rate !== null);
  const best = rated.length > 0 ? [...rated].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0))[0] : null;
  return (
    <div className="statTile" data-stat="style" data-style-best={best ? best.key : "none"}>
      <span className="statTile__value">{best ? pct(best.rate ?? 0) : "—"}</span>
      <span className="statTile__label">
        {rated.length >= 2 ? `${best!.label} style progresses most` : best ? `${best.label} style, so far` : "Format style: not enough results yet"}
      </span>
      <span className="statTile__sub">
        {insights.byStyle
          .map((b) => `${b.label}: ${b.rate === null ? `${b.progressed + b.rejected} of ${MIN_DECIDED} results needed` : `${pct(b.rate)} of ${b.progressed + b.rejected} with a result`} (${b.n} applied)`)
          .join(" · ")}
        {insights.styleNotRecorded > 0 ? ` · ${insights.styleNotRecorded} with no recorded style, not compared` : ""}.
      </span>
    </div>
  );
}

function InsightsSummary({ insights, withoutJd, withoutCv, lanes, showStyle }: { insights: Insights; withoutJd: number; withoutCv: number; lanes: Lane[]; showStyle: boolean }) {
  const open = insights.counted - insights.decided;
  const unscored = insights.counted - insights.scored;
  // The tab is "Rejected / closed" and holds withdrawn applications too, which the rate leaves
  // out. The tile uses the tab's word and the tab's number, and says which are not counted
  // (14 Nov 2026, Chunk 27: the tab said "Closed 9" and this tile "9 rejected").
  const withdrawn = Math.max(0, insights.total - insights.counted - insights.readyToSubmit);
  return (
    <div className="statGrid" data-insights-summary>
      <LaneTile lanes={lanes} />
      {showStyle && <StyleTile insights={insights} />}
      <div className="statTile" data-stat="rate">
        <span className="statTile__value">{insights.overallRate === null ? "—" : `${Math.round(insights.overallRate * 100)}%`}</span>
        <span className="statTile__label">Reached screening or further</span>
        <span className="statTile__sub">
          {insights.overallRate === null
            ? `${insights.decided} of the ${MIN_DECIDED} results needed`
            : `${insights.progressed} of ${insights.decided} with a result`}
        </span>
      </div>
      <div className="statTile" data-stat="open">
        <span className="statTile__value">{open}</span>
        <span className="statTile__label">Still waiting</span>
        <span className="statTile__sub">
          <span data-stat-closed={insights.rejected + withdrawn}>{insights.rejected + withdrawn} rejected / closed</span>
          {withdrawn > 0 ? ` (${withdrawn} withdrawn, not counted)` : ""} · {insights.progressed} progressed
          {insights.readyToSubmit > 0 ? ` · ${insights.readyToSubmit} ready to submit, not counted` : ""}
        </span>
      </div>
      <div className="statTile" data-stat="scored">
        <span className="statTile__value">
          {insights.scored}
          <small> / {insights.counted}</small>
        </span>
        <span className="statTile__label">With a search-visibility score</span>
        <span className="statTile__sub">
          {insights.scored === 0
            ? "kept from the next tailored CV you save"
            : `${insights.gated > 0 ? `${insights.gated} also ${insights.gated === 1 ? "has" : "have"} the free check's advice saved` : "None has the free check's advice saved yet"}${unscored > 0 ? `. ${unscored} ${unscored === 1 ? "has" : "have"} no score` : ""}`}
        </span>
      </div>
      {withoutJd + withoutCv > 0 && (
        <div className="statTile" data-stat="gaps">
          <span className="statTile__value">{withoutJd > 0 ? withoutJd : withoutCv}</span>
          <span className="statTile__label">{withoutJd > 0 ? "Without a job description" : "Added by hand, no CV file"}</span>
          <span className="statTile__sub" data-insights-gaps>
            {withoutJd > 0 && `${withoutJd} application${withoutJd === 1 ? " has" : "s have"} no job description`}
            {withoutJd > 0 && withoutCv > 0 && "; "}
            {withoutCv > 0 && `${withoutCv} added by hand ${withoutCv === 1 ? "has" : "have"} no CV file`}. We cannot learn anything from them. Add the job description and the CV on each application.
          </span>
        </div>
      )}
    </div>
  );
}

// One "What's working" group: a bar per bucket, filled to its progression
// rate. A bucket with too few decided applications shows no rate — a 1-of-1
// "100%" would mislead.
function InsightGroup({ title, buckets }: { title: string; buckets: Bucket[] }) {
  if (buckets.length === 0) return null;
  return (
    <div className="atsGroup">
      <div className="atsGroupLabel recs">{title}</div>
      <div className="fitBars">
        {buckets.map((b) => {
          const decided = b.progressed + b.rejected;
          const right =
            b.rate === null
              ? decided === 0
                ? "none decided yet"
                : `not enough results yet (${decided})`
              : `${Math.round(b.rate * 100)}% progressed (${b.progressed} of ${decided})`;
          return (
            <div key={b.key} data-insight-bucket={b.key}>
              <div className="fitBarTop">
                <span>
                  {b.label} · {b.n} application{b.n === 1 ? "" : "s"}
                </span>
                <span>{right}</span>
              </div>
              <div className="fitBarTrack">
                <div className="fitBarFill" style={{ width: `${Math.round((b.rate ?? 0) * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function ApplicationInsights({insights, scoreOutcome, insightsNote, lanes, withoutCv, withoutJd, isOwner}: {
  insights: Insights | null; scoreOutcome: ScoreOutcome | null; insightsNote: string;
  lanes: Lane[]; withoutCv: number; withoutJd: number; isOwner: boolean;
}) {
  const [showInsights, setShowInsights] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState<boolean | null>(null);
  const insightsAvailable = !!insights && (insights.counted >= 5 || (!!scoreOutcome && scoreOutcome.points.length > 0));
  const insightsShown = insightsOpen ?? insightsOpenByDefault(insights?.decided ?? 0);
  return <>
        {insightsAvailable && insights && (
          <Card data-insights data-open={insightsShown ? "" : undefined} title={insightsNote || undefined}>
            <div className="appsPanelHead">
              <span className="appsPanelTitle">Insights</span>
              <button
                type="button"
                className="appsActionBtn"
                onClick={() => setInsightsOpen(!insightsShown)}
                aria-expanded={insightsShown}
                aria-label={insightsShown ? "Hide Insights" : "Show Insights"}
                data-insights-toggle
              >
                {insightsShown ? "Hide" : "Show"}
              </button>
            </div>
            {!insightsShown && (
              <p className="fitEvidence" data-insights-closed>{insightsClosedLine(insights.decided)}</p>
            )}
            {insightsShown && insights.counted >= 5 && (
              <>
                <div className="appsPanelHead">
                  <span className="appsPanelTitle">How your applications are doing</span>
                  <button
                    type="button"
                    className="appsActionBtn"
                    onClick={() => setShowInsights((v) => !v)}
                    aria-expanded={showInsights}
                  >
                    {showInsights ? "Hide details" : "Show details"}
                  </button>
                </div>
                <InsightsSummary insights={insights} withoutJd={withoutJd} withoutCv={withoutCv} lanes={lanes} showStyle={isOwner} />
              </>
            )}
            {insightsShown && insights.counted >= 5 && showInsights && (
              <>
                <InsightGroup title="By search visibility of the saved CV" buckets={insights.byVisibility} />
                <InsightGroup title="By required-skill coverage" buckets={insights.byRequired} />
                <InsightGroup title="By the free check's advice" buckets={insights.byGate} />
                <InsightGroup title="By role seniority" buckets={insights.bySeniority} />
                <InsightGroup title="By role" buckets={insights.byRole} />
                <InsightGroup title="By company" buckets={insights.byCompany} />
                <InsightGroup title="By how the application was added" buckets={insights.bySource} />
                <InsightGroup title="By follow-up date" buckets={insights.byFollowup} />
                <InsightGroup title="By page count of the CV sent" buckets={insights.byPages} />
                <InsightGroup title="By the age of the job advert when you applied" buckets={insights.byPostingAge} />
                {isOwner && <InsightGroup title="By format style" buckets={insights.byStyle} />}
                {insights.byVisibility.length + insights.byRequired.length + insights.byGate.length === 0 && (
                  <p className="fitEvidence">
                    Score and eligibility groups appear when applications saved from Tailor have a result.
                  </p>
                )}
              </>
            )}
          </Card>
        )}

        {insightsShown && scoreOutcome && scoreOutcome.points.length > 0 && (
          <Card data-score-outcome data-score-verdict={scoreOutcome.verdict}>
            <div className="appsPanelHead">
              <span className="appsPanelTitle">Do higher scores get further?</span>
              <span className="verdictPill" data-verdict={scoreOutcome.verdict}>{VERDICT_LABEL[scoreOutcome.verdict]}</span>
            </div>
            <ScoreOutcomePanel s={scoreOutcome} />
          </Card>
        )}
  </>;
}
