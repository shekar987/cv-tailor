import type { PanelJob } from "../../src/lib/agent/sidePanel.ts";

const main = document.querySelector("main")!;
const status = document.getElementById("status")!;
function element<K extends keyof HTMLElementTagNameMap>(tag:K, value:string) {
  const el = document.createElement(tag);
  el.textContent = value;
  return el;
}

function render(job?:PanelJob) {
  status.textContent = "";
  main.replaceChildren(element("h1",job?.title || "Your answers"));
  if (!job || !job.answers) {
    const hint = element("p",job ? "Loading your answers…" : "Choose “Open the form” on Jobhuntz to see your answers beside it.");
    hint.className = "empty";
    main.append(hint);
    return;
  }
  const links = document.createElement("nav");
  links.setAttribute("aria-label","Job documents");
  const link = (label:string, suffix:string) => {
    const a = element("a",label);
    a.href = job.origin+"/api/agent/cv?job="+encodeURIComponent(job.jobId)+suffix;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    links.append(a);
  };
  if (job.cv) link("Read CV","");
  if (job.letter) link("Read letter","&doc=letter");
  if (links.childElementCount) main.append(links);
  if (!job.answers.length) main.append(element("p","No saved answers for this job."));
  for (const {label,value} of job.answers) {
    const row = document.createElement("section");
    const copy = element("button","Copy");
    const answer = element("p",value);
    copy.setAttribute("aria-label","Copy "+label);
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(value);
        if (!copy.isConnected) return;
        status.textContent = label+" copied.";
        copy.textContent = "Copied";
        setTimeout(()=>{copy.textContent="Copy";},1600);
      } catch {
        if (!copy.isConnected) return;
        window.getSelection()?.selectAllChildren(answer);
        status.textContent = "Text selected. Use your keyboard to copy it.";
        copy.textContent = "Selected";
      }
    };
    row.append(element("h2",label),copy,answer);
    main.append(row);
  }
}

// No URL or page content is needed. A global panel follows the active tab in its own window.
let generation = 0;
let key = "";
async function refresh() {
  const current = ++generation;
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
  if (current !== generation) return;
  key = "panel:"+tab?.id;
  const data = await chrome.storage.session.get(key);
  if (current === generation) render(data[key] as PanelJob|undefined);
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area==="session" && key in changes) void refresh();
});
chrome.tabs.onActivated.addListener(async info=>{
  if (info.windowId===(await chrome.windows.getCurrent()).id) {
    main.replaceChildren();
    void refresh();
  }
});
void refresh();
