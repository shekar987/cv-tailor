import type { CSSProperties } from "react";
import type { Metadata, Viewport } from "next";
import { charcoal } from "@/lib/design/tokens";
import { bigShouldersStencilClass } from "../fonts/bigShouldersStencil.ts";
import { boardFontClass, traceFontClass, verdictFontClass } from "./fonts";

const FLAP = "DEPART";
const sampleCount = { "--jh-count-to": "12" } as CSSProperties;

export const metadata: Metadata = {
  title: "Design preview",
  robots: { index: false, follow: false },
  alternates: { canonical: "/design" },
};

export const viewport: Viewport = { themeColor: charcoal };

export default function DesignPreview() {
  return (
    <main className="jh-preview" id="content">
      <h1>Design preview</h1>
      <p className="jh-preview-note">Sample screens. Nothing here is a CV.</p>
      <div className="jh-looks">
        <section data-look="verdict" className={`${verdictFontClass} ${bigShouldersStencilClass}`}>
          <p className="jh-meta">Sample receipt</p>
          <h2 className="jh-display">Applies only where you can win.</h2>
          <p className="jh-note">Paper, ink, and one stamp colour.</p>
          <p className="jh-figure">
            <span className="jh-count" style={sampleCount} aria-hidden="true" />
            <span className="srOnly">12</span>
            <span className="jh-meta">of 15 · sample</span>
          </p>
          <div className="jh-stamps">
            <span className="jh-stamp jh-stamp--apply">Apply</span>
            <span className="jh-stamp jh-stamp--skip">Skip</span>
            <span className="jh-stamp jh-stamp--ready">Ready</span>
            <span className="jh-stamp jh-stamp--needs-you">Needs you</span>
            <span className="jh-stamp jh-stamp--sent-postmark">Sent</span>
          </div>
          <div className="jh-controls">
            <button className="jh-btn jh-btn--primary" type="button">Primary</button>
            <button className="jh-btn jh-btn--secondary" type="button">Secondary</button>
            <button className="jh-btn jh-btn--quiet" type="button">Quiet</button>
            <label className="jh-field">
              <span>Role</span>
              <input className="jh-input" type="text" placeholder="Sample role" autoComplete="off" />
            </label>
          </div>
          <div className="jh-card">
            <p className="jh-meta">12 of 15 · sample terms · not a score</p>
          </div>
        </section>
        <section data-look="trace" className={traceFontClass}>
          <h2 className="jh-display">Traced to your CV</h2>
          <p className="jh-note">Sample requirement, linked to a sample line.</p>
          <div className="jh-controls">
            <button className="jh-btn jh-btn--primary" type="button">Primary</button>
            <button className="jh-btn jh-btn--quiet" type="button">Quiet</button>
            <label className="jh-field">
              <span>Role</span>
              <input className="jh-input" type="text" placeholder="Sample role" autoComplete="off" />
            </label>
          </div>
          <div className="jh-card">
            <ul className="jh-chips">
              <li className="jh-chip jh-chip--ok">Matched</li>
              <li className="jh-chip jh-chip--miss">Missed</li>
              <li className="jh-chip jh-chip--stretch">Stretch</li>
            </ul>
            <div className="jh-rule" />
            <div className="jh-trace">
              <a className="jh-trace-req" href="#sample-cv-line">Requirement: TypeScript</a>
              <span className="jh-link-line" aria-hidden="true" />
              <p className="jh-trace-cv" id="sample-cv-line">CV line: Built a sample API in TypeScript</p>
            </div>
          </div>
        </section>
        <section data-look="board" className={boardFontClass}>
          <p className="jh-board-label">Departures</p>
          <h2 className="jh-note">Sample board</h2>
          <div className="jh-flap-word" role="img" aria-label="Depart">
            {FLAP.split("").map((letter, index) => (
              <span key={index} className="jh-flap" aria-hidden="true">{letter}</span>
            ))}
          </div>
          <div className="jh-controls">
            <button className="jh-btn jh-btn--primary" type="button">Primary</button>
            <button className="jh-btn jh-btn--quiet" type="button">Quiet</button>
            <label className="jh-field">
              <span>Gate</span>
              <input className="jh-input" type="text" placeholder="Sample gate" autoComplete="off" />
            </label>
          </div>
          <div className="jh-card">
            <ul className="jh-chips">
              <li className="jh-chip jh-chip--ok">Matched</li>
              <li className="jh-chip jh-chip--miss">Missed</li>
              <li className="jh-chip jh-chip--stretch">Stretch</li>
            </ul>
          </div>
        </section>
      </div>
    </main>
  );
}
