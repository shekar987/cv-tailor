import { test } from "node:test";
import assert from "node:assert/strict";
import {
  board,
  lineHeight,
  motionDurations,
  MOTION_EASE,
  MOTION_MS,
  radiusPx,
  spacePx,
  tapMinPx,
  trace,
  typeScaleRem,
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
];

test("design tokens lock the Trace and Board palette, type, space and motion", () => {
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
  const full = motionDurations(false);
  const zero = motionDurations(true);
  assert.deepEqual(Object.keys(zero), Object.keys(full));
  assert.equal(Object.keys(full).length, 3);
  for (const key of Object.keys(full) as Array<keyof typeof full>) {
    assert.ok(full[key] > 0, key);
    assert.equal(zero[key], 0, key);
  }
});
