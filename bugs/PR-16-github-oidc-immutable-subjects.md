# PR #16 — Fix production GitHub OIDC trust for immutable subjects

## Bug

Production run #70 failed before ECR authentication.

## Root cause

IAM expected GitHub's old name-only OIDC subject; GitHub now issues immutable subjects.

## Fix

Updated production trusts to immutable subjects: publisher restricted to the immutable main-ref subject; deploy role requires the immutable production-environment subject plus exact main ref; preserved STS audience/permissions/protected gate; added trust-condition tests and SES/bootstrap docs.

## Affected files

- `infra/terraform/environments/production/main.tf`
- `infra/terraform/environments/production/tests/bootstrap-plan.tftest.hcl`
- `reviews/CI_CD.md`
- `reviews/DEPLOYMENT_RUNBOOK.md`
- `reviews/FIRST_APPLICATION_RELEASE.md`
