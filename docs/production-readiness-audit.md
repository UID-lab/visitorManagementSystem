# HATSOFF production readiness audit

## Baseline and scope

The original repository checkout is the work location. This branch starts at `05a6eb10` from the earlier Bangalore work. The base uses React/Vite, NestJS/TypeORM, MySQL, Redis, Nginx/Compose, SQS, and GitHub Actions. GitHub reports draft PR #15 open on `hatsoffVms` at `05a6eb10` against `main`. Its published head passed Compose startup, MySQL 8.0 and 8.4, security, Terraform and image jobs. The AWS deployment jobs were skipped. Those checks cover the published head only.

Earlier edge templates are archived in `infra/legacy-edge` for state review. Use [the production runbook](production-runbook.md) and `infra/terraform/environments/production` for this assignment. Obtain a read-only inventory and check existing state ownership before planning. Never point the new state at an existing environment as a shortcut.

| Priority | Evidence and required result | Status and risk |
|---|---|---|
| P0 | The previous workflow published and deployed under one role and could select a staging deployment from the feature branch. | Replaced with main-only gated publication, manual protected production deployment, scoped role trusts and serialized release/rollback. Hosted OIDC, controls and AWS execution require operator validation. |
| P0 | Live prerequisites include backup/restore, authenticated HTTPS, SES domain/sandbox, identity-image access and budget approval. | Open. Without verified infrastructure, data-retention approval, business acceptance and a restore drill, release is a no-go. |
| P0 | Trivy flags public outbound TCP 443 as AWS-0104 (critical). | Replaced the unrestricted rule with a required, validated IPv4 destination allowlist. The Terraform scan passed with its high/critical gate active. The approved destination inventory and AWS connectivity checks remain prerequisites. |
| P1 | The legacy Terraform uses ARM Amazon Linux, CloudFront/WAF and smaller RDS. | The production root now defaults to ARM64 Ubuntu 24.04 on t4g.large and private Single-AZ MySQL 8.4 on db.t4g.medium. Instance sizes, disk capacity, backups, CPU architecture and release timeout are configurable. Native CI runners have an image job for each architecture. Regional instance/engine offerings and IAM/KMS grants require an approved plan. |
| P1 | Earlier mail used SMTP. Release had no provider outcomes. | SES v2 uses the instance credential chain and retains optional SMTP. SES → SNS → SQS records delivery, bounce and complaint by provider ID in MySQL. Provider acceptance remains distinct from delivery. No real send or sandbox verification performed. |
| P1 | Gate and reminder notifications can still be lost between a database commit and SQS publication. Daily reports and resets retain their existing delivery boundaries. | Visitor passes use the existing transactional outbox. Check-in, checkout and reminders now commit their SQS outbox rows in the same transaction, with stable IDs and per-recipient durable delivery receipts. Daily reports, reset emails, and the nonfunctional screening job retain existing boundaries. Crash recovery and redrive still need an isolated rehearsal. SES acceptance just before a crash can duplicate an email before the receipt commits. |
| P1 | Existing identity proofs reside in MySQL and are subject to privacy and migration controls. | New captures queue S3 archival with random persistent keys and checksum-protected writes. Original BLOBs are retained. Bounded backfill is isolated and dry-run by default. The read-only retention review accepts an operator-defined cutoff and returns aggregate counts. Production backfill and any retention enforcement need privacy approval, legal-hold rules and a restore drill. |
| P1 | One host and one RDS primary have single points of failure. | Host locks and digest releases are implemented. Rollback allows previously healthy revisions only when the migration fingerprint matches. AWS recovery and rollback have not been exercised. Downtime is possible. |
| P1 | The EC2 profile is shared with containers using IMDSv2 hop limit 2. | Scoped prefixes, queue resources and sender conditions reduce exposure. EC2 egress is limited to approved HTTPS destinations and private RDS MySQL. A compromised container may still use the instance role. A dedicated role boundary and egress controls need security acceptance. |
| P1 | CloudWatch readiness requires node metrics, application log collection, p95 and business alert wiring. | Queue age, DLQ, EC2 health, memory, CPU credits and RDS storage alarms are defined. Bootstrap configures host memory and root disk metrics. The API and worker use a 30-day CloudWatch Logs group. Log metrics cover API p95, API errors, SES failure outcomes and outbox publishing errors. Added host root disk, RDS CPU and EventBridge SSM failure alerting. Verify log and alarm delivery, calibrate thresholds and configure TLS expiry monitoring before go-live. |
| P2 | The old k6 script assumed a nonexistent route and used fake check-in tokens. | Added a loopback-only synthetic registration/gate/report/approval workload. Lab results are illustrative. Capacity at 25–100 VUs and longer runs needs an isolated, sized test. |
| P2 | Existing API auth uses JWT plus Redis revocation; access gates apply tenant/branch scoping. | Existing HTTP permission checks remain in use. Refresh rotation now consumes tokens atomically and rejects the family after replay, including associated access tokens. HTTP tests cover concurrent reuse, independent sessions, branch restrictions and scoped image reads. Browser behavior, origin throttling and live presigned access still need acceptance. |
| P3 | The working copy has pre-existing tracked dependency-file changes. | Preserved. Validate clean installs from lockfiles. Remove tracked vendored packages only as a separate approved cleanup. |

**Provision decision:** no-go until an authorized account owner reviews the accurate plan, state separation, regional offerings and costs. **Deploy decision:** no-go until P0/P1 owners resolve or formally accept the applicable issues, then pass go-live checks. The feature is intentionally local and release flags remain opt-in.

## Validation evidence

| Check | Result |
|---|---|
| Baseline at `05a6eb10`, Node 24.22.3 and locked npm installs | Backend lint/build and 20 unit tests passed. Frontend build and 30 tests passed. Local and production Compose configuration parsed. |
| Local branch, Node 24.22.3 | Backend lint/build and 22 unit tests passed, including the updated SES message-ID contract. Frontend build and 30 tests passed. The password-mail timeout warning in the unit run comes from a simulated failure. |
| Database migration and HTTP integration | MySQL 8.0.46 and a separate, freshly initialized MySQL 8.4.13 lab each completed the migration and all 20 HTTP integration tests. The MySQL 8.4 lab does not establish RDS/TLS or instance availability in the deployment account. |
| Infrastructure and release static checks | Terraform 1.11.4 `fmt -check`, `init -backend=false -lockfile=readonly` and `validate` passed for the legacy root, bootstrap, and production. Actionlint 1.7.7, shell syntax, and both Compose config checks passed. Four mocked Terraform tests verified the approved TCP/443 rule and rejected unrestricted, oversized, and empty allowlists. AWS planning and host release remain untested. |
| Secret and dependency checks | Gitleaks found no secrets in the changed source and config snapshot. `npm audit --omit=dev` reported three moderate backend entries covering TypeORM and two transitive packages, with no high or critical entries. The frontend reported zero. Review the proposed major dependency update separately. |
| HTTP, mail and performance | The local Swagger smoke verified all 38 documented operations with an isolated API, synthetic data and Mailpit. See the isolated load results below. Queue metrics, CPU, memory, storage growth and long-run behavior were not measured. Results are for a local lab. |
| Image and deployment checks | Trivy’s production Terraform scan returned zero high or critical findings. Public ARM64 base scans found 12 high in Alpine, 66 high and one critical in Nginx, and 10 high in the previous Redis base. The 7.4.12 Redis Alpine base still had seven high findings, so production Redis now builds from that pin, upgrades packages, and has an independent fail-closed image scan before publishing. Final rebuilt API, web and Redis images still require fresh image scans. Both Compose configurations parsed. The API build ran out of Docker storage while extracting the pinned Node base. The web build ran out of space during the Alpine runtime package upgrade. A temporary build-only CA mount resolved the runner’s package trust error. Fresh-image startup and image scans still need a Docker runner with sufficient storage. Hosted CI, SSM release/rollback, AWS availability, end-to-end KMS/SES and business acceptance remain open. |

## Authentication and sensitive-data review

| Surface | Verified behavior and open items |
|---|---|
| Local sign-in and password recovery | Password matching uses Argon2 with a fallback hash for missing accounts, and the recovery request follows a neutral response. Local HTTP smoke covered request, administrator authorization, email link and single-use completion. Validate production ingress throttling and sender permissions. |
| Refresh, workspace and logout | Refresh rotation is atomic, keeps the session family, and revokes its access and refresh tokens after replay. Concurrent replay and independent session coverage run against real Redis. Workspace access uses current account status and version. Logout revokes the presented pair. Existing pre-upgrade tokens expire normally. |
| MFA endpoint | The OTP verifier exists, but the local account workflow does not issue or complete a staff MFA session. Validate a full enrollment and recovery design before enabling MFA on production staff accounts. |
| Tenant and branch access | Employee administration uses branch scope. Directory and approval views have scoped HTTP tests. The image handler checks tenant and either branch directory access or an actionable assigned step before writing the identity-read audit record and returning a JPEG or signed S3 link. An end-to-end AWS signed-link authorization and audit drill is still pending. |
| Backup and privacy | Retention review is aggregate and read-only. Rehearse RDS point-in-time recovery and recovery of versioned S3 objects alongside the application encryption key. Keep evidence purge, legal-hold exceptions, and historical backfill paused pending data-owner approval. |


## Isolated capacity smoke

The tests ran against a loopback Nest API, a disposable MySQL schema, Redis, LocalStack and Mailpit. Each simulated client had a loopback source address. The checks require finished iterations, at least one completed visitor lifecycle, less than 1% request errors and ordinary-read p95 below 500 ms.

| Concurrent VUs | Sample window | Requests | Completed visitor lifecycles | Ordinary p95 / p99 | Errors |
|---|---:|---:|---:|---:|---:|
| 5 | 30 s | 190 | 16 | 77.16 / 154.25 ms | 0 |
| 25 | 30 s | 928 | 79 | 47.92 / 95.01 ms | 0 |
| 50 | 30 s | 1,766 | 149 | 191.07 / 316.63 ms | 0 |
| 100 | 45 s | 5,024 | 421 | 358.75 / 659.91 ms | 0 |

The initial runs exposed a MySQL lock-order deadlock and shared-IP throttling. Check-in now takes its exclusive lock on the visit row only. A 100-user run immediately after smaller runs still reported 72 failed requests. The clean 100-user repeat with a fresh loopback pool reported zero throttles and zero server errors. This is short-run functional evidence. Obtain sustained results on the approved EC2/RDS sizing with representative traffic, queues and provider latency before using these figures for capacity planning.


## Restricted bootstrap and HTTPS cutover verification

- **Application:** Node.js build and lint passed, with 29 backend unit tests, 30 frontend tests and 20 MySQL 8.0 HTTP integration tests on this revision. The prior readiness revision also passed the MySQL 8.4 integration run. In a separate synthetic schema the first Super Admin command created one administrator, then rejected a second initialization of the same tenant.
- **Origin/access:** Nginx syntax passed for the bootstrap, ACME-only and live configurations. With a local synthetic upstream and test certificate, bootstrap proxied health and denied password recovery, ACME-only denied app traffic, and the live proxy returned HTTPS health and redirected HTTP.
- **Infrastructure:** Terraform formatting, initialization and validation passed. Eight offline mocked Terraform tests cover HTTPS egress, default SSM-only bootstrap, restricted HTTP and the live ingress transition. Trivy found zero high or critical IaC findings in bootstrap and live mode. Actionlint and Compose configuration checks passed.
- **P0 — release images and actual deployment:** The fresh Docker build failed inside the runner with `no space left on device` before images completed. A clean runner must build and scan the approved ARM64 images, run startup against those images, and publish the exact digests. Verify SSM and EIP access in the account after approval.
- **P0 — live activation:** The approved plan, company DNS, publicly trusted certificate and renewal, SES production access and the live authorization/restore rehearsal remain external acceptance gates. No live AWS calls or resource changes were made.
- **P1 — operating controls:** Verify automatic alert delivery, physical badge printing and browser camera behavior at the site. Approve the privacy/retention trade-offs and exercise delivery and dead-letter recovery before handling real data.

### Files changed for the bootstrap deployment

| Location | Changes |
|---|---|
| `infra/terraform/environments/production/` | Added `access.tf`; updated `main.tf`, `bootstrap-host.sh`, `observability.tf`, `terraform.tfvars.example` and ingress/egress tests. |
| `infra/deploy/` and `compose.production.yml` | Added bootstrap, ACME-only, shared upstream and live Nginx configurations plus a bootstrap runtime secret example. Updated `release.sh`, the live runtime example and Compose mode wiring. |
| `.github/workflows/` | Updated CI, protected deploy/rollback and Terraform plan workflows with bootstrap/live mode handling. |
| `backend/src/` | Added the deployment-mode helper and updated production config, mail, queue producer/worker, visitor creation and recovery. Added `backend/test/restricted-bootstrap.spec.ts`. |
| `README.md`, `docs/`, `reviews/` | Updated the active operator guides and added `reviews/PRODUCTION_CHECKLIST.md`. |
| `infra/legacy-edge/` | Moved the retired edge Terraform roots and legacy console/Nginx templates out of the active deployment path. No AWS resources were deleted. |

## Final encryption and edge review

- Active Terraform roots, deployment scripts, and GitHub Actions were checked for edge distribution, WAF, ACM, hosted DNS, load-balancer and origin-token dependencies. The old edge templates remain outside the active roots for state review.
- Fresh deployments use service-managed RDS and Secrets Manager keys, the account EBS default key, and SSE-S3 on state and release buckets. The historical CMK name and address remain stable. Retain legacy assignments by setting `preserve_existing_customer_encryption=true` when reviewing existing state. Terraform prevents deletion of the protected storage, compute, secrets and key resources. The plan guard also identifies proposed changes to their encryption settings.
- The dedicated evidence and SNS keys remain. Original MySQL evidence retains application-level encryption. No encrypted AWS resource, key, state, or visitor data was altered.
- Final offline verification passed 10 Terraform tests, formatting and provider validation, both mode-specific high/critical Trivy IaC scans, workflow validation, production Compose configuration and the encryption-plan guard fixture. The Node.js run passed 29 backend unit tests, 20 MySQL HTTP integration tests, and 30 frontend tests.
- Actual SSM/EIP reachability, live HTTPS and renewal, SES, S3/KMS, backup restoration, and release/rollback remain AWS acceptance tasks. The local Docker daemon still lacks the disk needed to build and start fresh images.

## Same-day bootstrap HTTPS review

- The temporary TCP/443 egress opt-in defaults to false and Terraform rejects it in live mode. An opted-in bootstrap can plan with an empty CIDR set. Standard bootstrap and live plans require the operator's real restricted HTTPS ranges. HTTPS egress does not widen ingress or the RDS-only MySQL rule.
- The Elastic IP endpoint exposes a bootstrap notice and health probe only, behind the approved tester CIDRs. The application and login are available through SSM loopback. Local Nginx tests confirmed direct login was rejected, even with a forged forwarding header, while loopback access worked.
- Bootstrap retains access to the runtime secret and release artifacts. Application mail, SQS and evidence processing stay disabled. The instance role also omits SQS permissions during bootstrap.
- Offline Terraform initialization, validation and 14 tests passed, including a full mocked bootstrap plan with ARM64, private RDS, ECR, OIDC and SSM assertions. Actionlint and both production Compose modes passed. Trivy passed both restricted configurations and reported its expected AWS-0104 finding for the explicit opt-in. No scanner policy was changed.
- Account acceptance still needs the reviewed AWS plan, an approval for the temporary egress, confirmation of the protected GitHub environments and read-only plan role, and a fresh bootstrap rehearsal. Publication remains restricted to approved main commits and is separate from provisioning.
