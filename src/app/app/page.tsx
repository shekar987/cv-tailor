import { bigShouldersStencilClass } from "../fonts/bigShouldersStencil";
import { verdictFontClass } from "../design/fonts";
import TailorFlow from "./TailorFlow";
import "./tailor.css";

export default function Home() {
  return (
    <div className={bigShouldersStencilClass}>
      <div data-look="verdict" className={verdictFontClass + " tailor"}>
        <TailorFlow />
      </div>
    </div>
  );
}
