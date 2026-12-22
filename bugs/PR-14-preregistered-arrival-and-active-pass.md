# PR #14 — Pre-registered arrival verification and active visitor passes

- Pull request: https://github.com/UID-lab/visitorManagementSystem/pull/14
- Scope: QR pass review, pre-registered arrival identity verification, gate check-in and active pass email delivery.

## Bug: a pre-registered arrival could not complete the intended gate verification flow

- **What happened:** the gate needed a safe way to verify a pre-registered visitor at arrival, capture identity evidence for each person, record check-in and issue an active pass.
- **Root cause:** the earlier lifecycle exposed pass review and ordinary check-in but did not provide a dedicated arrival-verification operation with a per-person evidence payload and an active-pass notification result.
- **Fix:** added the QR arrival endpoint, explicit visit source in review responses, identity-evidence capture and persistence, active QR pass generation, and queueing of the active pass email. Rejected, revoked, blacklisted, expired and already checked-in visits remain blocked.
- **Affected files:** `backend/src/modules/checkin/checkin.service.ts`, `backend/src/modules/checkin/checkin.controller.ts`, `backend/src/modules/visitors/visit.dto.ts`, `api/openapi.yaml`, and the corresponding gate arrival UI.
- **Verification:** the PR added lifecycle coverage and documented the API contract. Follow-up regression checks are maintained in the current branch.

## Related follow-up

The current VMS-19 branch adds an additional group-approval guard at the server check-in boundary for both PRE_REG and WALK_IN group bookings. A gate UI check is supplementary; the server remains authoritative.
