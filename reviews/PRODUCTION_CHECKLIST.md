# Production acceptance checklist

## Phase 1 — Before provisioning

- [ ] Operator approved Mumbai account, CIDRs, service sizing, budget and exact Terraform plan.
- [ ] State is private, encrypted and locked. Existing state ownership and all changes were reviewed.
- [ ] EC2 uses SSM with no public SSH, MySQL, Redis or app ports. Bootstrap has no inbound HTTP by default.
- [ ] RDS is private and TLS-enforced. Schema and database grants are phase-specific.
- [ ] Secrets Manager and approved access controls are in place. Migration credentials are separate.

## Phase 2 — Restricted bootstrap acceptance

- [ ] Fresh ARM64 images pass CI build, security scans, Compose startup and health checks.
- [ ] Verify approval for the exact main SHA, a successful publish job, immutable ARM64 ECR digests, the checksummed S3 bundle, and SSM completion with exit code zero. Confirm the host health check and first synthetic Super Admin through the private SSM tunnel.
- [ ] Test synthetic individual and group booking, foreign visitors, approvals and rejection, QR scan, gates, badge printing, reports and roll-call.
- [ ] Verify evidence access rules, no bootstrap email or public password recovery, and deny HTTP outside approved tester networks.
- [ ] Rehearse controlled reboot, backup restore and compatible-release rollback on authorized test data. Record observed recovery time.
- [ ] Run isolated synthetic load with p95 ordinary reads under 500 ms, request errors below 1%, and complete visitor lifecycles. Record sample duration, failures, throughput, CPU/memory, RDS and queue age.

## Phase 3 — Before live enablement

- [ ] Stop bootstrap and replace its proxy with ACME-only configuration before widening ingress.
- [ ] Confirm the existing DNS provider points `www.hatsoff-training.co.in` to `16.4.16.104`. Verify the ACME challenge path, TLS certificate names and chain, HTTPS redirect, renewal timer, and Certbot reload hook. Verify the approved CORS and password reset origins and browser camera access.
- [ ] Verify private RDS connectivity with certificate and hostname validation. Check separate bootstrap and live schemas, migration and runtime users, Secrets Manager values, backup availability, and first-admin initialization. Verify tenant scoping and short-lived signed S3 access.
- [ ] Verify the Mumbai SES sender and DKIM, approved production access, and mailbox simulator delivery, bounce, and complaint events over SNS and SQS. Check queue age, retries, and dead-letter alarms. Keep external email disabled during bootstrap.
- [ ] Data owner approved retention, historical migration and access policies. Preserve original evidence.
- [ ] Check CloudWatch EC2 status, memory and disk, RDS connections and latency, application health, SQS age, and SES failures. Confirm alert routing reaches the operator.
- [ ] Verify employee directory layout on desktop and mobile. Exercise create, edit, deactivate, and bulk import with synthetic accounts. In live mode, use an approved test mailbox to exercise a one-time password reset. Confirm the last Super Admin retains access.
- [ ] Verify live HTTPS health and perform an authorized synthetic smoke test. Record the release SHA, application health, and compatible rollback target before accepting live operation.
