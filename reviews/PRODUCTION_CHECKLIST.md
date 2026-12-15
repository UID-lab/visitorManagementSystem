# Production acceptance checklist

## Phase 1 — Before provisioning

- [ ] Operator approved Mumbai account, CIDRs, service sizing, budget and exact Terraform plan.
- [ ] State is private, encrypted and locked. Existing state ownership and all changes were reviewed.
- [ ] EC2 uses SSM with no public SSH, MySQL, Redis or app ports. Bootstrap has no inbound HTTP by default.
- [ ] RDS is private and TLS-enforced. Schema and database grants are phase-specific.
- [ ] Secrets Manager and approved access controls are in place. Migration credentials are separate.

## Phase 2 — Restricted bootstrap acceptance

- [ ] Fresh ARM64 images pass CI build, security scans, Compose startup and health checks.
- [ ] Verify SSM deployment, release digest, first Super Admin and all relevant roles.
- [ ] Test synthetic individual and group booking, foreign visitors, approvals and rejection, QR scan, gates, badge printing, reports and roll-call.
- [ ] Verify evidence access rules, no bootstrap email or public password recovery, and deny HTTP outside approved tester networks.
- [ ] Rehearse controlled reboot, backup restore and compatible-release rollback on authorized test data. Record observed recovery time.
- [ ] Run isolated synthetic load with p95 ordinary reads under 500 ms, request errors below 1%, and complete visitor lifecycles. Record sample duration, failures, throughput, CPU/memory, RDS and queue age.

## Phase 3 — Before live enablement

- [ ] Stop bootstrap and replace its proxy with ACME-only configuration before widening ingress.
- [ ] DNS and TLS are approved. Test HTTPS, HTTP redirect, certificate renewal, browser camera and expected app origins.
- [ ] Separate live DB and runtime secret, first admin, tenant scoping and short-lived signed S3 access validated.
- [ ] SES production access, approved sender, verified recipient workflow, SNS delivery, queue DLQs and alarms validated.
- [ ] Data owner approved retention, historical migration and access policies. Preserve original evidence.
- [ ] GitHub production approval and tested rollback verified. Change owner authorized live operation.
