# Production GitHub Actions

1. Protect `main` and require current CI checks, code review and branch rules. The draft feature branch is for review. Publication and deployment run from approved main commits.
2. Create `production` and `infrastructure-review` environments. Restrict both to main and add independent reviewers where available. Record explicit release approval separately if environment reviewers are unavailable on your GitHub plan. For this rollout, keep publishing enabled and deployment disabled until a verified bundle and bootstrap preflight are ready.
3. Create the GitHub OIDC provider in the AWS account. Use the immutable GitHub OIDC subjects below for the publisher and deployment roles. Use approved short-lived signed identities only.

| Where | Required values |
|---|---|
| Repository secrets | `BUILD_ROLE_ARN` from Terraform `build_role_arn`. |
| Repository variables | Set `PRODUCTION_ARCH=arm64` for the deployed `m6g.large`. `API_REPOSITORY=hatsoff-blr-production-api`, `WEB_REPOSITORY=hatsoff-blr-production-web`, and `REDIS_REPOSITORY=hatsoff-blr-production-redis` are names from `ecr_repository_urls`, and `RELEASE_BUCKET` is the Terraform release bucket. Keep `PRODUCTION_PUBLISH_ENABLED=true` and `PRODUCTION_DEPLOY_ENABLED=false` for this rollout. Leave `PRODUCTION_PLAN_ENABLED` false or unset unless the optional plan role is configured and approved. Job-level checks read these flags before an environment is assigned. |
| Production environment secret | `DEPLOY_ROLE_ARN` from Terraform `deploy_role_arn`. |
| Production environment variables | `INSTANCE_ID` from `instance_id`, `RELEASE_DOCUMENT` from `release_document`, and `PRODUCTION_RELEASE_MODE`. Keep `PRODUCTION_RELEASE_MODE=bootstrap` with no `PUBLIC_ORIGIN` for this rollout. Live uses `live` and `PUBLIC_ORIGIN=https://www.hatsoff-training.co.in`. |
| Infrastructure review environment | Set `PLAN_ROLE_ARN`, state bucket, GitHub OIDC provider ARN, VPC CIDR, outbound HTTPS ranges, owner, cost center, and operations email. Supply `PRODUCTION_TF_SIZING` as a JSON object for approved sizing, existing AMI and subnet pins, and verified SES delivery options. Set `PRESERVE_EXISTING_CUSTOMER_ENCRYPTION=true` when reviewing an already provisioned environment that uses the historical customer key assignments. Set `PRODUCTION_RELEASE_MODE`, optional `BOOTSTRAP_TESTER_CIDRS` (JSON array), and `BOOTSTRAP_ALLOW_PUBLIC_HTTPS_EGRESS=true` only for an approved bootstrap plan. For an opted-in bootstrap plan, set `ORIGIN_HTTPS_EGRESS_CIDRS=[]` or omit it. Set the flag to `false` and provide real CIDRs for live. Also configure `SES_DOMAIN` and `SES_SENDER_EMAIL` consistently with the plan. The plan job reads `PRODUCTION_PLAN_ENABLED` at repository scope. |

For the provisioned Mumbai instance, begin `PRODUCTION_TF_SIZING` with `{"origin_instance_type":"m6g.large","origin_architecture":"arm64"}` and add the sizing and pins confirmed from the existing deployment. The plan workflow is restricted to main. Before merging a reconciliation PR, run the authenticated plan from the approved workstation using the private inputs and existing backend as described in the [first-release guide](FIRST_APPLICATION_RELEASE.md).

## Immutable GitHub OIDC claims

Use the existing GitHub OIDC provider as the federated principal and `sts:AssumeRoleWithWebIdentity` as the action. Use `StringEquals` for both `token.actions.githubusercontent.com:aud` (value `sts.amazonaws.com`) and `token.actions.githubusercontent.com:sub` (exact value below).

| Role | Exact subject | Additional `StringEquals` condition |
|---|---|---|
| Publisher from protected main | `repo:UID-lab@230391551/visitorManagementSystem@1486781935:ref:refs/heads/main` | None |
| Deployment with the protected `production` environment | `repo:UID-lab@230391551/visitorManagementSystem@1486781935:environment:production` | `token.actions.githubusercontent.com:ref = refs/heads/main` |
| Optional planning with the protected `infrastructure-review` environment | `repo:UID-lab@230391551/visitorManagementSystem@1486781935:environment:infrastructure-review` | None |

The publisher runs on pushes to `main`. The deployment workflow runs on `main` with the protected `production` environment, so its token supplies both the environment subject and branch ref. [AWS IAM condition keys for GitHub](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html#condition-keys-wif)

The optional plan role is managed outside this Terraform root. If it exists, review its trust in AWS and have an authorized administrator update only the subject if needed. Keep its read-only planning permissions and scoped backend state and lockfile access. If it is unset, keep the plan workflow disabled and use the authenticated workstation plan. Restrict both environments to protected main. The edge infrastructure examples are historical and are outside the active production workflow.

## Publication verification and recovery

Trivy scans the single-platform OCI layouts for API, web, and Redis. The publish job checks the scanned manifest, configuration, layers, and architecture before copying each manifest to ECR with digest preservation. The immutable commit tag must resolve to the exact scanned manifest digest. The S3 release bundle contains the three verified digest references and is written once with a SHA-256 checksum.

- After a partial ECR upload, use **Re-run failed jobs** while the scanned artifact is still available. This reuses the same artifact. Images that match are reused and missing ones are copied. A copy failure is safe to retry, including when ECR stored the image before the client lost its response.
- If an immutable tag contains different bytes, leave the tag and image in place. Use a new reviewed main commit with a new tag. The partial API upload from run #73 belongs to its original SHA. A rerun of #73 still uses the old code.
- If the S3 object already exists, the retry accepts it only when its checksum is proven equal. The publisher can read and write objects only under the release bucket’s `releases/*` prefix so it can check an existing bundle on retry. On a read denial or checksum mismatch, leave the object untouched. Ask an authorized operator to inspect the stored checksum and bundle alongside the three ECR digests. Use a new reviewed revision for a fresh successful publication if the retry cannot be verified under current permissions. Never overwrite the bundle or delete images to retry.
- On the approved main run, confirm all three ECR tags are present and that the saved bundle names those exact digests. From an authorized read-only session, verify the S3 SHA-256 and check `architecture`, `revision`, and `images.env` before opening the deployment window. A green PR run scans images and tests publication logic without accessing ECR or S3.

### AWS policy checklist for the publisher

Review **IAM → Roles → hatsoff-blr-production-github-build → Permissions**, using the existing Terraform binding `aws_iam_role_policy.build`. Apply only the separately approved in-place policy change. In **S3 → existing release bucket → Properties → Default encryption**, confirm the deployed encryption matches the private Terraform inputs. Keep the default encryption and existing bucket policy.

| Check | Exact permission and scope |
|---|---|
| Registry login | Keep `ecr:GetAuthorizationToken` on `*`, as required by ECR. |
| Skopeo push and tag verification | Keep `ecr:BatchCheckLayerAvailability`, `ecr:InitiateLayerUpload`, `ecr:UploadLayerPart`, `ecr:CompleteLayerUpload`, `ecr:PutImage` and `ecr:BatchGetImage` on the three existing ECR repository ARNs. The policy also retains `ecr:DescribeImages` on those repositories. Confirm their tag mutability remains `IMMUTABLE`. Layer downloads are handled by the separate instance role. |
| Conditional upload and checksum retry | Keep `s3:PutObject` and add `s3:GetObject` on `arn:aws:s3:::<release_bucket>/releases/*`. Get the bucket name from the existing Terraform `release_bucket` output. S3 authorizes `HeadObject` through `s3:GetObject`. No bucket listing, object deletion, or visitor evidence access is needed. |
| Release bucket with SSE-S3 (`AES256`) | No KMS permissions are needed for release objects. |
| Existing SSE-KMS release bucket | Keep the existing `kms:GenerateDataKey` for upload and `kms:Decrypt` for checksum readback on the already-assigned key only. Keep `kms:ViaService=s3.ap-south-1.amazonaws.com` and verify that the existing key policy permits the role through IAM delegation or an existing grant. The Terraform branch for this configuration is `preserve_existing_customer_encryption=true`. Do not change this setting just to grant IAM access. Review any drift in existing storage assignments separately. |

The deploy role `hatsoff-blr-production-github` keeps its existing scoped SSM access. The instance role `hatsoff-blr-production-instance` keeps its existing release download, ECR pull and bootstrap-secret access. No role trust, KMS key, bucket, ECR repository or encryption policy changes are required for this audit. [S3 HeadObject permissions](https://docs.aws.amazon.com/cli/latest/reference/s3api/head-object.html) · [ECR push permissions](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-push-iam.html)

Use **Actions → Production release → Run workflow**. Choose **main**, the exact full commit SHA whose main CI run and `publish` job both succeeded, either `deploy` or `rollback`, and check the backup/schema review box after approval. SSM must report success with exit code zero, and origin checks must pass. Live also checks the external HTTPS endpoint. The protected environment, concurrent action group and host lock serialize the work. Rollback selects an installed healthy release with the same mode and compatible schema. Migrations are forward-only. The infrastructure plan workflow never applies changes.

Read the [operator runbook](DEPLOYMENT_RUNBOOK.md) before enabling any release flags.


### Investigating a failed deployment

The workflow gives SSM 120 seconds to deliver a command. The existing document permits 420 seconds of execution by default, with a maximum of 840. The workflow poll budget is 1,020 seconds and each status call is bounded. Workflow concurrency and the host release lock serialize deployment and rollback.

For a failed or timed-out run, open **Systems Manager → Run Command → Command history** and find the logged command ID. The workflow logs status metadata and exit codes. Review remote output only in the authorized AWS session. If submission timed out before an ID was returned, find the command by instance and release time before dispatching again.

Confirm the command has reached a terminal state and check the host’s active release and migration state before retrying. If the migration fingerprint is unknown, investigate the database and backup before approving another action. A rollback requires a previously healthy installed release for the same mode and the same applied schema fingerprint. The rollback path skips migrations. GitHub continues to require a successful publish job for the selected main revision.
