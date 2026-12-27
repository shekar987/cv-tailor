// Require an explicit workplace. A city in company history is not a destination.
const cities = ("London|Manchester|Bristol|Belfast|Cambridge|Oxford|Leeds|Glasgow|Edinburgh|Cardiff|Newcastle upon Tyne|Newcastle|Birmingham|Nottingham|Brighton|Sheffield|Liverpool|Reading|Bath|Southampton|Bournemouth|Aberdeen|Dundee|Coventry|Leicester|Exeter|York|Milton Keynes|Basingstoke|Guildford|Swindon|Cheltenham|Swansea|Portsmouth|Bradford|Derby|Norwich|Durham|Plymouth|Hull|Salford|Preston|Chester|Lancaster|Stirling|Inverness|Newport|Lincoln|Sunderland|Wolverhampton|Peterborough|St Albans|Worcester|Canterbury|Derry|Newcastle-under-Lyme|Stoke-on-Trent").split("|");

export function documentLocation(base: string, job: string, consent?: boolean | null): string {
  if (!base.trim() || consent !== true || /relocat/i.test(base)) return base;
  const places = new Set<string>();
  for (const raw of job.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:job location|location|based in|office|hybrid|on[- ]site)\s*[:–-]?\s*/i, "")
      .replace(/\s*[,–-]?\s*\(?(?:hybrid|on[- ]site)\)?$/i,"")
      .replace(/,\s*(?:UK|United Kingdom|England|Scotland|Wales|Northern Ireland)$/i,"").trim();
    const city = cities.find(c => c.toLowerCase() === line.toLowerCase());
    if (city) places.add(city);
  }
  const [city] = places;
  if (places.size !== 1 || base.toLowerCase().includes(city.toLowerCase())) return base;
  return base + ", happy to relocate to " + city;
}
