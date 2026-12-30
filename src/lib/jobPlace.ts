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
const jobLine = /\b(?:waiter|waitress|barista|chef|cook|driver|manager|engineer|developer|analyst|assistant|associate|consultant|specialist|coordinator|administrator|officer|director|teacher|nurse|technician|supervisor|designer|receptionist|accountant|intern|apprentice|cashier|worker|advisor|adviser|lead|clerk|technologist|scientist|tutor|operator|executive|support)\b/i;
const region = /^(?:UK|United Kingdom|England|Scotland|Wales|Northern Ireland|Greater London|Greater Manchester|West Yorkshire|South Yorkshire|North Yorkshire|West Midlands|East Sussex|West Sussex|Berkshire|Lancashire|Kent|Surrey|Hampshire|Essex|Merseyside|Tyne and Wear)$/i;
export function contactTown(cv:string):string|null {
  const found = new Set<string>();
  const lines = cv.split(/\r?\n/,8).map(line=>line.trim()).filter(Boolean);
  for (const [i,line] of lines.entries()) {
    if (/^(?:(?:professional|work|employment|career|technical|current|previous|recent|relevant|paid|past) )?(?:experience|employment|history|skills|summary|profile|education|projects|objective|about me|employers?|roles?|interests|hobbies|qualifications|positions?|jobs?)\b/i.test(line)) break;
    if (/\b(?:19|20)\d\d\b|\b(?:ltd|limited|plc|llp)\b/i.test(line)) break;
    if (abroad.test(line)) return null;
    const contact = /@|(?:\+44|0)(?:[\s().-]*\d){9,10}\b/.test(line);
    const address = /^\d+[a-z]?\s+[^,]+,/i.test(line);
    if (!address && jobLine.test(line.replace(/\S+@\S+/g,""))) break;
    const bits=line.split(/[|•·;]/);
    let header=contact || address;
    for(const bit of bits) {
      const clean=bit.trim().replace(/^(?:(?:location|address|based in)\b\s*:?\s*|city\s*:\s*)/i,"");
      const parts=clean.split(/\s*,\s*/);
      const street = /^\d+[a-z]?\s/i.test(parts[0]) && parts.length>1;
      if (street) parts.shift();
      const hasPostcode=parts.some(value=>postcode.test(value));
      if (hasPostcode) header=true;
      const town=asTown(parts[0]);
      const rest=parts.slice(1).map(p=>p.replace(postcode,"")).filter(Boolean);
      if (!town || !rest.every(p=>region.test(p))) continue;
      if (street || contact || hasPostcode || rest.length) {
        found.add(town);
        header=true;
      }
    }
    // Allow the person's name first. Do not search below an unknown heading.
    if (i>0 && !header) break;
  }
  return found.size===1 ? [...found][0] : null;
}

export function near(location:string,town:string) {
  if(abroad.test(location)) return false;
  const group=Object.entries(areas).find(([city,others])=>city===town || others.split("|").includes(town));
  const local=group ? [group[0],...group[1].split("|")] : [town];
  return location.replace(/\b(?:central|(?:south|north) (?:east|west)(?= London)|area|city centre)\b/gi,"").replace(/\b(?:hybrid|on[ -]?site|remote|office|UK|United Kingdom)\b/gi,"")
    .split(/[,|;/()·–—]|\s+(?:-|or)\s+/i).some(bit=>local.includes(asTown(bit) ?? "?"));
}

// Only promote an unqualified remote offer or one qualified by a UK place.
function remoteUK(location:string) {
  if (!/\bremote\b/i.test(location)) return false;
  const rest=location.replace(/\b(?:remote|hybrid|home[ -]based|fully|work|working|from home|within|in|the|only|anywhere|UK|United Kingdom|England|Scotland|Wales|Northern Ireland|GB|or)\b|100%/gi," ");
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
