# PR #8 — Improve approvals, reporting and gate operations

## Bug

Walk-ins could reach gate entry without a recorded branch approver decision; camera startup lacked device fallback and permission feedback.

## Root cause

Gate entry endpoints did not require a recorded branch approver decision for walk-ins.

## Fix

Required a recorded branch approver decision at either gate entry endpoint; added camera available-device fallback, explicit stop, and permission feedback. The PR also added approval history, daily reports, and theme/roll-call UI.

## Affected files

- `backend/src/modules/checkin/checkin.service.ts`
- `backend/src/modules/checkin/checkin.controller.ts`
- `backend/src/modules/approvals/`
- `backend/src/modules/reports/`
- `backend/src/migrations/0005-operations.ts`
- `backend/test/visits.e2e-spec.ts`
- `frontend/src/screens/security/SecurityCheckInOut.tsx`
- `frontend/src/screens/approvals/`
- `frontend/src/screens/emergency/EmergencyRollCall.tsx`
- `db/schema.sql`
- `api/openapi.yaml`
