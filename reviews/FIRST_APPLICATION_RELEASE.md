# First HATSOFF VMS release on the existing Mumbai infrastructure

The current environment is in bootstrap mode. It uses the existing ARM64 `m6g.large` EC2 instance, Elastic IP, private MySQL RDS instance, ECR, S3, Secrets Manager, SSM, SES, SQS, CloudWatch, SNS, and two customer-managed KMS keys. Keep the current state backend, resource addresses, key assignments, and subnet indexes. No domain, public login, real visitor records, external email, or evidence processing are needed for this release.

```mermaid
flowchart LR
  A[Verify current account and backend] --> B[Review fresh Terraform plan]
  B --> C[Check host and bootstrap database through SSM]
  C --> D[Review protected main and immutable release]
  D --> E[Approve manual bootstrap deployment]
  E --> F[Check health and run synthetic acceptance over SSM]
```

## 1. Reconcile the existing Terraform workspace

On your Mac, use the original repository and the private directory used for the successful apply. Keep the original backend initialization and state ownership. Sign in using the approved AWS CLI profile. Enter the exact var file from the successful apply when prompted. If the earlier command used multiple var files, repeat the same arguments in the same order.

```bash
export AWS_PROFILE='your-approved-production-profile'
export AWS_DEFAULT_REGION=ap-south-1 AWS_REGION=ap-south-1
aws sso login --profile "$AWS_PROFILE"
aws sts get-caller-identity
repo="$(git rev-parse --show-toplevel)"
root="$HOME/.hatsoff-vms-deployment/production"
read -r -p 'Absolute path of the existing private tfvars file: ' tfvars
test -d "$root" && test -r "$tfvars"
terraform -chdir="$root" workspace show
instance_id="$(terraform -chdir="$root" output -raw instance_id)"
rds_endpoint="$(terraform -chdir="$root" output -raw rds_endpoint)"
release_bucket="$(terraform -chdir="$root" output -raw release_bucket)"
release_document="$(terraform -chdir="$root" output -raw release_document)"
```

Review and port the repository HCL changes into a secure copy of the previously applied source or into the private workspace. Preserve existing local changes. Never copy private tfvars, backend configuration, local state, plans, or secret values into the repository. If initialization is required, use the same backend flags as the successful apply and `-lockfile=readonly`. Do not migrate, reconfigure, import, move, refresh the state separately, or apply during review.

Set `deployment_mode = "bootstrap"`, `origin_instance_type = "m6g.large"`, and `origin_architecture = "arm64"` in the private inputs. Keep the previously approved egress, tester CIDRs, sizes, and encryption settings. Use `preserve_existing_customer_encryption = true` only if the already-deployed RDS, root volume, release bucket, or secrets use the legacy data key assignments. The two evidence and SNS keys exist independently of this toggle.

```bash
aws ec2 describe-instances --instance-ids "$instance_id" \
  --query 'Reservations[0].Instances[0].{Type:InstanceType,Arch:Architecture,AMI:ImageId,Subnet:SubnetId,AZ:Placement.AvailabilityZone}'
for address in aws_subnet.origin 'aws_subnet.rds[0]' 'aws_subnet.rds[1]'; do
  printf '\n%s\n' "$address"
  terraform -chdir="$root" state show -no-color "$address" |
    awk '$1 == "availability_zone" || $1 == "cidr_block" {print}'
done
aws ec2 describe-instance-types --instance-types m6g.large \
  --query 'InstanceTypes[0].{Architectures:ProcessorInfo.SupportedArchitectures,Burstable:BurstablePerformanceSupported}'
aws rds describe-db-parameters --db-parameter-group-name hatsoff-blr-production \
  --query "Parameters[?ParameterName=='require_secure_transport'].{Value:ParameterValue,Type:ApplyType,Source:Source}"
aws sesv2 get-configuration-set --configuration-set-name hatsoff-vms-production \
  --query 'DeliveryOptions'
account_id="$(aws sts get-caller-identity --query Account --output text)"
alerts_topic="arn:aws:sns:ap-south-1:$account_id:hatsoff-blr-production-alerts"
aws sns get-topic-attributes --topic-arn "$alerts_topic" --query Attributes.Policy --output text |
  jq '.Statement[] | {Sid,Principal,Action,Resource,Condition}'
```

- Pin `origin_ami_id` to the running AMI. Set `origin_availability_zone` and `origin_subnet_cidr` to the observed origin values. Set `rds_availability_zones` and `rds_subnet_cidrs` from the respective state indexes `[0]` and `[1]`. Copy values privately and preserve list order.
- RDS uses the API value `1` for enforced MySQL 8.4 TLS. At runtime, MySQL reports `ON`. Review any proposed parameter change and confirm TLS over both successful verified connections and rejected insecure connections. [AWS RDS documentation](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/mysql-ssl-connections.require-ssl.html)
- AWS provider 5.100.0 reads SES `DeliveryOptions` into state even if the HCL omitted the block. If SES returns options, set `ses_delivery_options` with its observed `tls_policy`, and set `max_delivery_seconds` or `sending_pool_name` only if present. Omit the object if SES returns null. A timeout must be 300–50400 seconds. Preserve an existing `REQUIRE` policy and stop for review if SES returns a value the provider cannot represent. SNS encryption, destination permissions, delivery/bounce/complaint routing, and suppression are still managed normally. [Pinned provider implementation](https://github.com/hashicorp/terraform-provider-aws/blob/v5.100.0/internal/service/sesv2/configuration_set.go)
- Get the alerts topic policy from the AWS console or approved local apply source and compare against the repository plan. Check that each principal, action, resource, and condition is unchanged. The repository assigns `AllowEventBridge`, `AllowCloudWatch`, and `AllowAccountRoot` statement IDs. Service principals can publish only to the alerts topic. The CloudWatch statement also checks the source account. Escalate any difference in the approved permissions.
- CPU credits apply only to burstable EC2 instances. If the previous configuration created the alarm on the `m6g.large`, the new plan will propose removing that alarm. The existing plan guard will block the deletion. Leave the alarm in place until that specific removal is independently reviewed and authorized. Release preparation requires no Terraform apply.

Run this plan with the existing backend and the normal refresh enabled. View the proposed actions locally. Use an approved local encrypted volume for ephemeral plan storage. Avoid public action logs or shared terminal recordings. Never upload or attach the plan.

```bash
(
  set -euo pipefail
  umask 077
  plan_dir="$(mktemp -d "$root/reconcile.XXXXXX")"
  trap 'rm -rf "$plan_dir"' EXIT
  terraform -chdir="$root" validate
  terraform -chdir="$root" plan -input=false -var-file="$tfvars" -out="$plan_dir/review.tfplan"
  terraform -chdir="$root" show -json "$plan_dir/review.tfplan" > "$plan_dir/review.json"
  jq -r '.resource_changes[]? | select(.mode == "managed" and .change.actions != ["no-op"]) | [.address, (.change.actions | join(","))] | @tsv' "$plan_dir/review.json"
  jq -e -f "$repo/infra/deploy/check-encryption-plan.jq" "$plan_dir/review.json" | jq -e 'length == 0'
)
```

Stop on changes to the EC2 instance, VPC, VPC subnets, EIP, RDS, S3 buckets, or keys that are unapproved, or on any replacements or destructive actions. A lifecycle protection error is a reason to correct the inputs. A passing guard allows a human review of remaining changes. If a guard fails solely because of an existing obsolete alarm, take that one alarm through separate authorization and rerun the full plan after any approved resolution.

## 2. Verify the host and bootstrap database

From the Mac, confirm no SSH or MySQL public ingress, and check that the sole allowed direct testing rule, if present, is HTTP for approved tester CIDRs. Prefer SSM for all acceptance testing.

```bash
aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$instance_id" \
  --query 'InstanceInformationList[0].{Ping:PingStatus,Agent:AgentVersion,OS:PlatformName}'
aws ssm describe-document --name "$release_document" \
  --query 'Document.{Status:Status,DefaultVersion:DefaultVersion,Parameters:Parameters[].Name}'
aws ssm start-session --target "$instance_id"
```

Use the following on the EC2 Session Manager shell. Expect `aarch64`, cloud-init status done, active services, a valid Nginx configuration and a parseable RDS CA bundle. Before the first release, the application health route need not exist.

```bash
uname -m
sudo cloud-init status --long
sudo systemctl is-active docker nginx amazon-cloudwatch-agent
sudo docker info --format '{{.Architecture}}'
sudo docker compose version
sudo nginx -t
sudo openssl crl2pkcs7 -nocrl -certfile /etc/hatsoff/rds-global-bundle.pem -out /dev/null
sudo stat -c '%a %U:%G' /etc/hatsoff/migration-bootstrap.env
sudo grep -qx 'DB_NAME=hal_vms_bootstrap' /etc/hatsoff/migration-bootstrap.env
```

In the Mac session, verify the bootstrap secret has a current version without retrieving any values.

```bash
bootstrap_secret="$(terraform -chdir="$root" output -json runtime_secret_arns | jq -er .bootstrap)"
aws secretsmanager describe-secret --secret-id "$bootstrap_secret" --query VersionIdsToStages
aws rds describe-db-instances --db-instance-identifier hatsoff-blr-production \
  --query 'DBInstances[0].{Status:DBInstanceStatus,Public:PubliclyAccessible,Encrypted:StorageEncrypted,Retention:BackupRetentionPeriod,LatestRestore:LatestRestorableTime,ParameterGroups:DBParameterGroups}'
```

If anything is missing, have the authorized DBA or secret custodian follow [Phase 1, steps 4 and 5](DEPLOYMENT_RUNBOOK.md#phase-1--new-infrastructure-only) for the isolated `hal_vms_bootstrap` schema and its two users. On the origin, check `mysql --version` before connecting. If the client is absent, obtain approval to install the Ubuntu `mysql-client` package through the existing HTTPS package path. Use `VERIFY_IDENTITY`, the exact RDS DNS endpoint and the installed RDS CA bundle. Save the bootstrap runtime secret with the keys from [runtime-bootstrap.env.example](../infra/deploy/runtime-bootstrap.env.example). Install `/etc/hatsoff/migration-bootstrap.env` as root-owned mode `0600` with a distinct, schema-scoped migration identity. The release helper fetches the runtime secret through the instance role. Keep cloud queues, storage and email fields unset for bootstrap. Do not run the demo seed or use the live database.

Using the approved MySQL client on the private path, run this twice, once as each DB user. Supply credentials through the password prompt outside a recorded session and follow your approved credential-handling procedure.

```bash
read -r -p 'RDS endpoint: ' endpoint
read -r -p 'Bootstrap database user: ' db_user
MYSQL_HISTFILE=/dev/null mysql --host="$endpoint" --user="$db_user" --password \
  --ssl-mode=VERIFY_IDENTITY --ssl-ca=/etc/hatsoff/rds-global-bundle.pem \
  --database=hal_vms_bootstrap \
  -e "SELECT DATABASE(), @@GLOBAL.require_secure_transport; SHOW SESSION STATUS LIKE 'Ssl_cipher'; SHOW GRANTS FOR CURRENT_USER();"
```

Expect a nonempty cipher, TLS enforced, and grants restricted to the isolated schema. If separately authorized to exercise refusal, use a TLS-required synthetic test identity with no privileges and no real password. Confirm RDS rejects `--ssl-mode=DISABLED` with error 3159.

## 3. Prepare GitHub and verify the release after approval

Follow [CI/CD configuration](CI_CD.md). Confirm `main` protection, required reviews and checks, and main-only `production` environment with independent approval. Keep `PRODUCTION_PUBLISH_ENABLED=true` and `PRODUCTION_DEPLOY_ENABLED=false` throughout publication and bootstrap preflight. Use `PRODUCTION_ARCH=arm64` and `PRODUCTION_RELEASE_MODE=bootstrap` with no `PUBLIC_ORIGIN`. Verify the [publisher IAM policy](CI_CD.md#aws-policy-checklist-for-the-publisher). Validate the existing build and deployment roles using the [OIDC recovery checks below](#recover-github-oidc-trust). Verify the three immutable ECR repositories and private release bucket, and check that GitHub variables match the corresponding outputs.

```bash
aws ecr describe-repositories \
  --repository-names hatsoff-blr-production-api hatsoff-blr-production-web hatsoff-blr-production-redis \
  --query 'repositories[].{Name:repositoryName,Tags:imageTagMutability}'
aws s3api get-public-access-block --bucket "$release_bucket"
aws s3api get-bucket-versioning --bucket "$release_bucket"
for output in jobs_url notifications_url ses_events_url; do
  queue_url="$(terraform -chdir="$root" output -raw "$output")"
  aws sqs get-queue-attributes --queue-url "$queue_url" \
    --attribute-names SqsManagedSseEnabled RedrivePolicy
done
gh run list --repo UID-lab/visitorManagementSystem --workflow ci.yml --branch main --event push
```

After separate publication approval, a reviewed push to protected `main` with `PRODUCTION_PUBLISH_ENABLED=true` lets CI publish the already-scanned ARM64 images by digest and write a release bundle for that SHA. A passing PR build alone does not publish it. Confirm the exact main run succeeded including publication and verify the bundle exists. Obtain backup and schema review before a production approver authorizes dispatch.

```bash
read -r -p 'Published and approved full main SHA: ' approved_sha
printf '%s\n' "$approved_sha" | grep -Eq '^[a-f0-9]{40}$'
gh run list --repo UID-lab/visitorManagementSystem --workflow ci.yml \
  --branch main --event push --commit "$approved_sha"
bash "$repo/infra/deploy/verify-publication.sh" UID-lab/visitorManagementSystem "$approved_sha"
aws s3api head-object --bucket "$release_bucket" --key "releases/$approved_sha.tar.gz" \
  --checksum-mode ENABLED --query '{SHA256:ChecksumSHA256,Encryption:ServerSideEncryption}'
```

**Manual release command. Run only after explicit deployment approval and the preceding checks pass.** Set repository variable `PRODUCTION_DEPLOY_ENABLED=true` for the approved release window and review the GitHub environment prompt. Do not substitute a direct SSM command for the protected workflow.

```bash
gh workflow run deploy-production.yml --repo UID-lab/visitorManagementSystem --ref main \
  -f revision="$approved_sha" -f operation=deploy -f backup_and_schema_reviewed=true
```

Verify the exact workflow run reached SSM `Success` and the Nginx health check passed. Start the port forward from the Mac, then run the health check from a second terminal.

```bash
aws ssm start-session --target "$instance_id" \
  --document-name AWS-StartPortForwardingSession \
  --parameters '{"portNumber":["80"],"localPortNumber":["15173"]}'
# Second terminal
curl -fsS http://localhost:15173/v1/health | jq -e '.status == "ok"'
curl -fsS http://localhost:15173/login >/dev/null
```

Create the first synthetic Super Admin after migrations using [Phase 2, step 3](DEPLOYMENT_RUNBOOK.md#phase-2--production-cicd-and-synthetic-acceptance), and complete [synthetic acceptance](PRODUCTION_CHECKLIST.md) on localhost. Use only reserved test addresses. Use read-only SES and SQS checks during bootstrap. Do not send test mail to real addresses, enqueue notifications, or write visitor evidence. The first release has no prior installed healthy version to roll back to. If it fails, halt and review SSM and migration status, use the agreed database recovery process if necessary, and avoid automatic reverse migrations. Subsequent rollbacks require an installed healthy SHA with the same mode and migration fingerprint. Close the release window after verification.

## Recover GitHub OIDC trust

Run #70 failed before publication at `sts:AssumeRoleWithWebIdentity`. GitHub now includes immutable owner and repository IDs in the subject for this repository. Compare the current IAM trust and GitHub configuration before changing either. Keep `PRODUCTION_DEPLOY_ENABLED=false` and `PRODUCTION_RELEASE_MODE=bootstrap` throughout this recovery.

On the approved AWS workstation, initialize `root` and use the existing private tfvars and backend as in [step 1](#1-reconcile-the-existing-terraform-workspace). Generate a fresh full plan with the correction checked out. The plan guard must pass. The deployment role must have three exact conditions in one `StringEquals` block: audience, immutable production subject, and `ref=refs/heads/main`. The build role keeps its audience and immutable main-branch subject. If the console already matches, the roles should have no trust changes. Otherwise, the only changes for this repair should be in-place trust updates on `aws_iam_role.build` and `aws_iam_role.deploy`. Review the changed trust attributes locally and stop on unrelated changes or any replacement. Keep the plan private and obtain approval before applying the reviewed plan.

After reconciliation, this read-only check matches the role ARN to the Terraform output and verifies its trust without printing the ARN or the policy. Use the same region and account approved for the original apply.

```bash
(
  set -euo pipefail
  account_id="$(aws sts get-caller-identity --query Account --output text)"
  provider="arn:aws:iam::$account_id:oidc-provider/token.actions.githubusercontent.com"
  prefix='repo:UID-lab@230391551/visitorManagementSystem@1486781935'
  aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$provider" |
    jq -e '.Url == "token.actions.githubusercontent.com" and (.ClientIDList | index("sts.amazonaws.com") != null)' >/dev/null
  for output in build_role_arn deploy_role_arn; do
    case "$output" in
      build_role_arn) subject="$prefix:ref:refs/heads/main"; ref="" ;;
      deploy_role_arn) subject="$prefix:environment:production"; ref="refs/heads/main" ;;
    esac
    arn="$(terraform -chdir="$root" output -raw "$output")"
    aws iam get-role --role-name "${arn##*/}" |
      jq -e --arg arn "$arn" --arg provider "$provider" --arg subject "$subject" --arg ref "$ref" '
        .Role.Arn == $arn and
        (.Role.AssumeRolePolicyDocument.Statement | length == 1 and
          .[0].Effect == "Allow" and
          .[0].Principal == {Federated: $provider} and
          .[0].Action == "sts:AssumeRoleWithWebIdentity" and
          .[0].Condition == {StringEquals: ({
            "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
            "token.actions.githubusercontent.com:sub": $subject
          } + (if $ref == "" then {} else {"token.actions.githubusercontent.com:ref": $ref} end))})' >/dev/null
    printf '%s and IAM trust match\n' "$output"
  done
)
```

GitHub exposes secret names and update times. Compare the operator's trusted record of the configured values to those Terraform outputs privately. If the recorded values are unavailable or differ, an authorized GitHub admin can set the existing repository and environment secrets directly from Terraform without echoing the values. Run the following only after verifying the account and outputs:

```bash
(
  set -euo pipefail
  terraform -chdir="$root" output -raw build_role_arn |
    gh secret set BUILD_ROLE_ARN --repo UID-lab/visitorManagementSystem
  terraform -chdir="$root" output -raw deploy_role_arn |
    gh secret set DEPLOY_ROLE_ARN --repo UID-lab/visitorManagementSystem --env production
)
```

If the optional plan role is configured, verify its `PLAN_ROLE_ARN` separately against the AWS-managed role and the exact [infrastructure-review subject](CI_CD.md#immutable-github-oidc-claims). Leave its permissions and approval controls intact.

After the approved trust correction, confirm that the publish job on the approved main revision assumes the publisher role and uploads the ARM64 images and release bundle. A rerun of #70 still builds the original SHA. Select it only if that application revision is explicitly approved. Keep deployment disabled until artifact and runtime checks in [step 3](#3-prepare-github-and-verify-the-release-after-approval) pass.
