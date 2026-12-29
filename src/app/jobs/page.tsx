import { Suspense } from "react";
import { bigShouldersStencilClass } from "../fonts/bigShouldersStencil";
import { verdictFontClass } from "../design/fonts";
import AppHeader from "@/components/ui/AppHeader";
import Jobs from "./Jobs";
import "../today/today.css";
import "./jobs.css";

export const metadata = {title:"Jobs", robots:{index:false,follow:false}};

export default function JobsPage() {
  return <div className={bigShouldersStencilClass}>
    <div data-look="verdict" className={verdictFontClass+" td-root"}>
      <AppHeader />
      <main className="td-main jobs" id="content">
        <Suspense fallback={<p role="status">Looking for jobs…</p>}><Jobs /></Suspense>
      </main>
    </div>
  </div>;
}
