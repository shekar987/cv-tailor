import { bigShouldersStencilClass } from "../fonts/bigShouldersStencil";
import { verdictFontClass } from "../design/fonts";
import ApplicationsBoard from "./ApplicationsBoard";
import "./applications.css";

export default function ApplicationsPage() {
  return <div className={bigShouldersStencilClass}>
    <div data-look="verdict" className={verdictFontClass + " applications"}>
      <ApplicationsBoard />
    </div>
  </div>;
}
