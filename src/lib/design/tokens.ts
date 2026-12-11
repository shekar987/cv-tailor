// Opt-in looks for the screens that have not shipped yet.
// Trace is the warm-paper home. Board is the departures tracker.
// Existing pages keep the charcoal + amber tokens on :root in globals.css.
// These values are written into design.css only under [data-look="trace"]
// and [data-look="board"].

export const trace = {
  paper: "#F6F5F1",
  paper2: "#EDEBE4",
  ink: "#121417",
  inkMuted: "#565A61",
  line: "#D9D6CD",
  match: "#2F5BFF",
  miss: "#B4532A",
  ok: "#1F7A4D",
  focus: "#2F5BFF",
} as const;

export const board = {
  bg: "#0B0B0C",
  tile: "#17171A",
  amber: "#F2B33D",
  amberDim: "#8A6A2A",
  text: "#F4EFE4",
  muted: "#9A968C",
  focus: "#F2B33D",
} as const;

/** rem, small to display. */
export const typeScaleRem = [0.875, 1, 1.125, 1.375, 1.75, 2.5, 3.5] as const;

export const lineHeight = {
  body: 1.5,
  display: 1.1,
} as const;

/** px. */
export const spacePx = [4, 8, 12, 16, 24, 32, 48, 64] as const;

export const radiusPx = {
  sm: 6,
  lg: 12,
} as const;

/** Minimum tap target, px. */
export const tapMinPx = 44;

export const MOTION_EASE = "cubic-bezier(.2,.7,.2,1)";

export const MOTION_MS = {
  rise: 240,
  linkDraw: 420,
  flip: 90,
} as const;

export type MotionDurations = { rise: number; linkDraw: number; flip: number };

/** prefers-reduced-motion zeroes every duration. The easing does not change. */
export function motionDurations(reducedMotion: boolean): MotionDurations {
  if (reducedMotion) return { rise: 0, linkDraw: 0, flip: 0 };
  return { rise: MOTION_MS.rise, linkDraw: MOTION_MS.linkDraw, flip: MOTION_MS.flip };
}

export type Look = "trace" | "board";

const TYPE_NAMES = ["sm", "base", "md", "lg", "xl", "2xl", "3xl"] as const;

function sharedVariables(): Record<string, string> {
  const motion = motionDurations(false);
  const vars: Record<string, string> = {
    "--jh-leading-body": String(lineHeight.body),
    "--jh-leading-display": String(lineHeight.display),
    "--jh-radius-sm": `${radiusPx.sm}px`,
    "--jh-radius-lg": `${radiusPx.lg}px`,
    "--jh-tap": `${tapMinPx}px`,
    "--jh-motion-rise": `${motion.rise}ms`,
    "--jh-motion-ease": MOTION_EASE,
    "--jh-motion-link-draw": `${motion.linkDraw}ms`,
    "--jh-motion-flip": `${motion.flip}ms`,
    "--jh-ok": trace.ok,
    "--jh-miss": trace.miss,
    "--jh-chip-label": trace.paper,
  };
  typeScaleRem.forEach((size, i) => {
    vars[`--jh-text-${TYPE_NAMES[i]}`] = `${size}rem`;
  });
  for (const step of spacePx) {
    vars[`--jh-space-${step}`] = `${step}px`;
  }
  return vars;
}

/** Every custom property design.css writes for one look, at full motion. */
export function cssVariables(look: Look): Record<string, string> {
  const shared = sharedVariables();
  if (look === "trace") {
    return {
      ...shared,
      "--jh-paper": trace.paper,
      "--jh-paper-2": trace.paper2,
      "--jh-ink": trace.ink,
      "--jh-ink-muted": trace.inkMuted,
      "--jh-line": trace.line,
      "--jh-match": trace.match,
      "--jh-focus": trace.focus,
      "--jh-font-display": 'var(--font-newsreader), "Newsreader", serif',
      "--jh-font-body": 'var(--font-inter), "Inter", sans-serif',
    };
  }
  return {
    ...shared,
    "--jh-bg": board.bg,
    "--jh-tile": board.tile,
    "--jh-amber": board.amber,
    "--jh-amber-dim": board.amberDim,
    "--jh-text": board.text,
    "--jh-muted": board.muted,
    "--jh-focus": board.focus,
    "--jh-font-label": 'var(--font-archivo), "Archivo", sans-serif',
    "--jh-font-flap": 'var(--font-doto), "Doto", sans-serif',
  };
}

/** Durations under prefers-reduced-motion. Every one is 0ms. */
export function reducedMotionVariables(): Record<string, string> {
  const motion = motionDurations(true);
  return {
    "--jh-motion-rise": `${motion.rise}ms`,
    "--jh-motion-link-draw": `${motion.linkDraw}ms`,
    "--jh-motion-flip": `${motion.flip}ms`,
  };
}
