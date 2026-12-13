import type { Metadata } from "next";
import { bigShouldersStencilClass } from "../fonts/bigShouldersStencil";
import { verdictFontClass } from "../design/fonts";
import TodayBoard from "./TodayBoard";
import "./today.css";

export const metadata: Metadata = {
  title: "Today",
  robots: { index: false, follow: false },
  alternates: { canonical: "/today" },
};

export default function TodayPage() {
  return (
    <div className={bigShouldersStencilClass}>
      <div data-look="verdict" className={`${verdictFontClass} td-root`}>
        <TodayBoard />
      </div>
    </div>
  );
}
