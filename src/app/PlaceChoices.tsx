import type { PlaceOrder } from "../lib/jobPlace.ts";

export function PlaceChoices({town,order,choose,busy,failed}:{
  town:string|null; order:PlaceOrder; choose:(order:PlaceOrder)=>void; busy?:boolean; failed?:string;
}) {
  const current = !town && order==="near" ? "anywhere" : order;
  const labels = {near:"Near "+town, remote:"Remote", anywhere:"Anywhere in the UK"};
  return <div className="placeChoices">
    <p role="status">{busy ? "Changing the order…" : labels[current]+(current==="anywhere" ? "." : " first.")}</p>
    <div role="group" aria-label="Which jobs come first">
      {(["near","remote","anywhere"] as const).map(key=>key==="near" && !town ? null :
        <button type="button" key={key} aria-pressed={current===key} aria-disabled={busy}
          onClick={()=>{if(!busy && (failed || current!==key)) choose(key);}}>{labels[key]}</button>)}
    </div>
    {failed && !busy && <p role="alert">{failed}</p>}
  </div>;
}
