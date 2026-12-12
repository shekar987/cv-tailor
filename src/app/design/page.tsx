import type { Metadata } from "next";
import { boardFontClass, traceFontClass } from "./fonts";

const FLAP = "DEPART";

export const metadata: Metadata = {
  title: "Design preview",
  robots: { index: false, follow: false },
  alternates: { canonical: "/design" },
};

export default function DesignPreview() {
  return (
    <main className="jh-preview">
      <h1>Design preview</h1>
      <p className="jh-preview-note">Sample screens. Nothing here is a CV.</p>
      <div className="jh-looks">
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
