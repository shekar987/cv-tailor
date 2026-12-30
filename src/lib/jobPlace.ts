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
  Preston:"", Norwich:"", Slough:"", Luton:"", Northampton:"", Peterborough:"", Plymouth:"", Hull:"", Middlesbrough:"", Sunderland:"",
  Huddersfield:"", Warrington:"", Watford:"", Crawley:"", Gloucester:"", Worcester:"", Ipswich:"", Colchester:"", Chelmsford:"", Doncaster:"", Telford:"",
  "Stoke-on-Trent":"", York:"", Coventry:"", Leicester:"", Derby:"", Aberdeen:"", Swansea:"", "Milton Keynes":"",
};
const towns = new Map<string,string>();
for (const [city,places] of Object.entries(areas)) {
  for (const town of [city,...places.split("|")]) if (town) towns.set(town.toLowerCase(),town);
}
const postcode = /(?:^|\s+)[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i;
// "London E8" and "Leeds LS6 2AB" name the same towns as "London" and "Leeds".
const anyPostcode = /(?:^|\s+)[a-z]{1,2}\d[a-z\d]?(?:\s*\d[a-z]{2})?$/i;
const compass = /^(?:(?:north|south|east|west|central|inner|outer|greater)(?:[- ](?:east|west))?)\s+(?=london$)/i;
export const asTown = (part:string) => {
  const name=part.trim().replace(anyPostcode,"").replace(/^newcastle-upon-tyne$/i,"Newcastle upon Tyne");
  return towns.get(name.toLowerCase()) ?? towns.get(name.replace(compass,"").toLowerCase());
};
const abroad = /\b(?:canada|ontario|usa|united states|australia)\b/i;
const jobLine = /\b(?:waiter|waitress|barista|chef|cook|driver|manager|engineer|developer|analyst|assistant|associate|consultant|specialist|coordinator|administrator|officer|director|teacher|nurse|technician|supervisor|designer|receptionist|accountant|intern|apprentice|cashier|worker|advisor|adviser|lead|clerk|technologist|scientist|tutor|operator|executive|support)\b/i;
const region = /^(?:UK|United Kingdom|Great Britain|England|Scotland|Wales|Northern Ireland|London|Greater London|Greater Manchester|West Yorkshire|South Yorkshire|North Yorkshire|East Yorkshire|West Midlands|East Sussex|West Sussex|Berkshire|Lancashire|Kent|Surrey|Hampshire|Essex|Merseyside|Tyne and Wear|Cambridgeshire|Somerset|Cheshire|Oxfordshire|Nottinghamshire|Derbyshire|Leicestershire|Lincolnshire|Warwickshire|Staffordshire|Gloucestershire|Buckinghamshire|Hertfordshire|Bedfordshire|Northamptonshire|Norfolk|Suffolk|Devon|Dorset|Wiltshire|County Durham)$/i;
const email = /\S+@\S+/g;
const phone = /(?:\+44|0)(?:[\s().-]*\d){9,10}\b/g;
const link = /(?:https?:\/\/|www\.)\S+|\b(?:linkedin|github|gitlab)(?:\.com)?\b\S*/gi;
const workplace = /\b(?:university|college|school|academy|hospital|trust|council|bank|group|store|hotel|restaurant)\b/i;
const heading = /^(?:(?:professional|work|employment|career|technical|current|previous|recent|relevant|paid|past) )?(?:experience|employment|history|skills|summary|profile|education|projects|objective|about me|employers?|roles?|interests|hobbies|qualifications|positions?|jobs?|references?|referees?)\b/i;

/** The town on the person's own contact lines, or null. A wrong town is worse than none, so
 *  reading ends at the first line that could belong to an employer or a school. */
export function contactTown(cv:string):string|null {
  const found = new Set<string>();
  const lines = cv.slice(0,20000).split(/\r?\n/).map(line=>line.slice(0,300).trim())
    .filter(line=>line && !/^(?:curriculum vitae|cv|r[eé]sum[eé])$/i.test(line)).slice(0,8);
  let titled=false;
  for (const [i,line] of lines.entries()) {
    if (heading.test(line) || /\b(?:ltd|limited|plc|llp)\b/i.test(line)) break;
    if (abroad.test(line)) return null;
    // "@" alone is enough for an email that lost its ending.
    const own=line.includes("@") || new RegExp(phone).test(line);
    const words=line.replace(/\bU\.K\.?/gi,"UK").replace(/(?<=[a-z]) UK\b/gi,", UK").replace(link," ").replace(email," ").replace(phone," ")
      .replace(/\b(?:tel|telephone|phone|mobile|mob|e-?mail)\b\s*:?/gi," ");
    const parts=words.split(/[|•·;\u{1F4CD}]|\s[-–—]\s/u).map(bit=>bit.trim()
      .replace(/^(?:(?:location|address|based in)\b\s*:?\s*|city\s*:\s*)/i,"").split(/\s*,\s*/).filter(Boolean)).filter(bit=>bit.length);
    const labelled=/^(?:location|address|city|based in)\b/i.test(line);
    const street=parts.some(bit=>bit.length>1 && /^(?:flat|apartment|apt|unit)?\s*\d+[a-z]?\b/i.test(bit[0]) && !anyPostcode.test(bit[0]));
    const coded=parts.some(bit=>bit.some(value=>postcode.test(value)));
    if (!own && /\b(?:19|20)\d\d\b/.test(line)) break;
    // One line under the name may say what they do. After it, only a line with an email or phone counts.
    if (!own && !street && !coded && jobLine.test(words)) {
      if (titled || i>1) break;
      titled=true;
      continue;
    }
    if (titled && !own) break;
    let place=false, unknown=false;
    for (const [n,bit] of parts.entries()) {
      // The first thing on the first line is the person's name, and Lincoln is a name too.
      if (i===0 && n===0 && bit.length===1 && !coded && !labelled) continue;
      const left=[...bit];
      while (left.length>1 && /^(?:flat|apartment|apt|unit)?\s*\d+[a-z]?\b/i.test(left[0]) && !anyPostcode.test(left[0])) left.shift();
      // "Headingley, Leeds": a part of a town we do not list, on the person's own line.
      if (!asTown(left[0]) && (own || street) && left[1] && asTown(left[1]) && !jobLine.test(left[0]) && !workplace.test(left[0])) left.shift();
      const town=asTown(left[0]);
      const rest=left.slice(1).map(p=>p.replace(anyPostcode,"").trim()).filter(p=>p && !region.test(p));
      if (town && !rest.length && (own || street || coded || labelled || left.length>1)) {
        // Without contact details a place counts only when the whole line is a place.
        if (!own && !labelled && parts.length>1 && !street && !coded) return found.size===1 ? [...found][0] : null;
        // "John Lewis | Leeds | 0113 ..." is a shop's line, not the person's.
        if (unknown && i>0) return found.size===1 ? [...found][0] : null;
        // "Hackney, London" is London. "Leeds, London" is two towns, so we do not choose.
        const london=left.slice(1).some(p=>/^london\b/i.test(p.trim()));
        if (london && town!=="London" && !areas.London.split("|").includes(town)) return null;
        found.add(london ? "London" : town);
        place=true;
      } else if (/\p{L}{3}/u.test(bit.join(" ")) && !(i===0 && n===0) && !(i<2 && bit.length===1 && !/:|\bat\b/i.test(bit[0]) && jobLine.test(bit[0]))) unknown=true;
    }
    if (place) continue;
    // Their own line names a place or a word we do not know. The next town could be an employer's.
    if (unknown && (own || street || coded || labelled)) break;
    if (i>0 && !own && !labelled) break;
  }
  return found.size===1 ? [...found][0] : null;
}

// One advert can list several places: "Remote, Spain; Remote, United Kingdom".
const places=(location:string)=>location.slice(0,400).split(";");
export const near=(location:string,town:string)=>places(location).some(one=>nearOne(one,town));
const remoteUK=(location:string)=>places(location).some(remoteOne);

// Towns that share a name with one in our groups.
const otherTown=/\bnewport\b.*\b(?:shropshire|isle of wight)|\bstratford\b.*\bwarwick|\bsutton\b.*\bcambridge|\bnewcastle\b.*\b(?:staffordshire|under)\b/i;
function nearOne(location:string,town:string) {
  if(abroad.test(location) || otherTown.test(location)) return false;
  const group=Object.entries(areas).find(([city,others])=>city===town || others.split("|").includes(town));
  const local=group ? [group[0],...group[1].split("|")] : [town];
  return location.replace(/\b(?:central|(?:south|north) (?:east|west)(?= London)|area|city centre)\b/gi,"").replace(/\b(?:hybrid|on[ -]?site|remote|office|HQ|local|bridge|[- ]?based|\d days? (?:a|per) week|GBR?|UK|United Kingdom)\b/gi,"")
    .split(/[,|/():·–—&+]|\s+or\s+|\s*-\s+|\s+-|^\s*-/i)
    // Whole names first: "Barking and Dagenham" is one place, "London and Leeds" is two.
    .flatMap(bit=>asTown(bit) ? [bit] : bit.split(/\s+and\s+/i)).some(bit=>local.includes(asTown(bit) ?? (/^(?!new )\S+ london\s*$/i.test(bit.trim()) ? "London" : "?")));
}

// Only promote an unqualified remote offer or one qualified by a UK place.
function remoteOne(location:string) {
  if (!/\bremote\b|\bwfh\b|\bhome[ -]based\b|\bwork(?:ing)? from home\b/i.test(location)) return false;
  const rest=location.replace(/\b(?:remote|wfh|flexible|hybrid|home[ -]based|fully|work|working|from home|friendly|first|based|wide|worker|opportunity|north|south|east|west|within|in|the|and|only|anywhere|UK|United Kingdom|Great Britain|England|Scotland|Wales|Northern Ireland|GBR?|or)\b|100%/gi," ");
  return rest.split(/[,|/():·–—&-]/).every(part=>!part.trim() || !!asTown(part));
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
