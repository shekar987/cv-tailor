# JH-93: Teamtailor application forms, observation notes

These notes cover four public Teamtailor application forms, saved on 27 Dec 2026 while signed out. No form was filled in or sent. The employers are called Example Employer 1 to 4 here and in the fixtures.

Fixtures: `form-1.html`, `form-2.html`, `form-3.html`, `form-4.html` in this folder. Each one holds the `<turbo-frame id="application_form">` taken from the page at `<job URL>/applications/new`, inside a small HTML shell. Scripts, styles and the page around the form were dropped.

## Where the form is

- The form is not written into the job page. Each job page has an empty `<turbo-frame loading="lazy" id="application_form" data-careersite--jobs--form-overlay-target="turboFrame" src="https://<host>.teamtailor.com/jobs/<id>-<slug>/applications/new">` that shows "Loading application form" until it loads.
- That frame sits inside an overlay (`section.overlay`, `data-controller="jobs--overlay"`, `data-jobs--overlay-dialog-label-value="Apply for this job"`). The "Apply for this job" buttons (and the floating apply button) open it with `data-action="click->careersite--jobs--form-overlay#showFormOverlay"`. On form 1 the button text was "Click here to apply!".
- The job page's `<main>` carries `data-controller="careersite--jobs--form-overlay"`, `data-careersite--jobs--form-overlay-job-id-value` and `data-careersite--jobs--form-overlay-job-application-url-value` (the `/applications/new` address).
- It is a Turbo frame, not an iframe. None of the saved pages has an `<iframe>`.
- The loaded frame holds `<form id="job-application-form" data-controller="careersite--form careersite--messenger-token" data-remote="true" data-turbo-frame="application_form" method="post" action="https://<host>.teamtailor.com/applications" novalidate>`.

## Address pattern

- Job page: `https://<employer>.teamtailor.com/jobs/<numeric id>-<job-slug>`
- Form: `https://<employer>.teamtailor.com/jobs/<numeric id>-<job-slug>/applications/new` (loaded into the frame)
- Submit: `POST https://<employer>.teamtailor.com/applications`
- Only `<employer>.teamtailor.com` hosts were looked at. Employers using their own domain were not checked.

## Robot check

No robot check, CAPTCHA or iframe was seen in the browser, and the saved HTML has no CAPTCHA markup.

## Fields and selectors

All four forms share these, unless a difference is noted.

| Field | Selector | Notes |
| --- | --- | --- |
| First name | `input#candidate_first_name`, name `candidate[first_name]` | `type="text"`, `autocomplete="given-name"`, `maxlength="50"`, required (asterisk) |
| Last name | `input#candidate_last_name`, name `candidate[last_name]` | `autocomplete="family-name"`, required |
| Email | `input#candidate_email`, name `candidate[email]` | `type="email"`, `data-suggest-email-correction="true"`, required. A hidden "Did you mean" suggestion sits under text fields. |
| Phone | `input#candidate_phone`, name `candidate[phone]` | `type="tel"`, `data-controller="phone-input"`, `data-phone-input-country-value="GB"`. The country selector is added by JavaScript, so it is not in the saved HTML. In the browser it defaulted to +44. Required. |
| Address | `input#candidate_location`, name `candidate[location][query]` | Autocomplete combobox (`role="combobox"`, placeholder "Start typing your address", controller `forms--inputs--location`). Hidden parts: `candidate[location][place_id]`, `[address]`, `[administrative_area]`, `[city]`, `[country]`, `[lat]`, `[long]`, `[state]`, `[zip]`. Required where present. Not on form 3. |
| CV upload | `#upload_resume_field` (`data-controller="forms--inputs--upload"`), label "Upload CV" | Required. See the upload section below. |
| Additional files | second `[data-controller="forms--inputs--upload"]`, label "Additional files" | Optional, up to 3 files (`data-forms--inputs--upload-max-files-value="3"`). |
| Cover letter | `textarea#candidate_job_applications_attributes_0_cover_letter`, name `candidate[job_applications_attributes][0][cover_letter]` | `rows="3"`, optional (no asterisk). |
| Submit | `input[type="submit"][name="commit"]`, `data-careersite--form-target="submitButton"` | value "Submit application". |
| Apply with LinkedIn | `button` inside `[data-controller="careersite--linkedin-apply"]` | Not needed for filling. Do not use it. |

### Question types

Each employer question is a `div.question` with `data-question-mandatory` and `data-question-multiple-choice`, plus two hidden inputs: `candidate[answers_attributes][N][question_id]` and `candidate[answers_attributes][N][picked_question_id]`. The answer index N is the question's position, so match questions by their label, not by N.

- **Yes/no as a choice** (`[choice]`): radio buttons `input[type="radio"][name="candidate[answers_attributes][N][choice]"]` inside a `fieldset` with a `legend`, controller `forms--inputs--choice`. Values are 1, 2 (and 3 for "Maybe"). Labels are linked with `for`. Seen on form 1.
- **Yes/no as a boolean** (`[boolean]`): radio buttons `input[type="radio"][name="candidate[answers_attributes][N][boolean]"]` with values `true` and `false`, ids `boolean-<id>-true` and `boolean-<id>-false`. Seen on forms 2 and 3 (qualifying) and form 4 (not qualifying).
- **List / multi-select** (`[choices][]`): form 3 only. A custom dropdown, not a native `<select>`. Wrapper `div[data-controller="forms--inputs--choice"][data-forms--inputs--choice-multiple-value="true"][data-forms--inputs--choice-show-as-dropdown-value="true"]`. The button `button[data-common--dropdown-target="button"]` shows "Select one or more options". Options are `button[role="menuitemcheckbox"][data-action="click->forms--inputs--choice#select"]`. The values are sent by checkboxes `input[type="checkbox"][name="candidate[answers_attributes][N][choices][]"]`. A hidden `input[data-common--dropdown-target="hiddenInput"][required]` carries the "You must select an option" check.
- **Short text**: `input[type="text"][name="candidate[answers_attributes][N][text]"]`, controller `forms--inputs--text`.
- **Number**: `input[type="number"][pattern="[0-9]*"][name="candidate[answers_attributes][N][number]"]`. Seen on forms 1 and 4 (salary expectations).
- **Long answer**: `textarea[name="candidate[answers_attributes][N][text]"]`, `rows="3"`. Seen on forms 1, 3 and 4. In the browser, no multi-line text areas were seen apart from the cover letter, so these textareas may look like single-line boxes on screen.
- **Required marking**: a `<sup data-asterisk="true">*</sup>` plus `<span class="sr-only">Required</span>` in the label or legend. The inputs themselves do not carry `required`, and the form is `novalidate`.

### CV upload and additional files

- The raw HTML has **no `<input type="file">`** on any of the four job pages or four form pages.
- Each upload area does have a `<template data-forms--inputs--upload-target="templatePreview">`. That template is for the preview of an uploaded file (file name, remove button, progress, and hidden inputs `candidate[resume_remote_url]`, `candidate[delete_resume_remote_url]`, `candidate[id]`; for additional files `candidate[file_remote_url]` and `candidate[_destroy]`). It is not a file input.
- The drop area is `[data-forms--inputs--upload-target="trigger"]` with the text "Drop your file or upload". The file input is most likely created by the page's JavaScript (Dropzone) when it starts, but that was not confirmed from the saved HTML.
- CV accepts `.doc,.docx,.pptx,.pdf,.pages,.txt,.rtf`, one file.

## Qualifying-question gating and conditional questions

- Forms 2 and 3 start with qualifying yes/no questions inside `[data-careersite--form-target="qualifyingQuestionsWrapper"]`. Each question sits in `[data-careersite--form-target="qualifyingAnswers"][data-question-id]`, and its radios use `data-controller="questions--qualifying--boolean"` with `click->questions--qualifying--boolean#onClick`. Form 2 has one (right to work in the UK). Form 3 has two (permission to work permanently in the UK, and DBS).
- In the browser, forms 2 and 3 kept the later fields disabled until these first questions were answered.
- In the saved HTML, no later field is disabled on any of the four forms. The only real `disabled` attributes are on the hidden inputs inside the upload preview templates. The word "disabled" elsewhere is part of CSS class names such as `disabled:opacity-50`. So the gating is applied by JavaScript after the page loads, and a filler must check at run time whether a field is disabled.
- If the answer does not qualify, `[data-careersite--form-target="qualifyingMessageWrapper"]` (starts `hidden`, `aria-hidden="true"`) shows "You have to meet these requirements to be able to apply". Teamtailor's help page says the remaining questions are then blocked. A filler must pass qualifying questions to the user rather than answer them.
- Conditional questions: form 1 only. Two optional "Please specify" textareas follow the sponsorship question (Yes / No / Maybe). Each is a `div.question` with `data-question-show-if-uuid` equal to the sponsorship question's `data-question-uuid`, and `data-question-show-if-value="1"` (Yes) or `"3"` (Maybe). Each sits in a wrapper `<div class="ease duration-200 transition-all overflow-hidden hidden max-h-0">`, so it is hidden until the matching answer is picked. A filler should not fill a hidden conditional question.

## Hidden, honeypot and bot-detection fields

Every form starts with these hidden inputs:

- `input[name="authenticity_token"]`: the form token (placeholder in the fixtures).
- `input#verify_token[name="verify_token"]`: a verification token (placeholder in the fixtures).
- `input#city[name="city"][value="true"][data-careersite--form-target="city"]`: a hidden field named like an address field. It looks like a bot trap.
- `input#ctoken[name="ctoken"]`: empty, filled by the messenger-token controller.
- `candidate[referrer]`, `candidate[linkedin_uid]`, `candidate[linkedin_url]`, `candidate[linkedin_profile]`, `candidate[social_image_url]`.

`meta[name="content-signal"]` ("search=yes, ai-train=no, ai-input=yes") is a crawler preference in the page head, not a bot check. `data-event-name="Email: job preview"` is a tracking label on the share menu outside the form, not a form field.

**A filler must leave `city`, `verify_token`, `ctoken`, `authenticity_token` and the LinkedIn/referrer hidden inputs alone.** It must not change their values.

## What the page shows after sending

No form was sent, so this was not seen. The saved form pages contain no confirmation text. Teamtailor's help page "Create a smooth application experience" says: "When your candidate has submitted their application, they land on your career site's Thanks for applying page." It adds that the candidate can then Connect with the company and add Endorsements, and that confetti can be turned on or off.

Help page: https://support.teamtailor.com/en/articles/5187396-give-your-candidates-the-application-form-they-deserve

The exact address of that Thanks page, and whether it loads inside the Turbo frame, could not be established without sending a form. "Sent" should only be reported on Teamtailor's own confirmation. If unsure, say "Check this one yourself".

## Consent

- Required privacy checkbox: `input#candidate_consent_given[type="checkbox"][name="candidate[consent_given]"]`, value 1, with a hidden `input[name="candidate[consent_given]"][value="0"]` before it. The label links to the privacy policy.
- Optional future-jobs checkbox: `input#candidate_consent_given_future_jobs[name="candidate[consent_given_future_jobs]"]`, with its own hidden 0 input.
- Optional SMS checkbox, form 4 only: `input#candidate_consent_given_sms[name="candidate[consent_given_sms]"]`, with its own hidden 0 input.
- Consent boxes are the user's own choice. A filler must leave them for the user to decide, and the user presses Send.

## What the four forms had in common

- Same frame, form id, submit address, hidden inputs and submit button.
- Same personal fields: first name, last name, email, phone with country selector, CV upload (required), additional files, optional cover letter, required privacy checkbox, optional future-jobs checkbox, and the "Apply with LinkedIn" button.
- Same question wrapper and hidden question-id inputs.
- No robot check.

## What differs

| | Form 1 | Form 2 | Form 3 | Form 4 |
| --- | --- | --- | --- | --- |
| Qualifying questions | none | 1 | 2 | none |
| Conditional questions | 2 hidden "Please specify" | none | none | none |
| Yes/no style | `[choice]` radios | `[boolean]` | `[boolean]` | `[boolean]` |
| Multi-select | no | no | yes, custom dropdown | no |
| Number question | yes | no | no | yes |
| Long-answer textarea | yes | no | yes | yes |
| Address field | yes | yes | no | yes |
| SMS consent | no | no | no | yes |
| Employer questions | 10 | 5 | 8 | 4 |

Form 3 asks for a postcode and about disability as short-text questions. Forms 3 and 4 ask diversity or adjustment questions, which are the user's own answers.

## Sanitising

- Employer names became "Example Employer N", and hosts became `exampleN.teamtailor.com`.
- Tokens (`authenticity_token`, `verify_token`), the Pusher key and presence channel were replaced with placeholders. `ctoken` was already empty.
- Job, question, picked-question, career-site and generated element ids, and question uuids, were replaced with placeholders. Field names, ids used as selectors (`candidate_first_name` and so on), types, labels and data attributes were kept.
- The privacy-policy dialog content was replaced with "Privacy policy text removed for this test fixture." The empty "Preview summary." dialog was left as it was.
- No employer names, staff names, email addresses, original ids or original token values remain. The only http(s) URLs left are `exampleN.teamtailor.com`, Teamtailor's own `tt.teamtailor.com` (LinkedIn apply link, with placeholder ids) and the `http://www.w3.org/2000/svg` namespace.
