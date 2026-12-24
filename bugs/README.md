# Bug register

| Bug | Status | Fix and verification |
| --- | --- | --- |
| New employee hidden by old search, branch, role or status filters | Fixed | Create and bulk import reset the view to active first-page accounts and invalidate the query. Browser test starts with a nonmatching search and checks the created row. |
| Users without a role assignment missing from the tenant directory | Fixed | Super Admin's unfiltered list includes unassigned accounts through left joins. Branch Admins keep their existing branch scope. |
| Seed overwrote visit/approval state and restored disabled accounts | Fixed | One transactional fixture installation per database. Re-running the seed preserved a checked-out fixture, its absent presence row, and a disabled account. |
| Stale presence rows and missing presence for committed check-ins | Fixed | Migration 0010 rebuilds missing rows with a recorded check-in timestamp and removes presence rows for visits whose status is no longer checked in. |
| Concurrent requests could both use the same idempotency key | Fixed | Claim the Redis key atomically before invoking the write. A visit also commits a MySQL receipt with its record and can replay after Redis eviction. The browser reuses an unchanged submission's key after a failed response. HTTP tests cover concurrency and replay. |
| Legacy visit endpoints reported success with no write | Fixed | Unimplemented photo, resend, NDA, asset and vehicle endpoints return HTTP 501. The active UI uses persisted registration, evidence, approval and gate routes. |
| First speech segment truncated phone numbers and dropped spoken digits | Fixed | Accumulate final segments, normalize digits, and fill only when a complete number passes the selected-country validator. Browser and unit tests cover split segments and spoken digits. |
| Unrelated source changes invalidated the dependency installation layer | Fixed | Dockerfiles copy lockfiles before sources. Startup reuses build inputs and images and waits on one Compose service graph. |
| Weekly report sent previous-day data | Fixed | Weekly has its own handler, 7-day window, schedule and dedupe key. Details in [VMS-13](VMS-13.md). |
| Bulk employee import sent no welcome email | Fixed | Bulk now sends the welcome email after commit; the response reports `queued`. See [VMS-13](VMS-13.md). |
| Approval history empty for host-approved pre-registrations | Fixed | HOST_ONLY visits have no approval step; history now includes them and sorts newest first. MySQL e2e test fails on the old query. See [VMS-13](VMS-13.md). |
| Employee ID limited to letters, digits and hyphen | Fixed | Any visible characters, 1 to 32, validated consistently in API, OpenAPI, CSV import and form. See [VMS-13](VMS-13.md). |
| Password reset email sent while holding the tenant lock | Fixed | Sent after commit; an undelivered token is withdrawn so the request can be retried. See [VMS-13](VMS-13.md). |

## Pull-request bug audit

One file per merged bug-fixing PR. Feature/redesign/merge-vehicle PRs without a defect fix (#2, #4, #7, #12, #13, #15, and #20 as the merge vehicle for #19) are intentionally excluded.

- [PR #1 — Local workflow startup readiness](PR-01-local-workflow-startup-readiness.md)
- [PR #3 — Local startup](PR-03-local-startup.md)
- [PR #5 — Local startup verification](PR-05-local-startup-verification.md)
- [PR #6 — Dependency audit and Swagger](PR-06-dependency-audit-and-swagger.md)
- [PR #8 — Walk-in approval and camera](PR-08-walkin-approval-and-camera.md)
- [PR #9 — Tab session isolation](PR-09-tab-session-isolation.md)
- [PR #10 — Recent activity ordering](PR-10-recent-activity-ordering.md)
- [PR #11 — LocalStack readiness](PR-11-localstack-readiness.md)
- [PR #14 — Pre-registered arrival verification and active passes](PR-14-preregistered-arrival-and-active-pass.md)
- [PR #16 — GitHub OIDC immutable subjects](PR-16-github-oidc-immutable-subjects.md)
- [PR #17 — OCI image digest publishing](PR-17-oci-image-digest-publishing.md)
- [PR #18 — Node 24 Actions and release checks](PR-18-node24-actions-and-release-checks.md)
- [PR #19 — Obsolete SSH fixtures](PR-19-obsolete-ssh-fixtures.md)
- [PR #21 — Health and startup checks](PR-21-health-startup.md)
- [PR #22 — Reports, email delivery, employee IDs and approval history](PR-22-reports-email-employee-ids.md) (detailed companion: [VMS-13](VMS-13.md))
- [PR #23 — Pre-registration, credential exposure and employee onboarding](PR-23-preregistration-and-employee-onboarding.md)
- [PR #24 — Visitor snapshots and group pass delivery](PR-24-visitor-snapshots-and-group-email.md)
- [PR #25 — Gate gadget evidence migration](PR-25-gadget-evidence-migration.md)
- [PR #26 — Gate reminders, responsive identity photos and gadget evidence](PR-26-gate-reminders-mobile-identity-and-gadgets.md)
- [PR #27 — Visitor type, Super Admin approvals and identity updates](PR-27.md)

## Pending

- Notification delivery across MySQL and external providers has no transactional outbox. Visit and employee creation commit first. An SMTP welcome failure is reported and logged, and the administrator can share the initial password securely. Welcome mail applies to individual and bulk account creation; bulk sends in the background and reports `queued`. CSV credentials remain available.
- Ordinary writes use a Redis receipt with a 24-hour retention period. Visit creation additionally has durable same-key replay in MySQL. A new key is treated as a new attempt, and replies from external providers do not prove inbox delivery.
- Run the complete Docker build and startup on your Mac after pulling the branch. This Cloud host could run the app processes with MySQL, Redis, LocalStack and Mailpit, and time a small real Docker fixture. It had insufficient space for a new full image build. Physical gadget camera and actual local speech recognition still need device verification.
