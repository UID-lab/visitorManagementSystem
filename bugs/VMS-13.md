# VMS-13: email templates, reports, welcome mail, employee IDs, approval history

Branch `fix/VMS-13`. Each entry: what users saw, why it happened, what changed, how it was verified.

## 1. Weekly report sent the previous day's data
- **Symptom:** the weekly report email worked but only contained yesterday's visits.
- **Cause:** `POST .../weekly/send` shared the daily handler. `WEEKLY_REPORT_CRON` only rescheduled the *daily* job; no weekly job existed.
- **Fix:** separate daily and weekly paths. Weekly covers the seven complete days ending yesterday (IST) and is deduplicated under its own key (`weekly:<scope>`), so it never collides with daily. New schedule: Mondays 09:00 IST (`WEEKLY_REPORT_CRON`). Daily is unchanged.
- **Verification:** `test/reports-weekly.spec.ts` seeds eight days of visits and proves weekly reports 7, daily reports 1, and the dedupe keys differ.

## 2. Bulk employee creation sent no welcome email
- **Cause:** only single `create()` called the welcome mailer; `bulk()` never did.
- **Fix:** bulk sends the same welcome email after the import commits, in the background (concurrency 5). A mail failure never fails or rolls back the import. The response is additive: `employees[].welcomeEmail` is `queued` (not "sent", since delivery is asynchronous). Single create returns `welcomeEmail: sent | failed` next to the existing `welcomeEmailSent`.
- **Verification:** `test/employees-welcome.spec.ts`, `test/welcome-mailer.spec.ts`, and the roster import in `test/employees.e2e-spec.ts` on MySQL.

## 3. Email wording and layout
- **Cause:** each email was an inline plain-text string; the check-in/out mail exposed the visit reference.
- **Fix:** shared layout in `common/mail/templates.ts` (same card style as the visitor pass). Check-in/out: "Hi {host}, {visitor} has checked in/out at {branch}. Thank you!" with no reference. Reset: "Hi {name}, Open this one-time link within 15 minutes: {link}". Welcome: "Greeting from HATSOFF Team, Hi {name}, your account ({email}) is ready. {link}".
- **Behaviour change:** welcome mail now carries a one-time setup link (72 hours, `WELCOME_LINK_TTL_HOURS`) instead of the initial password. The account is not locked; the admin-set password keeps working until the employee chooses their own. `PasswordResetService.complete()` no longer requires `must_change_password`.
- **Verification:** `test/email-templates.spec.ts`, `test/visitor-mail.spec.ts`, `test/welcome-mailer.spec.ts`.

## 4. Password reset email sent inside the database transaction
- **Cause:** the SES call ran while the tenant row lock was held, so a slow mail server blocked all employee writes for that tenant.
- **Fix:** the token commits first; the email is sent after commit. If delivery fails the undelivered token is withdrawn, the request returns to its earlier state and the administrator sees an error, so the retry works. Existing sessions of that user are still revoked (the auth version is bumped before sending).
- **Verification:** `test/password-reset-delivery.spec.ts` proves the send happens outside the transaction and that failure restores the request.

## 5. Visitor pass email did not resemble the app
- **Fix:** the email mirrors the in-app pass (tilted card, status pill, QR panel, Visitor / Host / Valid / Doors grid) and opens with a paper-burst animated GIF, embedded in `email-assets.ts`.
- **Limits:** the tilt is ignored by some Gmail/Outlook builds; Outlook desktop shows only the first GIF frame. Not yet checked in real inboxes.
- **Verification:** `test/visitor-pass-email.spec.ts` (structure and attachments only).

## 6. Dead visitor passes were silent
- **Fix:** structured `visitor_pass.dead` error log when a pass exhausts its retries, an info log for superseded passes, and an informational `deadVisitorPasses24h` count in the worker health response (never affects readiness).
- **Verification:** `test/visitor-pass-dead.spec.ts`.

## 7. Employee ID rejected characters such as `/ < } >`
- **Cause:** the same letters/digits/hyphen rule was duplicated in the API DTO, the OpenAPI schema, the CSV roster validator and the form's `pattern` attribute.
- **Fix:** any visible characters, 1 to 32 long. Empty values, invisible control/format characters and over-long IDs are rejected, including IDs that exceed 32 characters once upper-cased. Safe because queries are parameterised, React and the email templates escape output, and CSV export neutralises formula prefixes.
- **Verification:** `test/employees.e2e-spec.ts` (odd characters accepted, empty/control/long rejected), `frontend/src/lib/employeeRoster.test.ts`.
- **Known edge:** the unique index uses a case- and accent-insensitive collation, so `E1` and `É1` collide as duplicates.

## 8. Approval history empty although Recent decisions had data
- **Cause:** under the default HOST_ONLY policy the host's pre-registration *is* the approval, and no `approval_steps` row is created (see `ApprovalPlanService`). "Recent decisions" lists visits; History read only `approval_steps`, so those visits could never appear. History was also sorted oldest first.
- **Fix:** History unions recorded steps with host-approved pre-registrations (reviewer shown as the host) and sorts newest first. Cancelled and rejected visits without steps are excluded.
- **Verification:** `visits.e2e-spec.ts` "lists host-approved pre-registrations ..." runs on MySQL 8; it fails on the previous query and passes now.

## Not done (planned VMS-14)
Bounce/complaint suppression (needs a migration, which changes the schema fingerprint used by the rollback gate), an on-demand SES health check, and a resend action for dead visitor passes.
