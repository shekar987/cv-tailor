import { useId } from "react";

// The smiling Split Verdict mark (JH-24). A tilted rounded square: the upper
// part is solid orange, the lower part an outline, and a paper-coloured curve
// between them is the smile. Two ink eyes sit on the orange. At 16px the eyes
// drop and the strokes thicken — that is the favicon drawing.
//
// Clip-path ids come from useId so two marks on one page do not share an id.
// variant="dark" draws the outline in paper so it stays visible on the app's
// dark chrome. The eyes stay ink: they sit on the orange.

const PAPER = "#F2EFE8";
const INK = "#15130F";
const ORANGE = "#E8552B";

function clipIds(raw: string): { upper: string; lower: string } {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, "");
  const base = /^[A-Za-z_]/.test(cleaned) ? cleaned : `m${cleaned}`;
  return { upper: `${base}u`, lower: `${base}l` };
}

export default function LogoMark({
  size = 32,
  variant,
  className,
  decorative = false,
}: {
  size?: number;
  /** On a dark ground the outline is paper instead of ink. */
  variant?: "dark";
  className?: string;
  /** The word sits beside the mark, so the graphic does not repeat the name. */
  decorative?: boolean;
}) {
  const { upper, lower } = clipIds(useId());
  const outline = variant === "dark" ? PAPER : INK;
  const compact = size <= 16;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={className}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "Jobhuntz"}
      aria-hidden={decorative ? true : undefined}
    >
      <g transform="rotate(-8 16 16)">
        <clipPath id={upper}>
          <path d="M3 3 Q11 21 29 29 V3Z" />
        </clipPath>
        <clipPath id={lower}>
          <path d="M3 3 Q11 21 29 29 H3Z" />
        </clipPath>
        <rect x="3" y="3" width="26" height="26" rx="5" fill={ORANGE} clipPath={`url(#${upper})`} />
        {compact ? (
          <rect
            x="5"
            y="5"
            width="22"
            height="22"
            rx="3.5"
            fill="none"
            stroke={outline}
            strokeWidth="4"
            clipPath={`url(#${lower})`}
          />
        ) : (
          <rect
            x="4.75"
            y="4.75"
            width="22.5"
            height="22.5"
            rx="3.5"
            fill="none"
            stroke={outline}
            strokeWidth="3.5"
            clipPath={`url(#${lower})`}
          />
        )}
        <path
          d="M2.4 2 Q11 21.5 30 30"
          fill="none"
          stroke={PAPER}
          strokeWidth={compact ? "4" : "3.6"}
        />
        {compact ? null : (
          <>
            <rect x="13.5" y="10.1" width="3.4" height="3.4" rx=".9" fill={INK} transform="rotate(45 15.2 11.8)" />
            <rect x="18.5" y="15.1" width="3.4" height="3.4" rx=".9" fill={INK} transform="rotate(45 20.2 16.8)" />
          </>
        )}
      </g>
    </svg>
  );
}
