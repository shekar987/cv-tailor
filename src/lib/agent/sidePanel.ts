type Rules = {
  lines: {label:string; value:string|null}[];
  saved: {key:string; value:string}[];
};

export type PanelAnswer = { label:string; value:string };
export type PanelJob = {
  title:string; origin:string; jobId:string; cv:boolean; letter:boolean;
  request:string; answers?:PanelAnswer[];
};

export function panelAnswers(rules:Rules, letter:string):PanelAnswer[] {
  const rows:PanelAnswer[] = [];
  function add(label:string, value:string|null) {
    if (label.trim() && value?.trim()) rows.push({label:label.trim(),value:value.trim()});
  }
  for (const line of rules.lines) add(line.label,line.value);
  for (const {key,value} of rules.saved) {
    if (key==="@diversity") continue;
    add(key==="@heard" ? "How you heard about the job" : key,value);
  }
  add("Letter",letter);
  return rows;
}

export function formDestination(raw:string) {
  try {
    const url = new URL(raw);
    return url.protocol==="https:" && !url.username && !url.password && !url.port ? url.href : null;
  } catch { return null; }
}
