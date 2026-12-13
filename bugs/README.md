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

## Pending

- Notification delivery across MySQL and external providers has no transactional outbox. Visit and employee creation commit first. An SMTP welcome failure is reported and logged, and the administrator can share the initial password securely. Welcome mail applies to individual account creation. Bulk-import captions and CSV credentials remain available.
- Ordinary writes use a Redis receipt with a 24-hour retention period. Visit creation additionally has durable same-key replay in MySQL. A new key is treated as a new attempt, and replies from external providers do not prove inbox delivery.
- Run the complete Docker build and startup on your Mac after pulling the branch. This Cloud host could run the app processes with MySQL, Redis, LocalStack and Mailpit, and time a small real Docker fixture. It had insufficient space for a new full image build. Physical gadget camera and actual local speech recognition still need device verification.
