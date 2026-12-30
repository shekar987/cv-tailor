// A preference changes order only. No distances, geocoding or employer addresses.
export type PlaceOrder = "near" | "remote" | "anywhere";
export const placeOrder = (value: unknown): PlaceOrder =>
  value === "remote" || value === "anywhere" ? value : "near";

const areas: Record<string,string> = {
  London: "Barking and Dagenham|Barnet|Bexley|Brent|Bromley|Camden|Croydon|Ealing|Enfield|Greenwich|Hackney|Hammersmith and Fulham|Haringey|Harrow|Havering|Hillingdon|Hounslow|Islington|Kensington and Chelsea|Kingston upon Thames|Lambeth|Lewisham|Merton|Newham|Redbridge|Richmond upon Thames|Southwark|Sutton|Tower Hamlets|Waltham Forest|Wandsworth|Westminster|City of London|Canary Wharf|Stratford|Wembley|Brixton|Greater London",
  Manchester: "Salford|Stockport|Bolton|Oldham|Rochdale|Trafford|Tameside|Wigan|Greater Manchester|Sale|Bury",
  Leeds: "Bradford|Wakefield|Pudsey|Morley|Dewsbury|Horsforth",
  Birmingham: "Solihull|Dudley|Walsall|Wolverhampton|West Bromwich",
  Liverpool: "Wirral|Birkenhead|Bootle|St Helens", Bristol:"Bath|Filton|Keynsham",
  Newcastle:"Gateshead|Newcastle upon Tyne|South Shields", Nottingham:"Beeston|West Bridgford",
  Sheffield:"Rotherham|Barnsley", Edinburgh:"Leith|Musselburgh", Glasgow:"Paisley|East Kilbride",
  Reading:"Wokingham|Bracknell", Lincoln:"North Hykeham", Cardiff:"Newport|Barry", Belfast:"Lisburn",
  Cambridge:"Milton|Ely", Oxford:"Abingdon", Southampton:"Eastleigh", Brighton:"Hove",
  Bournemouth:"", Dundee:"", Exeter:"", Basingstoke:"", Guildford:"", Swindon:"", Cheltenham:"", Portsmouth:"",
  York:"", Coventry:"", Leicester:"", Derby:"", Aberdeen:"", Swansea:"", "Milton Keynes":"",
};
const towns = new Map<string,string>();
for (const [city,places] of Object.entries(areas)) {
  for (const town of [city,...places.split("|")]) if (town) towns.set(town.toLowerCase(),town);
}
const postcode = /\s+[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i;
const asTown = (part:string) => towns.get(part.trim().replace(postcode,"").toLowerCase());
const abroad = /\b(?:canada|ontario|usa|united states|australia)\b/i;
export function contactTown(cv:string):string|null {
  const found = new Set<string>();
  const lines = cv.split(/\r?\n/,8).map(line=>line.trim()).filter(Boolean);
  for (const [i,line] of lines.entries()) {
    if (/^(?:(?:professional|work|employment|career|technical|previous|recent|relevant|paid|past) )?(?:experience|employment|history|skills|summary|profile|education|projects|objective|about me|employers?|roles?|interests|hobbies|qualifications|positions?|jobs?)\b/i.test(line)) break;
    if (/\b(?:19|20)\d\d\b|\b(?:ltd|limited|plc|llp)\b/i.test(line)) break;
    if (abroad.test(line)) return null;
    const bits=line.split(/[|•·;]/);
    for(const bit of bits) {
      const clean=bit.trim().replace(/^(?:(?:location|address|based in)\b\s*:?\s*|city\s*:\s*)/i,"");
      const parts=clean.split(/,\s*/);
      const town=asTown(parts[0]);
      if(!town || parts.slice(1).some(p=>!/^(?:UK|United Kingdom|England|Scotland|Wales|Northern Ireland|Greater London|Greater Manchester|West Yorkshire)$/i.test(p))) continue;
      // A surname or an isolated word in prose is not a contact address.
      const contact=/@|\+44|\b07\d{3}/.test(line);
      if (bits.length>1 && !contact && clean===bit.trim()) continue;
      if(clean!==bit.trim() || parts.length>1 || postcode.test(clean) || contact ||
        (i>0 && bits.length===1 && !/^(Reading|Bath|Sale|Bury|Lincoln)$/i.test(town))) found.add(town);
    }
  }
  return found.size===1 ? [...found][0] : null;
}

export function near(location:string,town:string) {
  if(abroad.test(location)) return false;
  const group=Object.entries(areas).find(([city,others])=>city===town || others.split("|").includes(town));
  const local=group ? [group[0],...group[1].split("|")] : [town];
  return location.replace(/\b(?:hybrid|on[ -]?site|remote|office|UK|United Kingdom)\b/gi,"")
    .split(/[,|;/()·–—]|\s+-\s+/).some(bit=>local.includes(asTown(bit) ?? "?"));
}

export function orderJobs<T extends {location:string}>(rows:T[],town:string|null,order:PlaceOrder):T[] {
  if(order==="anywhere" || (order==="near" && !town)) return rows;
  const first:T[]=[], rest:T[]=[];
  for(const row of rows) {
    const remote=/\bremote\b/i.test(row.location) && !/\b(?:not|no|non)[ -]remote\b/i.test(row.location);
    (remote || (order==="near" && town && near(row.location,town)) ? first : rest).push(row);
  }
  return first.concat(rest);
}

export function skillLine(names: string[]) {
  return names.slice(0,4).join(", ") + (names.length > 4 ? " and "+(names.length-4)+" more" : "");
}

// Return the original substring, including the units. Never turn a rate into yearly pay.
const money = /(?:\b(?:up to|between|from|starting at|at least)\s+)?(?:£|GBP\s*|\$|USD\s*|€)\s*\d[\d,]*(?:\.\d+)?[kK]?(?:\s*(?:to|and|[-–—])\s*(?:£|GBP|\$|USD|€)?\s*\d[\d,]*(?:\.\d+)?[kK]?)?\+?(?:\s*(?:(?:an?|per|\/)\s*(?:annum|year|month|week|day|hour|hr)|p\.a\.|annually|yearly|hourly))?/gi;
export function advertPay(text:string) {
  for (const m of text.matchAll(money)) {
    const before=text.slice(Math.max(0,m.index-65),m.index);
    const after=text.slice(m.index+m[0].length,m.index+m[0].length+42);
    if (/\b(?:salary sacrifice|bonus|budget|allowance|benefits|funding|sales|pension|worth|grant|cost|revenue|commission|insurance|turnover)\b[^.\n]{0,50}$/i.test(before)
      || /^\s*(?:training|bonus|allowance|budget|pension|commission|million|billion|funding|investment)\b/i.test(after)) continue;
    if (/\b(?:pay|salary|wage|rate|compensation|earn|paying|salaries|paid)\b[^.\n]{0,45}[:\s]?\s*$/i.test(before)
      || /(?:annum|year|month|week|day|hour|hr|p\.a\.|annually|yearly|hourly)$/i.test(m[0])
      || (/(?:[-–—]|\bto\b|\band\b)/.test(m[0]) && /(?:^|\n)\s*$/.test(before))) return m[0];
  }
  return "";
}
