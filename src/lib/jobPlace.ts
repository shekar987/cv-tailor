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
const postcode = /(?:^|\s+)[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i;
const asTown = (part:string) => towns.get(part.trim().replace(postcode,"").toLowerCase());
const abroad = /\b(?:canada|ontario|usa|united states|australia)\b/i;
export function contactTown(cv:string):string|null {
  const found = new Set<string>();
  const lines = cv.split(/\r?\n/,8).map(line=>line.trim()).filter(Boolean);
  for (const [i,line] of lines.entries()) {
    if (/^(?:(?:professional|work|employment|career|technical|current|previous|recent|relevant|paid|past) )?(?:experience|employment|history|skills|summary|profile|education|projects|objective|about me|employers?|roles?|interests|hobbies|qualifications|positions?|jobs?)\b/i.test(line)) break;
    if (/\b(?:19|20)\d\d\b|\b(?:ltd|limited|plc|llp)\b/i.test(line)) break;
    if (abroad.test(line)) return null;
    const bits=line.split(/[|•·;]/);
    for(const bit of bits) {
      const clean=bit.trim().replace(/^(?:(?:location|address|based in)\b\s*:?\s*|city\s*:\s*)/i,"");
      const parts=clean.split(/,\s*/);
      const street = /^\d+[a-z]?\s/i.test(parts[0]);
      if (street && parts.length > 1 && postcode.test(parts[1])) parts.shift();
      const hasPostcode = parts.some(value=>postcode.test(value));
      if (parts.length>1 && postcode.test(parts[1]) && !parts[1].replace(postcode,"")) parts.splice(1,1);
      const town=asTown(parts[0]);
      if(!town || parts.slice(1).some(p=>!/^(?:UK|United Kingdom|England|Scotland|Wales|Northern Ireland|Greater London|Greater Manchester|West Yorkshire)$/i.test(p))) continue;
      // A surname or an isolated word in prose is not a contact address.
      const contact=/@|\+44|\b07\d{3}/.test(line);
      if (bits.length>1 && !contact && !hasPostcode && clean===bit.trim()) continue;
      if(clean!==bit.trim() || parts.length>1 || hasPostcode || contact ||
        (i>0 && !(i===1 && /^\p{L}+$/u.test(lines[0])) && bits.length===1 && !/^(Reading|Bath|Sale|Bury|Lincoln)$/i.test(town))) found.add(town);
    }
  }
  return found.size===1 ? [...found][0] : null;
}

export function near(location:string,town:string) {
  if(abroad.test(location)) return false;
  const group=Object.entries(areas).find(([city,others])=>city===town || others.split("|").includes(town));
  const local=group ? [group[0],...group[1].split("|")] : [town];
  return location.replace(/\b(?:central|area|city centre)\b/gi,"").replace(/\b(?:hybrid|on[ -]?site|remote|office|UK|United Kingdom)\b/gi,"")
    .split(/[,|;/()·–—]|\s+(?:-|or)\s+/i).some(bit=>local.includes(asTown(bit) ?? "?"));
}

// Only promote an unqualified remote offer or one qualified by a UK place.
function remoteUK(location:string) {
  if (!/\bremote\b/i.test(location)) return false;
  const rest=location.replace(/\b(?:remote|fully|work|working|from home|within|in|the|only|anywhere|UK|United Kingdom|England|Scotland|Wales|Northern Ireland|GB|or)\b|100%/gi," ");
  return rest.split(/[,|;/()·–—-]/).every(part=>!part.trim() || !!asTown(part));
}

export function orderJobs<T extends {location:string}>(rows:T[],town:string|null,order:PlaceOrder):T[] {
  if(order==="anywhere" || (order==="near" && !town)) return rows;
  const first:T[]=[], rest:T[]=[];
  for(const row of rows) {
    const remote=remoteUK(row.location);
    (remote || (order==="near" && town && near(row.location,town)) ? first : rest).push(row);
  }
  return first.concat(rest);
}

export function skillLine(names: string[]) {
  return names.slice(0,4).join(", ") + (names.length > 4 ? " and "+(names.length-4)+" more" : "");
}

// Quote only an explicit pay figure. A currency symbol alone is not a pay label.
const currency = /(?:£|GBP|\$|USD|€)/.source;
const figure = /(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?k?/.source;
const unit = /(?:(?:an?|per|\/)\s*(?:annum|year|month|week|day|hour|hr)|p\s*\/\s*h|p\.a\.?|annually|yearly|monthly|weekly|daily|hourly)/.source;
const payAmount = new RegExp(
  "^(?:up to |between |from |starting at |at least )?" + currency + "\\s*" + figure +
  "(\\s*(?:to|and|[-–—])\\s*" + currency + "?\\s*" + figure + ")?\\+?" +
  "(\\s*" + unit + ")?(?![\\w,.]|\\s*(?:m|mn|bn|million|billion)\\b)", "i");
const label = /\b(salary|base|pay|wage|rate|compensation|package)\b\s*(?:(?:is|of|at|range|band)\s*)?[:=–—-]?\s*$/i;
const otherMoney = /\b(?:ote|on[- ]target earnings|commissions?|bonuses|bonus|sav(?:e[ds]?|ing[s]?)|manag(?:e[ds]?|ing)|spend(?:ing)?|revenue|funding|learning|wellness|relocation|referr?als?|refer|fees?|set[ -]?up|equipment|allowances?|salary sacrifice|budget|pension|grant|training|insurance|turnover|expenses?|benefits? package(?! and salary))\b/i;

export function advertPay(text:string) {
  let quoted = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const alone = payAmount.exec(line);
    if (alone && (alone[1] || alone[2]) && /^\.?$/.test(line.slice(alone[0].length))) quoted ||= alone[0];
    // Separate explicitly labelled components, including "OTE £60k (base £30k)".
    const components=line.replace(/(?:[+(]\s*|\s+[-–—]\s+)(?=(?:base|OTE)\b)/gi,";");
    for (const clause of components.split(/[;|•]|[.!?](?=\s|$)|,(?!\d)/)) {
      if (otherMoney.test(clause)) continue;
      const start = clause.search(/(?:\b(?:up to|between|from|starting at|at least) )?(?:£|GBP|\$|USD|€)/i);
      if (start < 0) continue;
      const before = clause.slice(0,start);
      if (!label.test(before)) continue;
      const value = payAmount.exec(clause.slice(start))?.[0];
      if (!value) continue;
      // Never salvage the first number of an unrecognised range or unit.
      const rest = clause.slice(start+value.length).trim();
      if (/^(?:[-–—/]|to\b|and\b|per\b|p\/|\d)/i.test(rest) || /[£€$]|\b(?:GBP|USD)\b/i.test(rest)) continue;
      if (/\bbase\b/i.test(before)) return value;
      quoted ||= value;
    }
  }
  return quoted;
}
