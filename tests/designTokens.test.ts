import { test } from "node:test";
import assert from "node:assert/strict";
import {
  lineHeight,
  MOTION_EASE,
  spacePx,
  tapMinPx,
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
  { name: "verdict ink on paper", fg: verdict.ink, bg: verdict.paper, min: 4.5 },
  { name: "verdict ink on stamp", fg: verdict.ink, bg: verdict.stamp, min: 4.5 },
  { name: "verdict stamp-text on paper", fg: verdict.stampText, bg: verdict.paper, min: 4.5 },
  { name: "verdict skip on paper", fg: verdict.skip, bg: verdict.paper, min: 4.5 },
  { name: "verdict skip on paper-2", fg: verdict.skip, bg: verdict.paper2, min: 4.5 },
  { name: "verdict paper on ink", fg: verdict.paper, bg: verdict.ink, min: 4.5 },
];

test("design tokens lock the palette, type, space and motion", () => {
  assert.deepEqual(typeScaleRem, [0.875, 1, 1.125, 1.375, 1.75, 2.5, 3.5]);
  assert.equal(lineHeight.body, 1.5);
  assert.equal(lineHeight.display, 1.1);
  assert.deepEqual(spacePx, [4, 8, 12, 16, 24, 32, 48, 64]);
  assert.equal(tapMinPx, 44);
  assert.equal(MOTION_EASE, "cubic-bezier(.2,.7,.2,1)");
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
  const full = verdictMotionDurations(false), zero = verdictMotionDurations(true);
  assert.deepEqual(Object.keys(zero), Object.keys(full));
  assert.equal(Object.keys(full).length, 3);
  for (const key of Object.keys(full) as (keyof typeof full)[]) {
    assert.ok(full[key] > 0, key);
    assert.equal(zero[key], 0, key);
  }
});
