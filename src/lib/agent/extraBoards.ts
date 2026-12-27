import type { Board } from "./feed.ts";

// Off until the database change is approved: it is not in this repo yet, see
// RTS/waiting-for-shekar/20261227160000_public_job_history.sql.
export const sourcesEnabled = false;

// UK technology vacancies checked on the public boards on 27 December 2026.
export const extraBoards: readonly Board[] = [
  { source: "teamtailor", slug: "codefirstgirls", company: "Code First Girls" },
  { source: "teamtailor", slug: "cdpworldwide", company: "CDP" },
  { source: "teamtailor", slug: "hadean", company: "Hadean" },
  { source: "teamtailor", slug: "clearroute", company: "ClearRoute" },
  { source: "teamtailor", slug: "pushgaming", company: "Push Gaming" },
  { source: "teamtailor", slug: "inforcer", company: "Inforcer" },
  { source: "teamtailor", slug: "lineten", company: "LineTen" },
  { source: "teamtailor", slug: "magentus", company: "Magentus" },
  { source: "teamtailor", slug: "graviteetopcoltd", company: "Gravitee" },
  { source: "teamtailor", slug: "personalgroup", company: "Personal Group" },
  { source: "teamtailor", slug: "ensek", company: "ENSEK" },
  { source: "teamtailor", slug: "smartestenergy", company: "SmartestEnergy" },
  { source: "teamtailor", slug: "natilik", company: "Natilik" },
  { source: "pinpoint", slug: "fundapps", company: "FundApps" },
  { source: "pinpoint", slug: "whiteswandata", company: "White Swan Data" },
  { source: "pinpoint", slug: "gembaadvantage", company: "Gemba Advantage" },
  { source: "pinpoint", slug: "zincwork", company: "Zinc" },
  { source: "pinpoint", slug: "arrowglobal", company: "Arrow Global" },
  { source: "pinpoint", slug: "xantura", company: "Xantura" },
  { source: "pinpoint", slug: "codec", company: "Codec" },
  { source: "pinpoint", slug: "nasstar", company: "Nasstar" },
  { source: "pinpoint", slug: "accenture", company: "Accenture" },
  { source: "pinpoint", slug: "edgehealth", company: "Edge Health" },
  { source: "pinpoint", slug: "wanstor", company: "Wanstor" },
  { source: "teamtailor", slug: "bluprintx", company: "Bluprintx" },
];
