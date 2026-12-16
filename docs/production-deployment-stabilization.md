# Production deployment stabilization assessment

## Scope and safety

This corrective branch is based on production investigation revision
`7f72fd72a9344abd45ad4e2e9ff32901ec11fc94`. It has not been deployed.
No AWS account, live secret, database, production container, volume, or Nginx
configuration was accessed or modified while preparing this change.

## Root-cause report

### Confirmed code-level defects

1. `backend/src/main.ts` invoked `bootstrap()` without awaiting or catching its
   promise. Worker startup used an unobserved dynamic-import promise as well.
   A startup rejection could therefore become an unhandled rejection rather
   than a structured, role-specific fatal event. Production configuration
   validation also ran outside the startup error boundary.
2. The API had only one dependency-aware health endpoint. It returned a generic
   503 for either a database or Redis failure, so container health output could
   not distinguish the failing dependency.
3. The Docker health check used `/v1/health` for API and `/health` for worker.
   The worker's health server was bound to loopback and exposed no distinct
   liveness/readiness routes. This made its health contract inconsistent with
   the API and less useful for container/network diagnostics.

### Root cause of the reported production incident: not yet proven

The code and user-provided incident report do not include the failing
container's sanitized startup logs, health-check output, RDS TLS handshake
error, MySQL driver error code, Redis error code, or exact environment-variable
presence/mapping at revision `7f72fd7...`. It would be unsafe to claim the
database or Redis is the proven cause.

Potential causes still requiring evidence from the affected instance include:
RDS CA bundle path/content or TLS identity validation; MySQL host/user/database
mapping; TypeORM connection initialization/retry exhaustion; Redis URL/database
selection or connection lifecycle; and startup duration/health-check timing.
The new readiness response and role-specific startup events make these
distinguishable without printing connection strings or secret values.

## Changes in this branch

- `GET /v1/health/live`: process liveness only; no dependency calls.
- `GET /v1/health/ready` and compatibility route `GET /v1/health`: concurrent
  MySQL and Redis checks with separate safe status/error-type diagnostics.
- `GET /v1/health/ready/database` and
  `GET /v1/health/ready/redis`: isolated dependency probes.
- API startup and worker startup are awaited and caught. Fatal logging includes
  role and error class only; error messages/stacks are intentionally omitted.
- Worker exposes `/health/live`, `/health/ready`, and the legacy `/health`
  path on port 3001, binds to the container interface, and reports DB, Redis,
  and queue-poll freshness.
- Docker health checks now target readiness routes for the corresponding role.
- Added unit tests for healthy, database-failure, Redis-failure, and liveness
  paths. Error messages containing simulated credentials are not returned.

## Deployment architecture and outstanding blocker

The current `infra/deploy/release.sh` still runs
`docker compose up -d --wait ...` against the existing Compose project. That
recreates the current API/worker before the new release is fully verified.
This branch does **not** claim to have converted that script into safe
blue-green deployment.

A correct blue-green implementation must first establish the current host's
actual Nginx include/symlink contract, Compose network and persistent Redis
volume identity, existing port allocation, and current/previous release
directory layout. Candidate API and worker services must join the existing
shared Redis network and retain the existing Redis data volume without
recreating Redis. Candidate web/API ports must be isolated. A single validated
Nginx upstream symlink switch followed by `nginx -t` and reload must be
reversible to the previous upstream. Candidate cleanup must never remove the
shared Redis volume. None of these production host facts can be verified from
the repository alone.

Before enabling blue-green cutover, implement and test:
- one host-wide `flock` covering prepare, migration, candidate validation,
  cutover, smoke test, and state publication;
- immutable revision-specific Compose project and image digests;
- explicit shared external Redis network/service/volume ownership;
- candidate API readiness and worker readiness gates;
- a migration-only job with recorded pre/post migration fingerprints;
- expand-and-contract schema compatibility; no automatic DDL rollback;
- atomic upstream pointer replacement, Nginx syntax validation, reload, and
  immediate restoration of the previous pointer on any failed smoke test;
- retention of at least one prior known-good release and a separately tested
  operator rollback command.

Until those requirements are implemented and exercised in a disposable
environment, do not use the current release script for an experimental
production deployment.

## CI/CD and AWS requirements

The existing CI workflow already runs lint/typecheck, MySQL 8.0/8.4 and Redis
integration services, unit/e2e tests, Compose startup, dependency audit,
Trivy scans, Terraform validation, and digest-pinned image builds. The new
health tests are included in the existing Jest test command.

Before approving production rollout, verify in GitHub settings:
- branch protection/ruleset for `main`, required CI checks, no force pushes,
  and restricted bypass;
- production environment approval and deployment branch restriction to
  `main`;
- deployment workflow concurrency keyed to the production environment;
- OIDC trust policy restricted to the exact repository and protected
  production environment/ref;
- least-privilege build/publish role and separate instance SSM execution role;
- SSM command history/read permissions and ECR/S3 permissions scoped to
  required resources only.

No live AWS permissions or secrets were changed by this branch.

## Migration implications

No migration was added or executed. Existing migrations are MySQL DDL and
must be treated as potentially non-transactional/non-reversible. Any future
release requiring a schema change must use expand-and-contract: add nullable
columns/tables/indexes first, deploy code compatible with old and new schema,
backfill separately with checkpoints, then remove old schema only in a later
release after compatibility is proven.

## Safe verification sequence

1. Run backend lint, typecheck, and Jest tests, including the new health tests.
2. Build the backend image and inspect the effective API and worker health
   commands.
3. Run Compose validation and a disposable MySQL/Redis startup test.
4. Inject database unavailable, Redis unavailable, worker queue unavailable,
   candidate API failure, candidate worker failure, migration failure, and
   Nginx cutover failure in an isolated test host.
5. Verify each failed candidate leaves the old upstream and old release
   healthy, and that rollback never removes the shared Redis volume.
6. Only after those gates pass, request a separately approved production change.

## Rollback

For the health/startup code changes, revert the application image to the prior
immutable digest if readiness regresses. For any future blue-green release,
restore the previous upstream pointer atomically, run `nginx -t`, reload Nginx,
and verify the previous release's API health. Do not run reverse migrations
unless a specific migration has an independently reviewed and tested down
plan. Preserve the DB and Redis data volumes.
