import { Archivo, Doto, Inter, Newsreader } from "next/font/google";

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

export const traceFontClass = `${newsreader.variable} ${inter.variable}`;
export const boardFontClass = `${archivo.variable} ${doto.variable}`;
