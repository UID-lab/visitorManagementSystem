# PR #1 — Verify HAL VMS local workflows and document the codebase

## Bug

The local API could start before database seed and queue initialization completed, so local workflows could run against an unready backend.

## Root cause

Startup did not wait for seed/queue readiness (as described in the PR summary; no deeper cause was stated).

## Fix

Made local API startup wait for DB seed and queue initialization; verified sign-in, roles, pre-registration, walk-in, and QR check-in/out; added README/project guide. This is the ancestor of the startup work documented in PR #3, #5, and #11.

## Affected files

- `docker-compose.yml`
- `backend/Dockerfile`
- `backend/src/config/data-source.ts`
- `backend/src/modules/checkin/`
- `backend/src/modules/visitors/`
- `backend/test/`
- `README.md`
- `api/openapi.yaml`
- `.github/workflows/ci.yml`
