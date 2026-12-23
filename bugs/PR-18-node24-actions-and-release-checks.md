# PR #18 — Maintain Node 24 CI actions and harden production release checks

## Bug

Run #76 produced nine Node.js 20 deprecation warnings across six Actions; SSM delivery/polling was unbounded and did not require a zero exit code plus healthy JSON.

## Root cause

Actions were pinned to Node 20 releases; the release dispatcher lacked bounds and result checks.

## Fix

Pinned Node 24 Action releases across CI/production/infra-plan workflows; bounded SSM delivery/polling, required zero exit plus healthy JSON, reported command IDs and safe failure metadata; Certbot reload hook and runbook updates.

## Affected files

- `.github/workflows/ci.yml`
- `.github/workflows/deploy-production.yml`
- `.github/workflows/terraform-plan.yml`
- `infra/deploy/release.sh`
- `infra/deploy/run-production-release.sh`
- `infra/deploy/test-release-dispatch.py`
- `reviews/CI_CD.md`
- `reviews/DEPLOYMENT_RUNBOOK.md`
