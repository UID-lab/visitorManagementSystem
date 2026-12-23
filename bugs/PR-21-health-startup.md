# PR #21 — Health and startup diagnostics

Reference: https://github.com/UID-lab/visitorManagementSystem/pull/21

## Bug: health checks could not distinguish liveness from dependency readiness
- **What happened:** deployments and Compose health checks could not reliably distinguish a live API process from an API whose MySQL or Redis dependency was unavailable. Worker readiness was not independently observable.
- **Root cause:** the API exposed only a compatibility health response, startup failures were not consistently awaited/caught, and the worker had no dedicated health listener aligned with the container probe.
- **Fix:** add liveness, combined readiness and isolated dependency checks while preserving the legacy `/v1/health` contract; add worker health endpoints, structured startup failure handling and readiness-aligned Docker probes.
- **Verification:** health-controller unit tests and Compose startup checks cover the endpoints and dependency state.

## Affected files

- `.github/workflows/ci.yml`
- `backend/Dockerfile`
- `backend/src/main.ts`
- `backend/src/modules/health.controller.spec.ts`
- `backend/src/modules/health.controller.ts`
- `backend/src/modules/queue/worker.main.ts`
- `docs/production-deployment-stabilization.md`
