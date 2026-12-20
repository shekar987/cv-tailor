import { bigShouldersStencilClass } from "./fonts/bigShouldersStencil";
import { verdictFontClass } from "./design/fonts";
import "./paperPage.css";

export default function Paper({ children }: { children: React.ReactNode }) {
  return <div className={bigShouldersStencilClass}>
    <div data-look="verdict" className={verdictFontClass + " paperPage"}>{children}</div>
  </div>;
}
