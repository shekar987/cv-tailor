# Pinpoint application forms

On 27 December 2026 I opened four current UK technology vacancies at four different employers, signed out. Each advert linked to /en/postings/<uuid>/applications/new on the same employer's pinpointhq.com host. No robot check stood before the forms. No fields were filled and nothing was sent.

All four used form#application-form.external-form, posting to /en/postings/<uuid>/applications. The details fieldset had first_name, last_name, email and phone under application_form[application]. The profile fieldset used application_form[application][cv] for the CV. The native file input has zero opacity inside a visible file-field wrapper. Hidden values included authenticity, application UUID, LinkedIn and phone metadata. Leave these alone. All four had employer questions and a required application_process_information checkbox before Submit Application.

Form 1 also asked for education, employment and motivation. Form 4 needed an address. Forms 1 to 3 included diversity fields. The employer questions varied between text and choice controls. Leave these, structured sections, consent and diversity to the user in the form tab. Confirmation after sending was not observed. A URL alone cannot prove delivery.

Fixtures retain the rendered form structure, control names, classes and required markers. Scripts, links, action URLs, original values, personal details, employer text and tokens were removed. Long identifiers and question wording were replaced. The forms cannot send to the original sites.
