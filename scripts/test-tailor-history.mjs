// Offline regression for useScreens. Hold the first run until Back, then fail it.
import assert from "node:assert/strict";
import { build } from "esbuild";

export async function checkTailorHistory(browser) {
  const bundle = await build({
    bundle:true, write:false, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
    stdin:{resolveDir:process.cwd(), loader:"tsx", contents:`
      import {createRoot} from "react-dom/client";
      import {useState} from "react";
      import {useScreens} from "./src/app/app/useScreens";
      window.runs = 0;
      function App() {
        const [loading, setLoading] = useState(false);
        const [error, setError] = useState("");
        const flow = useScreens({
          jobDescription:"Engineer at Elm", gaps:[], loading, error,
          handlePreCheck:async () => "continue",
          runFullTailor:async () => {
            window.runs++;
            setLoading(true);
            await new Promise(resolve => { window.fail = resolve; });
            setLoading(false);
            setError("Could not make your CV.");
          }
        });
        return flow.screen === "job" ? <><p>{error}</p><button onClick={flow.check}>Make my CV</button></> : <p>Check</p>;
      }
      createRoot(document.body).render(<App/>);
    `},
  });
  const tab = await browser.newPage({ reducedMotion:"reduce" });
  try {
    tab.setDefaultTimeout(5000);
    await tab.addScriptTag({content:"window.process={env:{}};"+bundle.outputFiles[0].text});
    const make = tab.getByRole("button", {name:"Make my CV"});
    await make.click();
    await tab.waitForFunction(() => window.runs === 1 && window.fail);
    await tab.goBack();
    await make.waitFor();
    await tab.evaluate(() => window.fail());
    await tab.getByText("Could not make your CV.").waitFor();
    await tab.goForward();
    await tab.waitForTimeout(1500); // Longer than the automatic one second pause.
    assert.equal(await tab.evaluate(() => window.runs), 1, "Forward retried a failed run");
    await make.click();
    await tab.waitForFunction(() => window.runs === 2);
  } finally {
    await tab.close();
  }
}
