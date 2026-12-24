# PR #24 — Visitor snapshots and group pass delivery

Reference: https://github.com/UID-lab/visitorManagementSystem/pull/24

## Bug: gate badges and presence could use another visit's visitor name/company
- **Root cause:** the shared visitor profile is reused for returning visitors, while a visit preserves the details submitted for that specific booking. Gate check-in read the shared profile directly.
- **Fix:** use the visit's submitted visitor name/company snapshot when creating gate badge and presence records.
- **Verification:** gate/check-in tests cover the visit-specific submitted values.

## Bug: group visitor pass emails omitted companions or duplicated recipients
- **Root cause:** pass notification recipients came only from the lead and legacy JSON companion snapshot, omitting normalized companion rows.
- **Fix:** combine lead, JSON and normalized companion addresses, trim and deduplicate case-insensitively, and safely return when the visit is missing.
- **Verification:** visitor-pass email tests cover all recipients, case-insensitive deduplication, missing addresses and missing visits.

## Affected files

- `backend/src/modules/checkin/checkin.service.ts`
- `backend/src/modules/queue/pass-email.ts`
- `backend/test/visitor-pass-email.spec.ts`
