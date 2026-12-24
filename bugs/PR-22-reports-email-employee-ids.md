# PR #22 — Reports, email delivery, employee IDs and approval history

Reference: https://github.com/UID-lab/visitorManagementSystem/pull/22

## Bug: weekly reports contained only the previous day's visits
- **Root cause:** the weekly route reused the daily handler and the weekly cron setting only rescheduled the daily job.
- **Fix:** separate daily and weekly handlers, date windows, schedules and deduplication keys; weekly covers seven complete days ending yesterday in the configured timezone.
- **Verification:** report tests check distinct windows and dedupe keys.

## Bug: bulk employee import created accounts without welcome email
- **Root cause:** only single-employee creation invoked the welcome mailer; the bulk path did not.
- **Fix:** send welcome messages for every committed bulk employee and report per-employee delivery/queue outcomes without rolling back imported accounts.
- **Verification:** employee welcome-mail unit and HTTP integration tests cover bulk recipients and outcomes.

## Bug: approval/check-in/check-out emails had inconsistent wording and exposed internal visit references
- **Root cause:** email bodies were assembled as separate inline strings instead of using a shared safe template.
- **Fix:** introduce shared email rendering and remove internal visit references and raw QR-token exposure from user-facing content.
- **Verification:** email template and visitor-mail tests assert content and sensitive-reference absence.

## Bug: password reset mail was sent while a tenant database lock was held
- **Root cause:** the SMTP/SES operation ran inside the database transaction.
- **Fix:** commit the reset token before delivery and withdraw the undelivered token on failure so the request can be retried.
- **Verification:** password-reset delivery tests verify send ordering and failure recovery.

## Bug: employee IDs rejected valid visible characters
- **Root cause:** API, OpenAPI, CSV and form duplicated a restrictive letters/digits/hyphen expression.
- **Fix:** accept visible free text within the length limit while rejecting invisible control/format characters.
- **Verification:** employee HTTP integration and roster parser tests cover accepted and rejected values.

## Bug: approval history omitted host-approved pre-registrations
- **Root cause:** HOST_ONLY pre-registrations create no `approval_steps` row, but history queried only that table; results were also ordered oldest first.
- **Fix:** union host-approved pre-registration visits into history and sort newest first.
- **Verification:** MySQL e2e history coverage checks host-approved records and ordering.

## Affected files

- `.github/workflows/ci.yml`
- `backend/src/common/mail/email-assets.ts`
- `backend/src/common/mail/templates.ts`
- `backend/src/docs/openapi.ts`
- `backend/src/modules/approvals/approvals.service.ts`
- `backend/src/modules/auth/password-reset.service.ts`
- `backend/src/modules/queue/pass-email.ts`
- `backend/src/modules/queue/visitor-mail.ts`
- `backend/src/modules/reports/reports.controller.ts`
- `backend/src/modules/reports/reports.service.ts`
- `backend/src/modules/storage/storage.service.ts`
- `backend/src/modules/users/employee.dto.ts`
- `backend/src/modules/users/employees.service.ts`
- `backend/src/modules/users/welcome-mailer.ts`
- `backend/test/ (email, employees, password-reset, reports, visitor-mail specs)`
- `bugs/README.md`
- `bugs/VMS-13.md`
