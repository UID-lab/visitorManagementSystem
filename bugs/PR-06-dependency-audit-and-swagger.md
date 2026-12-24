# PR #6 — Pass dependency audit and expand Swagger

## Bug

The high-severity npm audit policy was failing on vulnerable dependencies, and the API spec was speculative and did not match supported routes.

## Root cause

Outdated Nest/Swagger/TypeORM/tooling and Vite/Vitest/React Router/Zod; unused dependency trees widened the audit surface; Trivy scope included vendored installs.

## Fix

Upgraded/patched dependencies, removed unused packages, enforced high-severity audit in CI, ran frontend tests in CI, replaced the spec with the real route contract, and served Swagger + JSON.

## Affected files

- `backend/package.json`
- `backend/package-lock.json`
- `frontend/package.json`
- `frontend/package-lock.json`
- `backend/src/docs/openapi.ts`
- `backend/src/main.ts`
- `backend/src/app.module.ts`
- `backend/test/openapi.spec.ts`
- `api/openapi.yaml`
- `.github/workflows/ci.yml`
- `frontend/nginx.conf`
- `frontend/src/screens/host/HostPreRegistration.tsx`
- `README.md`
- `backend/nest-cli.json`
