# Exercise every Swagger operation

Start a disposable local stack with `./scripts/start-local.sh`. Open `/docs` on the URL it prints. The examples in Swagger use local fixture accounts, so create equivalent test accounts and substitute their IDs on a restricted staging instance. Do not run the write sequence on production. Production Swagger is off by default.

## Before starting

1. Keep the Swagger UI and the local Mailpit URL open. Run `GET /v1/health`. Expand the endpoint, select **Try it out**, enter its parameters or JSON, and select **Execute**.
2. Use the role-specific accounts shown below with the local fixture password `Dev@12345`. After logging in, copy only `accessToken` into **Authorize**. Repeat login and authorization whenever the test changes role. Save separate refresh tokens if testing revocation. Use the IDs returned by the responses instead of assuming they have predefined values.
3. Use `GET /v1/auth/me` to get the branch, gate, host user and host employee code. Note the assigned Bangalore approver. Create test emails that end with `example.test` and use synthetic JPEG data URLs for identity uploads. Use a start time in the current minute or later and an end after the start. Keep each returned `visit.id`, `qrToken`, employee ID and approval step ID.
4. Compare the live response with the **Responses** schema. If the response is an error, check the HTTP status and the `code`, `message` and `requestId` fields. Never paste access tokens, signed image URLs, reset tokens or visitor evidence into issue reports.

| Local role | Account |
| --- | --- |
| Super Admin | `super.admin@hal.example.com` |
| Branch Admin | `admin.blr@hal.example.com` |
| Host | `host.ravi@hal.example.com` |
| Approver | `approver.blr@hal.example.com` |
| Reception | `reception.blr@hal.example.com` |
| Security | `security.blr@hal.example.com` |

Paths below all start with `/v1`. Query parameters and path IDs go in their separate Swagger fields. Optional JSON fields and exact limits appear in the live **Schema** tab.

## 1. Health, sign-in and branding

| Operation | What to enter | Expected response and check |
| --- | --- | --- |
| GET `/health/live` | Remove authorization first. | **200** with `status: "ok"` when the API process can respond. |
| GET `/health` | Keep authorization off. | **200** with `status: "ok"`, service and uptime. MySQL or Redis failure produces **503**. |
| POST `/auth/login` | `{email,password}`. Test valid credentials, then make one attempt with an incorrect password. | **200** with session tokens for the valid login, **401** for the incorrect credential. |
| GET `/auth/me` | Bearer token. | **200** with user identity and scoped branches, gates, hosts and permissions. Confirm branch-only accounts get their expected scope. |
| POST `/auth/refresh` | `{refreshToken}` from a test session. | **201**, new access/refresh pair. Retry the original refresh token and confirm **401**. |
| POST `/auth/logout` | Separate test session's bearer token and `{refreshToken}`. | **201**. Retry `/auth/me` with the revoked access token and verify **401**. Sign in again for later tests. |
| GET `/branding` | Public read, then an authenticated read. Try `revision` with the current returned revision. | **200** with revision and settings on a changed/read response. Matching revision returns unchanged. |
| PATCH `/branding` | Super Admin. Save current settings. Submit `{headline,announcement,syncHero,position,hero,overview,logo}` using nulls or supported image data URLs for media. Restore settings after checking. | **200**, new revision and persisted text/media. Branch Admin gets **403**. Check a refreshed login page and signed-in Overview. |

## 2. Employees and reset

Use unique emails and employee codes for the new accounts. Complete the reset before deactivating its employee.

| Operation | What to enter | Expected response and check |
| --- | --- | --- |
| POST `/employees` | Admin. `{fullName,email,employeeCode,department,branchId,role,password}` for a Host. | **201** with employee ID. List the employee and check email delivery where configured. |
| POST `/employees/bulk` | Admin. `{branchId,rows:[{fullName,email,employeeCode,department,password}]}` with a distinct employee. | **201**, a `created` count. Check the new account is a Host and a repeated matching upload does not add another row. |
| GET `/employees` | Admin, test branch filter and search. | **200** with a paginated list and total. Check newest first and verify the Branch Admin cannot read another branch. |
| PATCH `/employees/{id}` | Admin, use the new employee ID and `{fullName,email,employeeCode,department,branchId,role}`. | **200** with the persisted fields. List and verify the change. |
| POST `/auth/password-reset/request` | Public, `{email}` for the test employee. Repeat for a nonexistent address. | **202** with the same neutral confirmation for both. |
| GET `/employees/password-resets` | Branch Admin, then Super Admin. | **200**, an array of scoped pending entries. Only the test employee request is listed. |
| POST `/employees/{id}/password-reset` | Authorized admin, test employee ID, empty body. | **200**, reset link status `ISSUED`. Retrieve the one-time link from Mailpit. |
| POST `/auth/password-reset/complete` | Public, `{token,password}` with the link token and a new policy-compliant password. | **200**. Sign in with the new password. Reuse the link and confirm rejection. |
| DELETE `/employees/{id}` | Admin, test employee ID. | **204** and empty body. Confirm the account is inactive and cannot sign in. |

## 3. Create and approve visits

For a walk-in, use Reception, `source: "WALK_IN"`, and one `identityEvidence` entry per person with `{face,governmentId}` JPEG data URLs. For pre-registration, use Host, `source: "PRE_REG"`, and omit evidence until arrival. Have multiple visits available so a successful check-in does not consume the pass needed for another route. Use no real contact information or government documents.

| Operation | What to enter | Expected response and check |
| --- | --- | --- |
| POST `/visits` | `{branchId,hostUserId,hostEmployeeId,source,visitor,meeting,scheduledStart,scheduledEnd}`. Use `visitor:{fullName,email,phone,division}` and `meeting:{category,subject,agenda}`. For a review chain use `approvalPolicy:"HOST_THEN_APPROVER"` and optional `assignedApproverId`. Add `companions:[{fullName,email,phone,nationality}]` for a group. | **201** with visit, pass token, host, branch and delivery flag. Verify the roster and ID evidence in the protected directory. Retry the identical payload with the same `Idempotency-Key` and check the original visit is returned. Missing required evidence or dates in the past must fail. |
| POST `/visits/returning-profile` | Host, `{branchId,email}` for a prior visitor. Repeat with an unknown email. | **200**, profile fields for same-branch match or `profile: null`. |
| GET `/visits/directory` | Reception, Security or Admin, `branchId` and optional `search`, `page`, `status`. | **200**, summary totals, rows, companion details and evidence count. Check newest-first order. |
| GET `/visits/{id}/identity/{index}/{kind}` | Authorized reviewer or directory role, booking ID, index `0` for the lead, and `face` or `government-id`. | Local **200** JPEG. On S3-enabled stage expect **302** and a private signed URL, which the browser may follow. Request `Accept: application/vnd.hatsoff.identity-link+json` outside Swagger to see the **200** JSON with `url` and `expiresIn`. Confirm unauthenticated reads fail, authorized reads are audited, and the stage URL cannot be reused after expiry. |
| GET `/approvals/pending` | Host or Approver, `branchId`. | **200**, applicable pending steps with visitor and visit details. Save current step ID. |
| GET `/approvals/gate-queue` | Security, `branchId`. | **200**, pending gate visits in the branch. |
| POST `/approvals/visits/{visitId}/remind` | Security, pending visit ID, no JSON. | **202**. Refresh queue and check the booking moves up. Check the assigned reviewer's test mailbox. |
| POST `/approvals/{stepId}/decide` | Current reviewer, `{decision:"APPROVED",gadgetsReviewed:true}`. Use a different booking to exercise `REJECTED`. | **200**. Reload both approval views and verify scope, next step and final status. |
| GET `/approvals/history` | Host, Approver or Admin, `branchId`, `from`, `to` spanning the synthetic decision dates. | **200** with decisions in the requester's scope. Find the approved and rejected fixtures. |

## 4. Gate, presence, checkout and reporting

| Operation | What to enter | Expected response and check |
| --- | --- | --- |
| POST `/checkin/qr/review` | Security, `{qrToken}` copied from registration. Also try a malformed token. | **200** with booking and identity review, **410** for malformed token. Review does not change presence. |
| POST `/checkin/qr` | Security, approved booking, `{qrToken,gateId}`. | **200**, `CHECKED_IN`, badge number and printable HTML. Confirm the QR and barcode render on Print badge. |
| POST `/checkin/qr/arrival` | Security, another eligible pre-registration, `{qrToken,gateId,identityEvidence:[{face,governmentId}]}`. Add an evidence object for every companion. | **200**, active token, badge and delivery flag. Verify all evidence and the visitor pass email. Missing evidence must give **422**. |
| POST `/checkin/manual` | Security, another authorized booking, `{visitId,gateId}`. | **200**, active presence and printable badge. An unauthorized or unapproved visit must be denied. |
| GET `/checkin/emergency/{branchId}/presence` | Security or approved admin, `branchId` and optional `division`. | **200**, rows for visitors inside. Verify count and branch. |
| POST `/checkin/emergency/{branchId}/presence/{visitId}/accounted` | Security, checked-in booking ID, `{accounted:true}`. | **200** and `accounted: true`. Reload presence and check the flag. |
| POST `/checkin/{visitId}/checkout` | Security, checked-in booking ID, no JSON. | **200** with `CHECKED_OUT`. Confirm the visitor leaves presence. |
| GET `/checkin/emergency/{branchId}/departures` | Security or approved admin, `branchId`. | **200**, recent checkout with time and badge. |
| GET `/reports/branches/{branchId}/activity` | Admin, branch ID, `from`, `to`, optional `division` (the API field name). | **200**, scope, dates, totals and per-division rows. Compare with the synthetic visits. |
| GET `/reports/branches/{branchId}/activity.csv` | Same filters and role. | **200** and a CSV attachment, with a Division/Department heading and values matching activity. |
| GET `/reports/branches/{branchId}/activity.pdf` | Same filters and role. | **200** and a valid PDF attachment with the same date range and totals. |
| POST `/reports/branches/{branchId}/daily/send` | Branch Admin, then Super Admin, with branch ID and no JSON. | **200** with send status. In Mailpit, verify branch-only data for Branch Admin and tenant-wide data for Super Admin. |

## Automated coverage and database checks

Run the same contract smoke against a disposable local stack. Use the exact web and Mailpit addresses printed by startup.

```sh
VMS_VERIFY_URL=http://localhost:5173 \
VMS_VERIFY_MAILPIT=http://localhost:8025 \
python3 scripts/verify-api.py
```

Compare a group booking using read-only SQL in the disposable database. Replace the placeholders with the recorded synthetic booking ID.

```sql
SELECT id, source, status, no_of_persons, checked_in_at, checked_out_at
FROM visits WHERE id = '<synthetic-visit-id>';
SELECT person_index, full_name, email FROM visit_companions
WHERE visit_id = '<synthetic-visit-id>' ORDER BY person_index;
SELECT person_index, HEX(LEFT(face, 7)) AS encryption_marker
FROM visit_identity_evidence WHERE visit_id = '<synthetic-visit-id>' ORDER BY person_index;
```

Lead evidence starts at index zero, companions start at one, and the encrypted marker is `4841542D494401` when an encryption key is configured. Do not export or dump the image bytes. For production readiness, compare the visible visit state and notification status using the least-privileged operational account.
