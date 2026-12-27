# Chrome Web Store listing

## Name

Jobhuntz: apply to jobs in one go

## Short description

Fills Greenhouse, Lever, Ashby, Workable, Teamtailor and Pinpoint forms with your saved answers and tailored CV.

## Full description

Choose a job on Jobhuntz and open its application in Chrome. Jobhuntz enters your saved details and attaches the CV you prepared for that job. You check the answers and press Send.

When something needs your input, open the form and finish it yourself. You can copy saved answers from the side panel, read the CV or open your letter. Sign-ins and security checks are always yours. Support varies by employer. On Pinpoint, for example, you complete the employer’s questions and give consent in the form.

You decide when to send. “Apply in one click” starts off. If you switch it on, pressing Apply authorises sending without another review when all checks pass. A new question or a required check can still stop the application. Practice mode fills without sending. An employer may save information as soon as you enter it or attach a file.

Jobhuntz records confirmed applications in your tracker. If confirmation is unclear, check the employer’s tab and your email before trying again.

The extension is free and needs a Jobhuntz account. It works on supported hosted forms. Employers using their own domains may require manual completion.

## Store settings

- Category — Workflow & Planning under Productivity
- Language — English (UK)
- Homepage — https://jobhuntz.app
- Privacy policy — https://jobhuntz.app/privacy#extension
- Images — five 1280 × 800 screenshots and one 440 × 280 promotional tile in `images/`

## Privacy practices

**Single purpose.** Help a signed-in user complete and send job applications they choose, using their own details, answers and documents, and record whether each was received.

**Remote code.** No. The ZIP contains the executable logic. The service exchanges application data, PDFs and results over HTTPS. Optional drafting uses Chrome’s on-device model.

**Permissions.** Use the reasons in the table below. On job boards the script reads form questions, enters the user’s details and checks the employer’s confirmation. The panel does not inspect the neighbouring page.

| Permission or host | Why it is needed | Code |
| --- | --- | --- |
| storage | Keep the connection, practice setting, pending results and temporary panel data | extension/src/lib/storage.ts:10,52 and extension/src/background.ts:173,261 |
| scripting | Find the selected form and run the packaged filler in its frame | extension/src/background.ts:28,139–142 |
| sidePanel | Show saved answers alongside the form after a click | extension/src/background.ts:252 |
| https://jobhuntz.app/* | Connect the signed-in user, fetch their documents and return results | src/lib/agent/oneClick.ts:165 and extension/src/background.ts:281,329 and extension/src/lib/transport.ts:6 |
| https://www.jobhuntz.app/* | Same requests when the user connects on www | src/lib/agent/oneClick.ts:165 and extension/src/background.ts:281,329 and extension/src/lib/transport.ts:6 |
| https://jobs.lever.co/* | Lever forms | src/lib/agent/oneClick.ts:17 |
| https://jobs.eu.lever.co/* | EU Lever forms | src/lib/agent/oneClick.ts:18 |
| https://jobs.ashbyhq.com/* | Ashby forms | src/lib/agent/oneClick.ts:19 |
| https://apply.workable.com/* | Workable forms | src/lib/agent/oneClick.ts:20 |
| https://boards.greenhouse.io/* | Greenhouse forms on its original host | src/lib/agent/oneClick.ts:21 |
| https://job-boards.greenhouse.io/* | Greenhouse forms and embedded fallback | src/lib/agent/oneClick.ts:22,102 |
| https://*.teamtailor.com/* | Teamtailor employer hosts | src/lib/agent/oneClick.ts:27–31,43 |
| https://*.pinpointhq.com/* | Pinpoint employer hosts | src/lib/agent/oneClick.ts:42 and src/lib/pinpointHost.ts:2–4 |

Each form host goes through the job check at extension/src/background.ts:203 and the frame checks at lines 39–66 before the script runs at lines 139–142. The two wildcard permissions cover changing employer subdomains. The code accepts one employer label and excludes reserved hosts. Both Jobhuntz origins use the discovery script at extension/src/content-site.ts:4–10. Only the top-level /agent page can send commands (extension/src/background.ts:329–331). No unused permission found.

## Data disclosures

These answers concern the extension. They include sensitive information a user can put in a free-text answer or document. Review them against the final product and public policy before certifying.

| Data category | Select | What is handled |
| --- | --- | --- |
| Personally identifiable information | Yes | Name, contact details, account and device identifiers, CV and eligibility details. |
| Health information | Yes | An applicant can provide a disability or adjustment answer for a particular job. Equality choices made only on the form are masked in reports. |
| Financial and payment information | Yes | Pay expectations and any pay details supplied in an application. The extension does not take payments or request bank details. |
| Authentication information | Yes | A short-lived device credential connects the extension to the signed-in account. It does not collect employer passwords. |
| Personal communications | Yes | The letter, written replies to employers and confirmation text. No inbox access. |
| Location | Yes | The location and address the applicant supplies. No GPS access. |
| Web history | Yes | Only selected job and confirmation URLs with application events. No general browser history permission. |
| User activity | Yes | User-directed application actions, approvals, timestamps and outcomes. No general click or keystroke tracking. |
| Website content | Yes | Employer questions, form options, responses, validation messages and confirmation evidence. |

**Recipients and retention.** Jobhuntz receives application details and results for review and tracking. Selected employers and their form providers receive entered answers and documents. Chrome stores a one-day device credential, pending results until delivery and panel data for the form tab. Disconnect removes the credential. Jobhuntz account records remain until deleted as described in the privacy notice. No advertising or sale of data.

**Limited Use certifications.** The publisher must confirm each statement before ticking it.

1. No sale or transfer outside the permitted uses of the Chrome Web Store policy.
2. No use or transfer for purposes unrelated to completing the applications the user chooses.
3. No use or transfer for credit assessments or lending.

## Before review

The public privacy notice still has owner questions about contact details, location, data region, retention and applicable law. Resolve these and publish the required Limited Use statement after confirming compliance. Check that the policy explains pay, optional sensitive answers, device storage, employer transfers and deletion. Provide private reviewer instructions and a safe test account using fictional data. Never include passwords in this file or the ZIP. Tell reviewers how to use practice mode without sending a real application.

## Reproduce

- `npm run build:store` builds and checks the production ZIP under `dist-store/`.
- `npm run test:extension -- --store` runs the offline walkthrough and regenerates the images. Use the bundled fictional forms.
- Keep `STORE_URL` empty until the approved listing is live. Then set it to the public listing URL and rerun the install tests.

Google guidance checked on 27 December 2026

- [US$5 registration fee](https://developer.chrome.com/blog/cws-role-expansion-developer-dashboard), [one-time registration](https://developer.chrome.com/docs/webstore/register), [publisher details](https://developer.chrome.com/docs/webstore/set-up-account), [two-step verification](https://developer.chrome.com/docs/webstore/program-policies/two-step-verification), [trader declaration](https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq).
- [Single purpose, permissions and privacy answers](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [data handling](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), [disclosure](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements), [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use).
- [Image requirements](https://developer.chrome.com/docs/webstore/images), [categories](https://developer.chrome.com/docs/webstore/best-practices), [submission process](https://developer.chrome.com/docs/webstore/publish), [review delays](https://developer.chrome.com/docs/webstore/review-process), [rejections](https://developer.chrome.com/docs/webstore/troubleshooting), [remote code](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements).
