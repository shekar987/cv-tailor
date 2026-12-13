import localFont from "next/font/local";

// Self-hosted Big Shoulders Stencil (OFL, src/app/fonts/OFL.txt).
// Static 800 and 900 instances of the Google Fonts latin file.
// Import this module from server components only. The landing page is a
// client component, and next/font/google for this face fails the Vercel
// Turbopack build ("queries have exactly one entry").

const bigShouldersStencil = localFont({
  src: [
    {
      path: "./BigShouldersStencil-800.woff2",
      weight: "800",
      style: "normal",
    },
    {
      path: "./BigShouldersStencil-900.woff2",
      weight: "900",
      style: "normal",
    },
  ],
  display: "swap",
  variable: "--font-big-shoulders-stencil",
  adjustFontFallback: false,
});

export const bigShouldersStencilClass = bigShouldersStencil.variable;
