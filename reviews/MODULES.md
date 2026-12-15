# Production module review

| Module | Operator verification |
|---|---|
| Login and employees | Verify isolated staff sessions, employee single/bulk import, branch restrictions, refresh replay, and live-only password recovery. |
| Visits and approvals | Test pre-registration, walk-ins, groups and foreign visitors with synthetic identities. Exercise approval, rejection, reminders and queue ordering. |
| Gate and badge | Scan the real synthetic QR, capture approved test camera images, verify check-in and checkout, physical badge layout and emergency roll-call times. Use SSM localhost for secure-context browser features during bootstrap. |
| Evidence and branding | Branding stays in MySQL. Live evidence has encrypted MySQL originals plus a verified S3 archive with short authorized read links. Verify scope, link expiry and audit records. |
| Notifications and reports | In bootstrap no messages leave the application. Use Mailpit in isolated local development and the SES simulator separately with approval. In live mode verify actual accepted and delivered outcomes, retries, duplicate suppression, dead-letter alerts, and report scopes. |
| Recovery and availability | Reboot in an approved maintenance window and verify Docker restart policies and persisted state. Restore RDS and S3 versions on an isolated copy and check the encryption key, old evidence and service health. |
