import { flagLabels, type ApplicationFlags } from "@/lib/applicationFlags";

export default function ApplicationLabels({flags}: {flags?: ApplicationFlags}) {
  if (!flags) return null;
  return <>{(Object.keys(flagLabels) as (keyof ApplicationFlags)[]).map(key => flags[key] &&
    <small key={key} style={{display:"block",color:"#6B655B",overflowWrap:"anywhere"}}>{flagLabels[key]}</small>)}</>;
}
