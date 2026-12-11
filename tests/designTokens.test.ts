import { test } from "node:test";
import assert from "node:assert/strict";
import {
  board,
  cssVariables,
  DEFAULT_LOOK,
  lineHeight,
  motionDurations,
  MOTION_EASE,
  MOTION_MS,
  radiusPx,
  spacePx,
  tapMinPx,
  trace,
  typeScaleRem,
  verdict,
  verdictMotionDurations,
  verdictRadiusPx,
  VERDICT_MOTION_MS,
  VERDICT_SHADOW_HOVER,
  VERDICT_THUMP,
  VERDICT_THUMP_EASE,
  VIEW_TRANSITION_MS,
} from "../src/lib/design/tokens.ts";

// WCAG 2 relative luminance. Body text is 4.5:1. Large text and UI edges are 3:1.
function luminance(hex: string): number {
  const channels = hex.slice(1).match(/../g)!.map((h) => {
    const v = parseInt(h, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(fg: string, bg: string): number {
  const hi = Math.max(luminance(fg), luminance(bg));
  const lo = Math.min(luminance(fg), luminance(bg));
  return (hi + 0.05) / (lo + 0.05);
}

type Pair = { name: string; fg: string; bg: string; min: number };

const pairs: Pair[] = [
  { name: "trace ink on paper", fg: trace.ink, bg: trace.paper, min: 4.5 },
  { name: "trace ink on paper-2", fg: trace.ink, bg: trace.paper2, min: 4.5 },
  { name: "trace ink-muted on paper", fg: trace.inkMuted, bg: trace.paper, min: 4.5 },
  { name: "trace ink-muted on paper-2", fg: trace.inkMuted, bg: trace.paper2, min: 4.5 },
  { name: "trace match on paper", fg: trace.match, bg: trace.paper, min: 4.5 },
  { name: "trace miss on paper", fg: trace.miss, bg: trace.paper, min: 4.5 },
  { name: "trace ok on paper", fg: trace.ok, bg: trace.paper, min: 4.5 },
  { name: "trace paper on ink", fg: trace.paper, bg: trace.ink, min: 4.5 },
  { name: "trace chip label on ok", fg: trace.paper, bg: trace.ok, min: 4.5 },
  { name: "trace chip label on miss", fg: trace.paper, bg: trace.miss, min: 4.5 },
  { name: "board text on bg", fg: board.text, bg: board.bg, min: 4.5 },
  { name: "board text on tile", fg: board.text, bg: board.tile, min: 4.5 },
  { name: "board muted on bg", fg: board.muted, bg: board.bg, min: 4.5 },
  { name: "board muted on tile", fg: board.muted, bg: board.tile, min: 4.5 },
  { name: "board amber on bg", fg: board.amber, bg: board.bg, min: 4.5 },
  { name: "board amber on tile", fg: board.amber, bg: board.tile, min: 4.5 },
  { name: "board bg on amber", fg: board.bg, bg: board.amber, min: 4.5 },
  { name: "trace focus on paper", fg: trace.focus, bg: trace.paper, min: 3 },
  { name: "trace focus on paper-2", fg: trace.focus, bg: trace.paper2, min: 3 },
  { name: "trace match line on paper-2", fg: trace.match, bg: trace.paper2, min: 3 },
  { name: "trace ink-muted edge on paper", fg: trace.inkMuted, bg: trace.paper, min: 3 },
  { name: "trace ink-muted edge on paper-2", fg: trace.inkMuted, bg: trace.paper2, min: 3 },
  { name: "board amber-dim edge on bg", fg: board.amberDim, bg: board.bg, min: 3 },
  { name: "board amber-dim edge on tile", fg: board.amberDim, bg: board.tile, min: 3 },
  { name: "board focus on bg", fg: board.focus, bg: board.bg, min: 3 },
  { name: "board focus on tile", fg: board.focus, bg: board.tile, min: 3 },
  { name: "verdict ink on paper", fg: verdict.ink, bg: verdict.paper, min: 4.5 },
  { name: "verdict ink on stamp", fg: verdict.ink, bg: verdict.stamp, min: 4.5 },
  { name: "verdict stamp-text on paper", fg: verdict.stampText, bg: verdict.paper, min: 4.5 },
  { name: "verdict skip on paper", fg: verdict.skip, bg: verdict.paper, min: 4.5 },
  { name: "verdict skip on paper-2", fg: verdict.skip, bg: verdict.paper2, min: 4.5 },
  { name: "verdict paper on ink", fg: verdict.paper, bg: verdict.ink, min: 4.5 },
];

test("design tokens lock the Verdict, Trace and Board palette, type, space and motion", () => {
  assert.deepEqual(trace, {
    paper: "#F6F5F1",
    paper2: "#EDEBE4",
    ink: "#121417",
    inkMuted: "#565A61",
    line: "#D9D6CD",
    match: "#2F5BFF",
    miss: "#B4532A",
    ok: "#1F7A4D",
    focus: "#2F5BFF",
  });
  assert.deepEqual(board, {
    bg: "#0B0B0C",
    tile: "#17171A",
    amber: "#F2B33D",
    amberDim: "#8A6A2A",
    text: "#F4EFE4",
    muted: "#9A968C",
    focus: "#F2B33D",
  });
  assert.deepEqual(typeScaleRem, [0.875, 1, 1.125, 1.375, 1.75, 2.5, 3.5]);
  assert.equal(lineHeight.body, 1.5);
  assert.equal(lineHeight.display, 1.1);
  assert.deepEqual(spacePx, [4, 8, 12, 16, 24, 32, 48, 64]);
  assert.equal(radiusPx.sm, 6);
  assert.equal(radiusPx.lg, 12);
  assert.equal(tapMinPx, 44);
  assert.equal(MOTION_EASE, "cubic-bezier(.2,.7,.2,1)");
  assert.equal(MOTION_MS.rise, 240);
  assert.equal(MOTION_MS.linkDraw, 420);
  assert.equal(MOTION_MS.flip, 90);
  assert.deepEqual(verdict, {
    paper: "#F2EFE8",
    paper2: "#FBFAF6",
    ink: "#15130F",
    inkMuted: "#5E584E",
    line: "#CFC8BA",
    stamp: "#E8552B",
    stampText: "#B5320F",
    skip: "#6B655B",
    skipLine: "#A39C90",
  });
  assert.equal(verdictRadiusPx.sm, 4);
  assert.equal(verdictRadiusPx.lg, 6);
  assert.equal(VERDICT_THUMP_EASE, "cubic-bezier(.2,.9,.3,1.3)");
  assert.equal(VERDICT_MOTION_MS.thump, 340);
  assert.equal(VERDICT_MOTION_MS.rise, 300);
  assert.equal(VERDICT_MOTION_MS.fill, 1100);
  assert.deepEqual(VERDICT_THUMP, {
    scaleFrom: 2.4,
    scaleMid: 0.94,
    scaleTo: 1,
    rotate: "-7deg",
  });
  assert.equal(VERDICT_SHADOW_HOVER, "3px 3px 0 #15130F");
  assert.equal(VIEW_TRANSITION_MS, 350);
  assert.equal(DEFAULT_LOOK, "verdict");
  assert.deepEqual(cssVariables(), cssVariables("verdict"));
});

test("every listed text and edge pair meets WCAG AA", () => {
  assert.ok(pairs.length > 0);
  for (const pair of pairs) {
    const ratio = contrast(pair.fg, pair.bg);
    assert.ok(
      ratio >= pair.min,
      `${pair.name} is ${ratio.toFixed(3)}:1, needs ${pair.min}:1`,
    );
  }
});

test("reduced motion zeroes every duration", () => {
  const groups = [motionDurations(false), verdictMotionDurations(false)];
  const zeroes = [motionDurations(true), verdictMotionDurations(true)];
  assert.equal(Object.keys(groups[0]!).length, 3);
  assert.equal(Object.keys(groups[1]!).length, 3);
  for (let i = 0; i < groups.length; i++) {
    const full = groups[i]!;
    const zero = zeroes[i]!;
    assert.deepEqual(Object.keys(zero), Object.keys(full));
    for (const key of Object.keys(full)) {
      assert.ok(full[key as keyof typeof full] > 0, key);
      assert.equal(zero[key as keyof typeof zero], 0, key);
    }
  }
});
