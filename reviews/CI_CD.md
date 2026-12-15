# Production GitHub Actions

1. Protect `main` and require current CI checks, code review and branch rules. The draft feature branch is for review. Publication and deployment run from approved main commits.
2. Create `production` and `infrastructure-review` environments. Restrict both to main and add independent reviewers where available. Record explicit release approval separately if environment reviewers are unavailable on your GitHub plan. Keep deployment and publication flags disabled during setup.
3. Create the GitHub OIDC provider in the AWS account. The Terraform publisher trust is scoped to the main ref, and deploy trust to the production environment. Use approved short-lived signed identities only.

| Where | Required values |
|---|---|
| Repository secrets | `BUILD_ROLE_ARN` from Terraform `build_role_arn`. |
| Repository variables | Set `PRODUCTION_ARCH=arm64` for the deployed `m6g.large`. `API_REPOSITORY=hatsoff-blr-production-api`, `WEB_REPOSITORY=hatsoff-blr-production-web`, and `REDIS_REPOSITORY=hatsoff-blr-production-redis` are names from `ecr_repository_urls`, and `RELEASE_BUCKET` is the Terraform release bucket. Keep `PRODUCTION_PUBLISH_ENABLED`, `PRODUCTION_DEPLOY_ENABLED` and `PRODUCTION_PLAN_ENABLED` false or unset until each operation is approved. Job-level checks read these flags before an environment is assigned. |
| Production environment secret | `DEPLOY_ROLE_ARN` from Terraform `deploy_role_arn`. |
| Production environment variables | `INSTANCE_ID` from `instance_id`, `RELEASE_DOCUMENT` from `release_document`, and `PRODUCTION_RELEASE_MODE`. Bootstrap uses mode `bootstrap` with no `PUBLIC_ORIGIN`. Live uses `live` and the exact approved HTTPS `PUBLIC_ORIGIN`. |
| Infrastructure review environment | Set `PLAN_ROLE_ARN`, state bucket, GitHub OIDC provider ARN, VPC CIDR, outbound HTTPS ranges, owner, cost center, and operations email. Supply `PRODUCTION_TF_SIZING` as a JSON object for approved sizing, existing AMI and subnet pins, and verified SES delivery options. Set `PRESERVE_EXISTING_CUSTOMER_ENCRYPTION=true` when reviewing an already provisioned environment that uses the historical customer key assignments. Set `PRODUCTION_RELEASE_MODE`, optional `BOOTSTRAP_TESTER_CIDRS` (JSON array), and `BOOTSTRAP_ALLOW_PUBLIC_HTTPS_EGRESS=true` only for an approved bootstrap plan. For an opted-in bootstrap plan, set `ORIGIN_HTTPS_EGRESS_CIDRS=[]` or omit it. Set the flag to `false` and provide real CIDRs for live. Also configure `SES_DOMAIN` and `SES_SENDER_EMAIL` consistently with the plan. The plan job reads `PRODUCTION_PLAN_ENABLED` at repository scope. |

For the provisioned Mumbai instance, begin `PRODUCTION_TF_SIZING` with `{"origin_instance_type":"m6g.large","origin_architecture":"arm64"}` and add the sizing and pins confirmed from the existing deployment. The plan workflow is restricted to main. Before merging a reconciliation PR, run the authenticated plan from the approved workstation using the private inputs and existing backend as described in the [first-release guide](FIRST_APPLICATION_RELEASE.md).

The infrastructure-review role is created separately by an AWS administrator. Trust `repo:UID-lab/visitorManagementSystem:environment:infrastructure-review` with audience `sts.amazonaws.com`, and grant read-only planning access plus state and lockfile access. Confirm the two GitHub environments restrict deployments to protected main.

Use **Actions → Production release → Run workflow**. Choose **main**, the exact green and published full commit SHA, either `deploy` or `rollback`, and check the backup/schema review box after approval. SSM completion and origin checks must pass. Live also checks the external HTTPS endpoint. The protected environment, concurrent action group and host lock serialize the work. Rollback selects an installed healthy release with the same mode and compatible schema. Migrations are forward-only. The infrastructure plan workflow never applies changes.

Read the [operator runbook](DEPLOYMENT_RUNBOOK.md) before enabling any release flags.
