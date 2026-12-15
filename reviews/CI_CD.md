# Production GitHub Actions

1. Protect `main` and require current CI checks, code review and branch rules. The draft feature branch is for review. Publication and deployment run from approved main commits.
2. Create `production` and `infrastructure-review` environments. Restrict both to main and add independent reviewers where available. Record explicit release approval separately if environment reviewers are unavailable on your GitHub plan. Keep deployment and publication flags disabled during setup.
3. Create the GitHub OIDC provider in the AWS account. The Terraform publisher trust is scoped to the main ref, and deploy trust to the production environment. Use approved short-lived signed identities only.

| Where | Required values |
|---|---|
| Repository secrets | `BUILD_ROLE_ARN` from Terraform `build_role_arn`. |
| Repository variables | `PRODUCTION_ARCH` defaults to `arm64`. `API_REPOSITORY=hatsoff-blr-production-api`, `WEB_REPOSITORY=hatsoff-blr-production-web`, and `REDIS_REPOSITORY=hatsoff-blr-production-redis` are names from `ecr_repository_urls`, and `RELEASE_BUCKET` is the Terraform release bucket. Enable `PRODUCTION_PUBLISH_ENABLED` only after approval. |
| Production environment secret | `DEPLOY_ROLE_ARN` from Terraform `deploy_role_arn`. |
| Production environment variables | `INSTANCE_ID` from `instance_id`, `RELEASE_DOCUMENT` from `release_document`, `PRODUCTION_RELEASE_MODE` and `PRODUCTION_DEPLOY_ENABLED`. Bootstrap uses mode `bootstrap` with no `PUBLIC_ORIGIN`. Live uses `live` and the exact approved HTTPS `PUBLIC_ORIGIN`. |
| Infrastructure review environment | Set `PLAN_ROLE_ARN`, state bucket, GitHub OIDC provider ARN, VPC CIDR, outbound HTTPS ranges, owner, cost center, and operations email. Supply `PRODUCTION_TF_SIZING` as a JSON object for approved non-default size overrides. Set `PRESERVE_EXISTING_CUSTOMER_ENCRYPTION=true` when reviewing an already provisioned environment that uses the historical customer key assignments. Set `PRODUCTION_RELEASE_MODE`, optional `BOOTSTRAP_TESTER_CIDRS` (JSON array), and `BOOTSTRAP_ALLOW_PUBLIC_HTTPS_EGRESS=true` only for an approved bootstrap plan. For an opted-in bootstrap plan, set `ORIGIN_HTTPS_EGRESS_CIDRS=[]` or omit it. Set the flag to `false` and provide real CIDRs for live. Also configure `SES_DOMAIN` and `SES_SENDER_EMAIL` consistently with the plan. Enable `PRODUCTION_PLAN_ENABLED` only after approval. |

The infrastructure-review role is created separately by an AWS administrator. Trust `repo:UID-lab/visitorManagementSystem:environment:infrastructure-review` with audience `sts.amazonaws.com`, and grant read-only planning access plus state and lockfile access. Confirm the two GitHub environments restrict deployments to protected main.

Use **Actions → Production release → Run workflow**. Choose **main**, the exact green and published full commit SHA, either `deploy` or `rollback`, and check the backup/schema review box after approval. SSM completion and origin checks must pass. Live also checks the external HTTPS endpoint. The protected environment, concurrent action group and host lock serialize the work. Rollback selects an installed healthy release with the same mode and compatible schema. Migrations are forward-only. The infrastructure plan workflow never applies changes.

Read the [operator runbook](DEPLOYMENT_RUNBOOK.md) before enabling any release flags.
