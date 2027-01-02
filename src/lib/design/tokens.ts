// The paper look: paper, ink and one stamp colour. Every page on paper uses it.
// These values are written into design.css under [data-look="verdict"].
// The pages that are still dark keep the tokens on :root in globals.css.

export const verdict = {
  paper: "#F2EFE8",
  paper2: "#FBFAF6",
  ink: "#15130F",
  inkMuted: "#5E584E",
  line: "#CFC8BA",
  /** Fills and large text only. Small text uses stampText. */
  stamp: "#E8552B",
  stampText: "#B5320F",
  skip: "#6B655B",
  /** A hairline beside skip. Not for text: it misses AA on paper. */
  skipLine: "#A39C90",
} as const;

/** The canvas of the pages that keep the old look: --bg in globals.css. */
export const charcoal = "#0E0E10";

/** rem, small to display. */
export const typeScaleRem = [0.875, 1, 1.125, 1.375, 1.75, 2.5, 3.5] as const;

export const lineHeight = {
  body: 1.5,
  display: 1.1,
} as const;

/** px. */
export const spacePx = [4, 8, 12, 16, 24, 32, 48, 64] as const;

/** Verdict radii, px. */
export const verdictRadiusPx = {
  sm: 4,
  lg: 6,
} as const;

/** Minimum tap target, px. */
export const tapMinPx = 44;

/** Rise easing, shared. Verdict's thump uses VERDICT_THUMP_EASE. */
export const MOTION_EASE = "cubic-bezier(.2,.7,.2,1)";

/** Thump easing. Scale 2.4 -> .94 -> 1, rotate -7deg. */
export const VERDICT_THUMP_EASE = "cubic-bezier(.2,.9,.3,1.3)";

export const VERDICT_MOTION_MS = {
  thump: 340,
  rise: 300,
  fill: 1100,
} as const;

export const VERDICT_THUMP = {
  scaleFrom: 2.4,
  scaleMid: 0.94,
  scaleTo: 1,
  rotate: "-7deg",
} as const;

/** Hard shadow on hover: 3px 3px 0 ink. */
export const VERDICT_SHADOW_HOVER = `3px 3px 0 ${verdict.ink}`;

/** Root view-transition old/new duration. */
export const VIEW_TRANSITION_MS = 350;

export type VerdictMotionDurations = { thump: number; rise: number; fill: number };

/** prefers-reduced-motion zeroes thump, rise and fill. */
export function verdictMotionDurations(reducedMotion: boolean): VerdictMotionDurations {
  if (reducedMotion) return { thump: 0, rise: 0, fill: 0 };
  return {
    thump: VERDICT_MOTION_MS.thump,
    rise: VERDICT_MOTION_MS.rise,
    fill: VERDICT_MOTION_MS.fill,
  };
}

const TYPE_NAMES = ["sm", "base", "md", "lg", "xl", "2xl", "3xl"] as const;

function scaleAndSpace(vars: Record<string, string>) {
  typeScaleRem.forEach((size, i) => {
    vars[`--jh-text-${TYPE_NAMES[i]}`] = `${size}rem`;
  });
  for (const step of spacePx) {
    vars[`--jh-space-${step}`] = `${step}px`;
  }
}

/** Every custom property design.css writes under [data-look="verdict"], at full motion. */
export function cssVariables(): Record<string, string> {
  const motion = verdictMotionDurations(false);
  const vars: Record<string, string> = {
    "--jh-leading-body": String(lineHeight.body),
    "--jh-leading-display": String(lineHeight.display),
    "--jh-radius-sm": `${verdictRadiusPx.sm}px`,
    "--jh-radius-lg": `${verdictRadiusPx.lg}px`,
    "--jh-tap": `${tapMinPx}px`,
    "--jh-motion-thump": `${motion.thump}ms`,
    "--jh-motion-thump-ease": VERDICT_THUMP_EASE,
    "--jh-motion-rise": `${motion.rise}ms`,
    "--jh-motion-ease": MOTION_EASE,
    "--jh-motion-fill": `${motion.fill}ms`,
    "--jh-thump-from": String(VERDICT_THUMP.scaleFrom),
    "--jh-thump-mid": String(VERDICT_THUMP.scaleMid),
    "--jh-thump-to": String(VERDICT_THUMP.scaleTo),
    "--jh-thump-rotate": VERDICT_THUMP.rotate,
    "--jh-shadow-hover": VERDICT_SHADOW_HOVER,
    "--jh-paper": verdict.paper,
    "--jh-paper-2": verdict.paper2,
    "--jh-ink": verdict.ink,
    "--jh-ink-muted": verdict.inkMuted,
    "--jh-line": verdict.line,
    "--jh-stamp": verdict.stamp,
    "--jh-stamp-text": verdict.stampText,
    "--jh-skip": verdict.skip,
    "--jh-skip-line": verdict.skipLine,
    "--jh-font-stamp": 'var(--font-big-shoulders-stencil), "Big Shoulders Stencil", sans-serif',
    "--jh-font-body": 'var(--font-familjen-grotesk), "Familjen Grotesk", sans-serif',
    "--jh-font-mono": 'var(--font-jetbrains-mono), "JetBrains Mono", monospace',
  };
  scaleAndSpace(vars);
  return vars;
}

/** Verdict durations under prefers-reduced-motion. Every one is 0ms. */
export function verdictReducedMotionVariables(): Record<string, string> {
  const motion = verdictMotionDurations(true);
  return {
    "--jh-motion-thump": `${motion.thump}ms`,
    "--jh-motion-rise": `${motion.rise}ms`,
    "--jh-motion-fill": `${motion.fill}ms`,
  };
}
