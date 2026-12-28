"use client";

// The first stop of the Tab key on every page (JH-129), out of sight until it is reached. The focus is moved by
// hand: following "#content" would add a step to the browser's history, and Tailor reads a step as "go back".
export default function SkipLink() {
  return <a href="#content" className="skipLink" onClick={(event) => {
    const main = document.getElementById("content");
    if (!main) return;
    event.preventDefault();
    if (!main.hasAttribute("tabindex")) {
      // Only while it holds the focus, or every click on plain text would send the next Tab back to the top.
      main.tabIndex = -1;
      main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
    }
    main.focus();
  }}>Skip to the content</a>;
}
