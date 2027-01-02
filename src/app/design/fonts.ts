import { Familjen_Grotesk, JetBrains_Mono } from "next/font/google";

// Self-hosted at build. Every font named in this file is preloaded by every
// page that imports it, so a font that only one page needs gets its own file.

// Stamps and big numbers use self-hosted Big Shoulders Stencil
// (src/app/fonts/bigShouldersStencil.ts), loaded by server components.

// Headings and body.
const familjenGrotesk = Familjen_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-familjen-grotesk",
});

// Receipts and meta.
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: "500",
  display: "swap",
  variable: "--font-jetbrains-mono",
});

export const verdictFontClass = `${familjenGrotesk.variable} ${jetbrainsMono.variable}`;
