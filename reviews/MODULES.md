# Production review by module

| Module | What it does and where it runs | Verification |
| --- | --- | --- |
| Sign-in and sessions | API checks Argon2 credentials and Redis holds revocations and session state. The sign-in logo sits above the heading. | Log in, refresh and sign out. Verify the revoked token is denied. Test role and branch boundaries with separate accounts. |
| Employees and recovery | Super Admin and Branch Admin create employees, import rosters, and issue expiring reset links. Production welcome email omits passwords. | Create and deactivate a test account, repeat a bulk import, check Mailpit or SES and consume a reset token twice. |
| Branding | Super Admin updates branding stored by tenant. The login and Overview use the same committed settings. | Publish a test image and logo, refresh a second role, and restore prior settings. |
| Visitor booking | API commits lead, group roster, evidence, and approvals in MySQL. Identity proof bytes are encrypted when the data key is configured. | Submit individual, group, Indian and foreign bookings. Inspect companion row positions and verify walk-ins fail without every required image. |
| Approvals | Host and assigned reviewer see authorized details. Reminders go through SQS and worker mail. | Verify both views, cross-branch denial, step order and a reminder message. |
| Identity proof | API authorizes and audits each image. Production renders via a short-lived private S3 read. | Verify access denial, timeout, no-cache, audit entry and ciphertext in SQL. Use synthetic images only. |
| Gate and badge | Check-in changes presence atomically. The print layout displays a visit QR, Code 128 badge barcode, branch and IST expiry. | Scan into and out of the site and verify both codes and print dimensions before using the site printer. |
| Emergency roll-call | Security reads presence, marks people accounted for and exports the checklist. | Confirm group count, scoped access, and time updates after checkout. |
| Reports | API schedules branch-scoped and tenant-wide emails and generates CSV/PDF. | Check date ranges, the Division/Department heading and delivery to the right admin accounts. |
| Runtime | EC2 runs the same API and worker image with distinct commands. Nginx runs non-root. RDS/SQS/SES replace local emulators. | Verify all container health checks, migrate a disposable database, restore a backup and rehearse roll back on staging. |

## Readiness decisions

The earlier Terraform and GitHub workflow targeted ECS, an ALB, and missing deployment scripts. The Bangalore release uses a dedicated state and GitHub environments. Never point this plan at the old state. The earlier app stored raw JPEGs in MySQL. Production reads now reject legacy raw records until operators run the encryption job. Existing backup copies must be handled under their original retention rules.

Configure alerts for EC2 and both DLQs. Before go-live, add a synthetic sign-in and gate check on staging, rehearse a restore, check SES reputation metrics and confirm the privacy retention schedule. The preview lifecycle is automated. This change does not establish a database visitor retention policy or a staffed on-call rota.
