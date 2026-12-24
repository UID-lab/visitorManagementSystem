# PR #25 — Gate gadget evidence migration

Reference: https://github.com/UID-lab/visitorManagementSystem/pull/25

## Bug: gate capture could write gadget photos to a column that did not exist after deployment
- **Root cause:** the new `gadget_photo` migration existed but was not imported and registered in the TypeORM data-source migration list. Runtime schema therefore lagged behind the check-in insert query.
- **Fix:** register `GateGadgetEvidence1735689600015` in the data source, add the nullable `gadget_photo` column idempotently, and persist optional gadget evidence through the existing encrypted identity-evidence path.
- **Verification:** migration/build and MySQL 8.0/8.4 test pipelines cover the schema and encrypted evidence behavior.

## Bug: bulk employee imports could be mapped without the default Host role or welcome notifications
- **Root cause:** the bulk-import path needed explicit role assignment and the same welcome-mail behavior as individual employee creation.
- **Fix:** assign the Host role in the target branch and invoke the shared welcome-mail batch path for imported employees.
- **Verification:** `employees-welcome.spec.ts` asserts Host role/branch mapping and one welcome-mail batch for imported employees.

## Affected files

- `backend/src/config/data-source.ts`
- `backend/src/migrations/0016-gate-gadget-evidence.ts`
- `backend/src/modules/checkin/checkin.service.ts`
- `backend/src/modules/visitors/evidence-crypto.ts`
- `backend/src/modules/visitors/visit.dto.ts`
- `backend/src/modules/visitors/visits.service.ts`
- `backend/test/employees-welcome.spec.ts`
- `frontend/src/index.css`
- `frontend/src/ui/EntryDetails.tsx`
- `frontend/src/ui/IdentityCapture.tsx`
