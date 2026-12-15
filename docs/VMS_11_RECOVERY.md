# HATSOFF recovery, voice input and visitor data

## Password recovery

```mermaid
flowchart LR
  Login["Local sign-in"] -->|Three failed passwords| Help["Show recovery prompt"]
  Help --> Request["Submit email"]
  Request --> Neutral["Return the same confirmation to everyone"]
  Request -->|Eligible account| Queue["Pending admin review"]
  Queue --> Approve["Authorized admin sends one-time link"]
  Approve --> Change["Employee sets a new password"]
  Change --> SignIn["Sign in with the new password"]
```

- The app rate-limits recovery requests by client and email. The acknowledgment is always **Reset request submitted** for a valid email format, including unknown emails. An eligible account gets one pending request.
- A Branch Admin can act on staff with a single role assignment in the admin's branch. Super Admins can act across their tenant. Self-reset through the admin queue and recovery for protected primary accounts are blocked. Configure a comma-separated list of primary addresses with `VMS_RESET_PROTECTED_EMAILS`. The seeded primary account is always protected.
- The admin's registered email is the reset message sender. The SMTP relay must authorize that address. A relay failure rolls back token issuance, the session change and the audit entry. Requests, successful issuance and completion are audited. Raw tokens and passwords are excluded from those records.
- Links expire after 15 minutes, are single-use and carry the token in the URL fragment. Baseline password policy is 12–128 characters with an uppercase letter and a number or symbol. Once a link is issued, access and refresh sessions are revoked and normal sign-in is blocked until the password is changed. An administrator may reissue an expired link.
- Set `VMS_RESET_PUBLIC_ORIGIN` for Compose or `RESET_PUBLIC_ORIGIN` for the API. Live production uses `RESET_PUBLIC_ORIGIN=https://www.hatsoff-training.co.in`. Keep it unset in restricted bootstrap. Local development recognizes a localhost origin, including a dynamically assigned web port.
- Login and recovery address lookups reject ambiguity when the same active email belongs to multiple tenants. Tenant-specific login selection is outside the current UI.

## Visitor entry and ordering

Voice mode uses the browser speech service and advances after a complete value or silence. Click a field to dictate directly into it. Type mode cancels recognition. See the [branding and approvals guide](VMS_11_BRANDING_AND_APPROVALS.md) for browser requirements and email examples.

Every new lead and companion requires an email. The API validates it before creating any visit rows. MySQL rejects missing primary visitor emails on new rows. Historical rows without an email are explicitly marked in migration 0011. Existing companion snapshots are retained. Companion emails are persisted in the visit roster and are visible in visit review.

Visitor and employee directories use newest-first timestamps with stable identifiers for ties. Pending approvals prioritize reminders, then newest requests. Audit and history retain chronological order. Branch and host choices remain alphabetical. Use `db/browse-in-order.sql` to generate explicit DBeaver queries. A database table browser's default sort does not show insertion order.

## Verify with disposable local data

Start a fresh isolated Compose project using the [Mac checklist](VMS_10_MAC_VERIFICATION.md). Then run the published API contract exercise with the actual printed web and Mailpit addresses:

```sh
VMS_VERIFY_URL=http://localhost:<web-port> VMS_VERIFY_MAILPIT=http://localhost:<mailpit-port> python3 scripts/verify-api.py
```

The smoke exercise creates sandbox employees and visits and sends messages to the local Mailpit instance. Use synthetic details. For browser recovery verification, open **Forgot password?** from sign-in, request recovery as a test account, use **Reset requests** in Employee & Admin Management, and open the link from Mailpit. Verify the old session is revoked and the link cannot be used again.
