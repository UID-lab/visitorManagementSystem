# Phased Rollout Plan

## CI/CD pipeline (summary; full definition in `.github/workflows/ci.yml`)

1. **lint-typecheck** — ESLint + `tsc --noEmit` (fail fast, ~1 min).
2. **test** — unit + integration tests against ephemeral MySQL 8 + Redis (services in the runner); migrations run as part of the job so migration breakage is caught pre-merge.
3. **security** — `npm audit --audit-level=high`, Trivy filesystem scan.
4. **build-push** (on push to main/develop) — OIDC-assumed AWS role (no static keys), build multi-arch image, push to ECR (scan-on-push), register new task definitions, rolling ECS deploy with deployment circuit breaker + auto-rollback (100% min-healthy).
5. **load-test** (main only) — k6 smoke run against staging after deploy.

Artifact promotion: `develop` → staging (ECS staging cluster), `main` → prod. Prod deploys are ECS rolling with 100% minimum healthy percent; emergency rollback is one `aws ecs update-service --task-definition <previous>`.

## Phase 1 — MVP (6 weeks, 1 pilot branch)

**Scope**: branches/departments/gates/hosts setup, RBAC (local auth), walk-in registration with photo + ID upload + phone OTP, QR check-in/check-out, badge printing, host pre-registration, host-only approval, host notification (email), audit log, health endpoint + CloudWatch.

**Definition of done (pilot)**: reception at one branch runs a full day paperless; 100% of check-ins < 8s wall-clock including badge; zero lost check-ins during a forced SES outage (graceful degradation verified).

## Phase 2 — Core expansion (4 weeks, all branches)

Multi-branch rollout in waves of 3 branches; auto-approve rules + approver role + escalation; watchlist/blacklist; repeat-visitor recognition; SMS OTP + SMS invite via SNS; reports (footfall, host-wise, overstays) + CSV; read replica wired to reports; k6 500-VU test passing SLOs in staging.

## Phase 3 — Advanced (6 weeks)

Appointments + meeting rooms + recurring visits; group/vendor visits with shared QR; assets & vehicle tracking; NDA e-signature + health declaration; PDF exports; emergency mode + roll-call + WebSocket presence; notification center + webhooks; SSO (SAML/OIDC); advanced dashboards.

## Phase 4 — Hardening & compliance (4 weeks)

DPDP/GDPR erasure jobs + retention policy automation + backup/restore drill (35-day window, erasure re-run after restore); DR game day (Multi-AZ failover, ALB drain, DLQ replay); pen test + OWASP Top 10 remediation; runbooks; on-call rotation.

## Rollback / risk controls

- ECS circuit breaker auto-rollback on failed deployment.
- Forward-only migrations; every migration has a rehearsed manual undo script (reviewed, not applied automatically).
- Feature flags for emergency mode, SSO, and auto-approve rules so risky features can be dark-launched per branch.
- Pilot branch runs in parallel with the paper register for week 1; paper is the fallback of record if a Sev-1 occurs.
