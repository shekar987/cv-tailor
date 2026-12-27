import { htmlToPlainText } from "./text.ts";

function required(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw Error("Incomplete posting");
  return value.trim();
}

export function pinpoint(payload: unknown, origin: string) {
  // This endpoint returns just data. Fail closed if it starts returning paging or error metadata.
  const rows = (payload as {data?:unknown})?.data;
  if (!Array.isArray(rows) || Object.keys(payload as object).length !== 1) throw Error("Incomplete Pinpoint list");
  return rows.map(row=>{
    const url = required(row.url);
    const path = required(row.path);
    const external_id = required(row.id);
    if (!/^\d+$/.test(external_id) || url !== origin+path ||
        !/^\/en\/postings\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(path)) throw Error("Invalid Pinpoint posting");
    const sections = [required(row.description),row.key_responsibilities,row.skills_knowledge_expertise,row.benefits];
    const description = required(sections.filter(s=>s!=null && s!=="").map(s=>htmlToPlainText(required(s))).join("\n\n"));
    return {external_id, title:required(row.title), location:required(row.location?.name), description, url, posted_at:null};
  });
}
