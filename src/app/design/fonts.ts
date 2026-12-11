import {
  Archivo,
  Big_Shoulders_Stencil,
  Doto,
  Familjen_Grotesk,
  Inter,
  JetBrains_Mono,
  Newsreader,
} from "next/font/google";

// Self-hosted at build. The CSS variables are set on the look sections,
// and design.css uses them only inside [data-look].

const newsreader = Newsreader({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-newsreader",
});

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const archivo = Archivo({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-archivo",
});

const doto = Doto({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-doto",
});

// Stamps and big numbers only.
const bigShouldersStencil = Big_Shoulders_Stencil({
  subsets: ["latin"],
  weight: ["800", "900"],
  display: "swap",
  variable: "--font-big-shoulders-stencil",
  // Next has no size-adjust metrics for this face, so it cannot build a fallback.
  adjustFontFallback: false,
});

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

export const verdictFontClass = `${bigShouldersStencil.variable} ${familjenGrotesk.variable} ${jetbrainsMono.variable}`;
export const traceFontClass = `${newsreader.variable} ${inter.variable}`;
export const boardFontClass = `${archivo.variable} ${doto.variable}`;
