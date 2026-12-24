# PR #9 — Add employee management and isolate tab sessions

## Bug

Sign-in credentials were shared across browser tabs, and a refresh response could overwrite a newer sign-in.

## Root cause

Session state was not tab-scoped and refresh completion was not guarded against newer sign-ins.

## Fix

Separated credentials per tab (theme stays shared) and guarded refresh overwrite; the PR also added employee onboarding/editing/deactivation/pagination.

## Affected files

- `frontend/src/lib/session.ts`
- `frontend/src/lib/session.test.ts`
- `frontend/src/lib/api.ts`
- `frontend/src/screens/Login.tsx`
- `frontend/src/main.tsx`
- `backend/src/modules/auth/`
- `backend/src/modules/users/`
- `backend/src/migrations/0006-employee-directory.ts`
- `backend/test/employees.e2e-spec.ts`
- `db/schema.sql`
- `api/openapi.yaml`
