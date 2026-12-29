import Link from "next/link";
import LegalShell, { OwnerTodo } from "../LegalShell";
import { publicMeta } from "@/lib/publicMeta";

export const metadata = publicMeta({
  title: "Privacy notice",
  description: "What Jobhuntz stores about you, who processes it, and how to export or delete it.",
  path: "/privacy",
});

// Every statement below describes what the code does today (CLAUDE.md is the
// map). When a feature changes what is stored or who processes it, change
// this page in the same commit.
export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy notice" updated="28 December 2026" short={[
      "Without an account, we compare your CV with jobs and do not store it.",
      "With an account, only you can read what is in it.",
      "When AI writes your CV, its text goes to Anthropic. Anthropic's terms do not allow training on it.",
      "You can download your data, or delete your account and everything in it at once.",
    ]}>
      <h2>Who runs Jobhuntz</h2>
      <p>
        Jobhuntz is built and run by Soma Shekar Keesari. It tailors your CV and cover letter to a job description, checks
        every claim in the result against your own CV, and keeps a tracker of your applications.
      </p>
      <OwnerTodo>state whether you operate as an individual or a company, your country or region, and the e-mail address people should use for privacy questions.</OwnerTodo>

      <h2>Before you have an account</h2>
      <p>
        You can add a CV and see jobs without an account. The file is read in your browser and is not sent to us. The text of
        your CV, with any contact details in it, and your three answers (the job you want, your years in it and your right to
        work) go to our server each time you ask for jobs. There they are compared with the public job list, and they are not
        stored or logged.
      </p>
      <p>
        If you check a job you found somewhere else, your CV text and answers are used again, and the text or link you paste
        goes to our server with them. For a link we ask the job site for that advert, and the site is told nothing about you.
        The job is not stored or logged either, and that browser tab does not keep it.
      </p>
      <p>
        That browser tab keeps them, so that signing up does not ask you again. Your new account gets them when you have seen
        them there and gone on. We stop using them after two hours, and signing out, &ldquo;Use another CV&rdquo; or closing the
        tab removes them. A browser that reopens your last tabs can bring a closed tab back. If you open our sign-up page in a
        new tab, that tab can take them over from the one still open.
      </p>
      <p>
        If you sign up with an e-mail address, the link we send opens in a new tab. For that link your browser also keeps a
        locked copy. It opens only with that link, in the account with that e-mail address, and only for two hours. Using the
        link, signing out or &ldquo;Use another CV&rdquo; removes it. A copy that was never used goes when this browser next
        opens our sign-in page or adds a CV here.
      </p>

      <h2>What we store</h2>
      <p>Everything below is kept in your account and only you can read it. Nothing is shared with other users.</p>
      <ul>
        <li>
          <strong>Your account.</strong> Your e-mail address and how you sign in (e-mail and password, Google or GitHub), handled by
          Supabase. We never see your password.
        </li>
        <li>
          <strong>Your main CV</strong> as you pasted or uploaded it, the profile extracted from it (name, contact details,
          education, projects), your eligibility answers (right to work, location, years, degree, availability), the claims
          registry (which skills you hold at production, project or learning level), your positioning variants, project links,
          document preferences and project pool.
        </li>
        <li>We record when you first get a job verdict, make a tailored CV and download a CV.</li>
        <li>
          <strong>Your application tracker.</strong> For each row: company, role, dates, status, salary, your notes, the job description
          you pasted, the tailored CV and cover letter you saved with it, the CV and cover letter files you uploaded as the ones you sent, the
          interview prep pack, when and why you closed it with any lesson you noted, an outcome detected from your inbox while it waits for you to confirm it, and the transcript and feedback of each mock interview. The mock interview stores text only:{' '}
          <strong>Jobhuntz never receives or stores your audio, only the text of your answers</strong>. When you answer out loud, your browser&apos;s speech
          recognition turns your voice into text and may send audio to your browser&apos;s provider (Google for Chrome, Apple for Safari); you can type
          your answers instead. Also, if you give them, the email
          address you applied from and the next deadline with a note of what is due. Every earlier version of a row&apos;s notes is kept, so
          you can restore one; it goes when the row or your account is deleted. A row logged through the API may record the
          caller&apos;s name. That name is stored on the row and is shown in the tracker only for an admin account. A form you submitted
          before a confirmation arrived is stored as &ldquo;Submitted, unconfirmed&rdquo; until a confirmation is logged, when it becomes Applied.
        </li>
        <li>
          <strong>Cold leads</strong> you or an assistant save before a cold email: the person&apos;s name, role, company, the published
          address, the page it was found on, whether the mailbox check said verified, catch-all or failed, and the last day that
          company was contacted. A catch-all address and a company contacted in the last 90 days are not emailed.
        </li>
        <li>
          <strong>Outreach log.</strong> LinkedIn invites and direct messages you or an assistant record, with the day. A caller&apos;s
          name, if one was sent, is stored and shown only for an admin account. They are counted on the Applications page. Until a
          row is logged, those two targets show as unknown.
        </li>
        <li>
          <strong>Repeat protection for automated writes.</strong> When a script or assistant sends a change with an
          Idempotency-Key, we keep that key, a fingerprint of the request and our answer to it, so a retried request within 24 hours gets
          the same answer instead of writing twice. The answer kept leaves out your notes and the text of any file, but can hold the
          company, role, status and file names of the row it changed. Records older than a day are cleared the next time a key is
          used (not on their own), and all of them go with your account.
        </li>
        <li>
          <strong>Reapply rules</strong> you save, or that your notes give when a company says when you can apply again (for example
          &ldquo;wait at least one year&rdquo;): the company, the rule and the words it came from. They are used only to warn you before you
          tailor for that company again.
        </li>
        <li>
          <strong>Apply.</strong> The job links you queue, the device that works through them, and the timeline of what it did.
          When a queued job is a strong match — or you tap a stretch match — we read that public posting and store a tailored CV and a
          short cover letter as PDF files in the same private storage as CVs you uploaded, named with your name and the company. The
          timeline records whether that CV passed the same honesty checks as a CV you tailor by hand, and the lines that need your check
          when it did not. Those files are removed when you delete the job or your account. If the day&apos;s free tailors are already used,
          the job waits until the next day and no file is stored yet.
        </li>
        <li id="extension">
          <strong>The Jobhuntz Chrome extension.</strong> It works only on jobhuntz.app and six job sites (Greenhouse, Lever, Ashby,
          Workable, Teamtailor and Pinpoint), and opens a form only when you ask us to apply. It fills the form with your profile, your saved answers and that
          job&apos;s CV and letter. The side panel keeps answers and letter text in Chrome session storage until you close the form tab and cannot read the page alongside it. The employer&apos;s site may save what is typed or uploaded before you send, under its own privacy terms. We store
          the form&apos;s questions and the answers filled in, so you can check them, the answers you ask us to remember, when you pressed
          Send with any notices you accepted, and the confirmation the employer showed. If you switch on &ldquo;Apply in one
          click&rdquo;, your press on Apply counts as Send: a form with nothing new to ask goes to the employer without being shown to you
          first, and we store when you pressed. It is off until you switch it on. The CV and letter that were sent are kept with that
          application. For equality questions we store only that you
          answered, never your answer, unless you type it on Jobhuntz for that job, when it is kept with that job until you delete it.
          Chrome keeps a one-day connection key on your computer; Disconnect removes it. Drafting help runs on your own device. We never
          sell this data or use it for advertising.
        </li>
        <li>
          <strong>Your plan.</strong> The interviews, assessments and deadlines you add (dates, times, meeting links, contact names and
          prep notes), and the free and busy times you enter, such as shifts or lectures. They are used only for your own plan and clash checks.
        </li>
        <li>
          <strong>Company research</strong> you request, cached in your account for seven days.
        </li>
        <li>
          <strong>Provider keys.</strong> Keys are not collected from users. The operator account may store a provider key,
          encrypted (AES-256-GCM) before it is stored. Only a short hint is ever shown back. We never log a key.
        </li>
        <li>
          <strong>Usage counters</strong> (how many tailors you have run today and on the free credits) and any feedback you send
          through the feedback button. Feedback is write-only: it is not shown back to you and is not in the export.
        </li>
      </ul>

      <h2>Who processes it</h2>
      <ul>
        <li>
          <strong>Supabase</strong> hosts the database, sign-in and file storage, in London.
        </li>
        <li>
          <strong>Vercel</strong> hosts the app, and our own code runs in London too. Its servers see your IP address and keep
          ordinary server logs.
        </li>
        <li>
          <strong>Anthropic (Claude)</strong> receives the text of your CV, the job description and your eligibility answers when a run
          uses our free credits, so that it can write and check the result. Anthropic&apos;s API terms do not allow training on this
          data.
        </li>
        <li>
          <strong>OpenRouter or Google Gemini</strong> are not called with a key collected from a user. They receive the same text
          only for the operator account, when that account has saved a key and a run uses it.
        </li>
        <li>
          <strong>Company research</strong> fetches the company&apos;s public website and job board from our server. Nothing about you is
          sent to the company.
        </li>
        <li>
          <strong>Apply</strong> reads the public job posting from our server. The posting page sees our server&apos;s address, not
          yours. A tailored CV uses the same model path as tailoring by hand while a free AI CV is still included, and
          otherwise reorders your own CV on our server with no model call.
        </li>
        <li>
          <strong>The mock interviewer&apos;s voice</strong> runs in your browser. Your browser downloads the voice model from Hugging Face
          and a library from jsDelivr; they see your IP address, never your text.
        </li>
        <li>
          <strong>Upstash</strong> (rate limiting), when configured, sees only your account id and a request count. Without an
          account it sees a scrambled form of your IP address and a request count, for up to half an hour.
        </li>
      </ul>
      <p>We do not use analytics or advertising trackers. There is no third-party JavaScript on these pages.</p>

      <h2>Cookies and local storage</h2>
      <p>
        One or more session cookies keep you signed in. Your browser&apos;s local storage holds the run you are working on, the
        company and role of the application you saved last (for a day, so the tracker can open on it), your practice ratings
        and a game counter so a reload loses nothing; signing out or deleting your account clears them. While a tab is open,
        its session storage notes that your CV is saved, so each page need not ask again.
      </p>

      <h2>How long we keep it</h2>
      <p>Until you delete it. Deleting your account removes every row and file listed above at once.</p>
      <p>
        Server logs go by themselves: after an hour at Vercel and after a day at Supabase. We make no automatic backups of the
        database today, so no copy of a deleted account stays behind.
      </p>

      <h2>Your rights and your controls</h2>
      <ul>
        <li>
          <strong>Export.</strong> Settings → Your data → Download everything gives you a JSON file of every table above except
          the write-only feedback.
        </li>
        <li>
          <strong>Delete.</strong> Settings → Your data → Delete my account removes your account, every row and every uploaded file,
          immediately and permanently.
        </li>
        <li>
          <strong>Correct.</strong> Everything is editable in the app: My CV for your CV and answers, the tracker for applications.
        </li>
      </ul>
      <p>
        If you are in the UK or the EU you also have the rights of access, rectification, erasure, portability, restriction and
        objection under data-protection law, and the right to complain to a supervisory authority (in the UK, the Information
        Commissioner&apos;s Office).
      </p>
      <OwnerTodo>confirm the governing data-protection law (UK GDPR is assumed) and the contact address for exercising these rights.</OwnerTodo>

      <h2>Changes</h2>
      <p>
        When a feature changes what is stored or who processes it, this page changes with it and the date at the top moves.
        See also the <Link href="/terms">terms of use</Link>.
      </p>
    </LegalShell>
  );
}
