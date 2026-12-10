// Near company names on the read-only pre-apply check. Made-up companies.
// The strict whole-name rule (sameCompany) still decides duplicate and company_cap.
// A whole-word prefix, or the same registrable domain, only warns, and only here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { companyRootDomain, nearCompanyNames, normalizeNearCompanyName } from "../src/lib/companyNearMatch.ts";
import { guardNewApplication, precheckApplication, type LoggedRow } from "../src/lib/applicationLog.ts";

const TODAY = "2026-12-09";

type Row = LoggedRow & {
  source?: string | null;
  contact_email?: string | null;
  applied_from_email?: string | null;
  job_url?: string | null;
};

function row(partial: Partial<Row> & Pick<Row, "id" | "company_name" | "role">): Row {
  return { status: "applied", date_applied: "2026-12-01", ...partial };
}

test("folded names drop case, punctuation, and, and trailing legal or brand suffixes", () => {
  assert.equal(normalizeNearCompanyName("Corgi Insurance Ltd."), "corgi insurance");
  assert.equal(normalizeNearCompanyName("Ellipse.ai"), "ellipse");
  assert.equal(normalizeNearCompanyName("Marks & Spencer"), "marks and spencer");
  assert.equal(normalizeNearCompanyName("Marks and Spencer"), "marks and spencer");
  assert.equal(normalizeNearCompanyName("The Ellipse Group"), "ellipse");
  assert.equal(nearCompanyNames("Corgi", "Corgi Insurance Ltd"), true);
  assert.equal(nearCompanyNames("Ellipse", "Ellipse Analytics"), true);
  assert.equal(nearCompanyNames("Meta", "Metaphor Labs"), false);
  assert.equal(nearCompanyNames("Go", "Google"), false);
  // A later word is not a prefix: the stored name has to start with the checked name.
  assert.equal(nearCompanyNames("Ellipse", "Holdings Ellipse"), false);
});

test("a company domain ignores www, subdomains, mail hosts and job boards", () => {
  assert.equal(companyRootDomain("https://www.corgi.com/careers/12"), "corgi.com");
  assert.equal(companyRootDomain("jobs@mail.corgi.co.uk"), "corgi.co.uk");
  assert.equal(companyRootDomain("https://careers.corgi.com/jobs/1"), "corgi.com");
  assert.equal(companyRootDomain("user@gmail.com"), null);
  assert.equal(companyRootDomain("https://jobs.lever.co/ellipse/abc"), null);
  assert.equal(companyRootDomain("https://boards.greenhouse.io/acme/jobs/1"), null);
});

test("Ellipse against a longer name that starts with Ellipse warns, including a rejection", () => {
  const rows = [
    row({
      id: "ell",
      company_name: "Ellipse Analytics Ltd",
      role: "Software Engineer",
      status: "rejected",
      date_applied: "2026-12-08",
    }),
  ];
  const result = precheckApplication(rows, { company_name: "Ellipse", role: "Backend Engineer" }, TODAY);
  assert.equal(result.verdict, "warn");
  assert.notEqual(result.verdict, "ok");
  assert.deepEqual(result.matches.map((m) => m.id), ["ell"]);
  assert.equal(result.matches[0].status, "Rejected");
  assert.match(result.message ?? "", /whole-word prefix/);
  assert.match(result.message ?? "", /Ellipse Analytics Ltd/);
  assert.match(result.message ?? "", /Rejected/);
  assert.match(result.message ?? "", /rejected application/);
  assert.doesNotMatch(result.message ?? "", /agent/i);
  // The log path does not use this pass: a longer name is not a 409.
  const logged = guardNewApplication(rows, { company_name: "Ellipse", role: "Backend Engineer", date_applied: TODAY }, TODAY, { force: false, reason: null });
  assert.equal(logged.ok, true);
  if (logged.ok) assert.equal(logged.warning, null);
});

test("Corgi against Corgi Insurance Ltd warns by whole-word prefix", () => {
  const rows = [row({ id: "corgi", company_name: "Corgi Insurance Ltd", role: "Graduate Engineer", status: "rejected", date_applied: "2026-12-09" })];
  const result = precheckApplication(rows, { company_name: "Corgi", role: "Data Engineer" }, TODAY);
  assert.equal(result.verdict, "warn");
  assert.match(result.message ?? "", /whole-word prefix/);
  assert.match(result.message ?? "", /Corgi Insurance Ltd/);
  assert.match(result.message ?? "", /rejected application/);
  // A legal suffix on the shorter name still leaves the shared first word.
  const both = precheckApplication(
    [row({ id: "ins", company_name: "Corgi Insurance", role: "Analyst" })],
    { company_name: "Corgi Ltd", role: "Analyst" },
    TODAY
  );
  assert.equal(both.verdict, "warn");
  assert.match(both.message ?? "", /whole-word prefix/);
});

test("Wise against Wise Owl Consulting warns by prefix and is not a duplicate or a company cap", () => {
  // Choice: "wise" is a whole-word prefix of "wise owl consulting" (Consulting is
  // not a stripped suffix), so the precheck warns. sameCompany still compares the
  // whole name, so this is not a duplicate and not a company cap, and the log
  // guard does not refuse it. A warning is the softer pass the check exists for.
  const rows = [row({ id: "owl", company_name: "Wise Owl Consulting", role: "Software Engineer", date_applied: "2026-11-20" })];
  const result = precheckApplication(rows, { company_name: "Wise", role: "Platform Engineer" }, TODAY);
  assert.equal(result.verdict, "warn");
  assert.notEqual(result.verdict, "duplicate");
  assert.notEqual(result.verdict, "company_cap");
  assert.match(result.message ?? "", /whole-word prefix/);
  assert.match(result.message ?? "", /Wise Owl Consulting/);
  assert.doesNotMatch(result.message ?? "", /rejected application/);
  const logged = guardNewApplication(rows, { company_name: "Wise", role: "Platform Engineer", date_applied: TODAY }, TODAY, { force: false, reason: null });
  assert.equal(logged.ok, true);
  if (logged.ok) assert.equal(logged.warning, null);
});

test("an exact company and role is still a duplicate, and two live applications are still the cap", () => {
  const rejected = precheckApplication(
    [row({ id: "n", company_name: "Northwind Ltd", role: "Junior Software Engineer - London", status: "rejected", date_applied: "2026-12-02" })],
    { company_name: "northwind", role: "Junior Software Engineer" },
    TODAY
  );
  assert.equal(rejected.verdict, "duplicate");
  assert.match(rejected.message ?? "", /Already in your tracker/);
  assert.doesNotMatch(rejected.message ?? "", /Near match/);

  const one = precheckApplication(
    [row({ id: "1", company_name: "Contoso Ltd", role: "Backend Engineer" })],
    { company_name: "contoso", role: "Data Engineer" },
    TODAY
  );
  assert.equal(one.verdict, "warn");
  assert.match(one.message ?? "", /One live application/);
  assert.doesNotMatch(one.message ?? "", /Near match/);

  const two = precheckApplication(
    [
      row({ id: "1", company_name: "Contoso Ltd", role: "Backend Engineer" }),
      row({ id: "2", company_name: "Contoso", role: "Data Engineer", status: "screening", date_applied: "2026-11-01" }),
    ],
    { company_name: "Contoso Ltd", role: "Platform Engineer" },
    TODAY
  );
  assert.equal(two.verdict, "company_cap");
  assert.deepEqual(two.matches.map((m) => m.id), ["1", "2"]);
});

test("unrelated names are ok, and a name that only contains the other later is ok", () => {
  const result = precheckApplication(
    [row({ id: "g", company_name: "Globex", role: "Software Engineer" })],
    { company_name: "Acme", role: "Software Engineer" },
    TODAY
  );
  assert.equal(result.verdict, "ok");
  assert.equal(result.message, null);
  assert.deepEqual(result.matches, []);

  // "Data Ellipse" contains Ellipse, but not as a whole-word prefix, and "Data" is
  // not a suffix sameCompany drops, so this stays ok. "Holdings Ellipse" would
  // be an exact match: holdings is already stripped by the strict rule.
  const later = precheckApplication(
    [row({ id: "h", company_name: "Data Ellipse", role: "Analyst", status: "rejected" })],
    { company_name: "Ellipse", role: "Analyst" },
    TODAY
  );
  assert.equal(later.verdict, "ok");

  const old = precheckApplication(
    [row({ id: "old", company_name: "Ellipse Analytics", role: "Engineer", status: "rejected", date_applied: "2026-01-01" })],
    { company_name: "Ellipse", role: "Engineer" },
    TODAY
  );
  assert.equal(old.verdict, "ok");
});

test("the same website domain warns, and a shared job-board or mail host does not", () => {
  const byEmail = precheckApplication(
    [row({ id: "pin", company_name: "Pinnacle Mutual", role: "Analyst", contact_email: "jobs@mail.corgi.com", status: "applied" })],
    { company_name: "Red Herring", role: "Analyst", url: "https://www.corgi.com/careers/12" },
    TODAY
  );
  assert.equal(byEmail.verdict, "warn");
  assert.match(byEmail.message ?? "", /website domain corgi\.com/);
  assert.doesNotMatch(byEmail.message ?? "", /whole-word prefix/);

  const byJobUrl = precheckApplication(
    [row({ id: "job", company_name: "Pinnacle Mutual", role: "Analyst", job_url: "https://jobs.corgi.co.uk/graduate" })],
    { company_name: "Red Herring", role: "Analyst", domain: "corgi.co.uk" },
    TODAY
  );
  assert.equal(byJobUrl.verdict, "warn");
  assert.match(byJobUrl.message ?? "", /website domain corgi\.co\.uk/);

  const byInbox = precheckApplication(
    [row({ id: "from", company_name: "Pinnacle Mutual", role: "Analyst", applied_from_email: "careers@corgi.com", status: "rejected" })],
    { company_name: "Red Herring", role: "Analyst", url: "https://corgi.com/jobs/3" },
    TODAY
  );
  assert.equal(byInbox.verdict, "warn");
  assert.match(byInbox.message ?? "", /website domain corgi\.com/);
  assert.match(byInbox.message ?? "", /rejected application/);

  const board = precheckApplication(
    [row({ id: "lev", company_name: "Fabrikam", role: "Engineer", job_url: "https://jobs.lever.co/fabrikam/abc", contact_email: "jobs@lever.co" })],
    { company_name: "Northwind", role: "Engineer", url: "https://jobs.lever.co/northwind/def" },
    TODAY
  );
  assert.equal(board.verdict, "ok");

  const gmail = precheckApplication(
    [row({ id: "gm", company_name: "Fabrikam", role: "Engineer", applied_from_email: "user@gmail.com" })],
    { company_name: "Northwind", role: "Engineer", domain: "gmail.com" },
    TODAY
  );
  assert.equal(gmail.verdict, "ok");
});

test("two near names warn and do not become a company cap", () => {
  const rows = [
    row({ id: "a", company_name: "Ellipse Analytics", role: "Backend Engineer", date_applied: "2026-12-02" }),
    row({ id: "b", company_name: "Ellipse Data", role: "Data Engineer", status: "rejected", date_applied: "2026-11-15" }),
  ];
  const result = precheckApplication(rows, { company_name: "Ellipse", role: "Platform Engineer" }, TODAY);
  assert.equal(result.verdict, "warn");
  assert.notEqual(result.verdict, "company_cap");
  // A rejected row is listed first so the message leads with it.
  assert.deepEqual(result.matches.map((m) => m.id), ["b", "a"]);
  assert.match(result.message ?? "", /whole-word prefix/);
  assert.match(result.message ?? "", /rejected application/);
});
