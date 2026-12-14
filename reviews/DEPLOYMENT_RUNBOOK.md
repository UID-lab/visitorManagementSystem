# Set up staging, then production

This runbook provisions one Bangalore branch per environment. It uses a protected GitHub environment and a separate AWS identity for infrastructure administration. Have the AWS account ID and credentials, DNS control, sender approval, a budget, and a change window before applying.

## 1. Provision staging without affecting production

1. Create a restricted and versioned Terraform state bucket with KMS encryption and S3 lockfile permissions. State includes the CloudFront origin token. Grant state access only to infrastructure administrators. Create or identify the GitHub Actions OIDC provider in the stage AWS account.
2. Request a viewer certificate for the staging application host in ACM **us-east-1** and complete DNS validation. Choose a second DNS hostname for the EC2 origin. Arrange a publicly trusted certificate for the origin using DNS validation, since port 80 is closed. For stage and production, use distinct SES sending subdomains and choose an address for SNS confirmations.
3. From the repository set up the state and review the plan. Keep `stage.tfvars` outside Git. Supply the values shown in the table. Load the generated origin token from a restricted vault into `TF_VAR_origin_token` before planning.

   ```sh
   cd infra/terraform
   terraform init -reconfigure \
     -backend-config="bucket=${TF_STATE_BUCKET}" \
     -backend-config="region=ap-south-1" \
     -backend-config="key=hatsoff/blr/staging.tfstate" \
     -backend-config="encrypt=true" -backend-config="use_lockfile=true"
   terraform validate
   terraform plan -var-file=/secure/stage.tfvars -out=/secure/hatsoff-stage.plan
   terraform apply /secure/hatsoff-stage.plan
   terraform output
   ```

   | Input | Stage value |
   | --- | --- |
   | `environment` | `staging` |
   | `region`, `vpc_cidr` | `ap-south-1`, an unused range such as `10.42.0.0/20` |
   | `app_dns`, `origin_dns` | Your stage public DNS host and separate stage origin hostname |
   | `viewer_certificate_arn` | Validated ACM certificate ARN in us-east-1 |
   | `github_oidc_provider_arn` | GitHub OIDC provider in the target AWS account |
   | `ses_domain`, `alert_email` | Stage sender domain and operations alert mailbox |
   | `origin_token` | 32 random bytes, encoded as 64 hex digits, unique to the environment |

4. Publish the stage origin DNS A record for `origin_ipv4` and public application alias for `distribution_dns`. Add the SES TXT verification and DKIM CNAME records from the outputs, confirm the SNS subscription, and verify sender access. Use only synthetic stage recipients and evidence. Keep Swagger restricted to approved networks if enabling it on stage.
5. Open an SSM session to the instance. Confirm Docker and Nginx installed successfully. Install a pinned and checksum-verified Docker Compose v2 plugin for ARM64. Install the trusted origin certificate and key under `/etc/hatsoff/tls` and the AWS RDS CA bundle as readable `/etc/hatsoff/rds-global-bundle.pem`. Render `infra/deploy/nginx-origin.conf.example` to `/etc/nginx/conf.d/hatsoff-vms.conf` using the same vault token and origin hostname. Keep the rendered file root-readable only. Remove the stock listener from the host Nginx configuration, run `sudo nginx -t`, and enable the service. Configure certificate renewal and reload. The host listens on 443 and forwards to `127.0.0.1:8088`.
6. Initialize two MySQL principals through a CA-verified RDS connection from the instance, using the generated RDS administrator secret during bootstrap only. Grant the runtime user `SELECT, INSERT, UPDATE, DELETE` on `hal_vms.*`. Grant the separate migration user schema privileges on that database. Use `REQUIRE SSL` for both. Check that neither account can access another schema or create cloud credentials.
7. Populate the two Secrets Manager values as dotenv text using the field names in `infra/deploy/runtime.env.example`. Put DB connection values and `BRANDING_PUBLIC_TENANT_ID` in the migration secret. Fill the full runtime secret using Terraform outputs. Choose independent random signing secrets and an application data key from `openssl rand -base64 32`. Use an SES SMTP URL with required TLS, for example `smtps://<encoded-user>:<encoded-password>@email-smtp.ap-south-1.amazonaws.com:465`. Put the primary administrator’s email in `RESET_PROTECTED_EMAILS`. Use file input to Secrets Manager and remove the secure temporary copies after verification. SSM writes the root-only runtime file during rollout. Use your approved secret-delivery channel to provision the migration secret as `/etc/hatsoff/migration.env`, root-owned and mode 0600. The instance role cannot fetch the migration secret. Rotate the root-owned file during DB migration credential rotation. Keep the secret out of interactive transcripts and command output.
8. Configure and enable the staging GitHub Environment as described in the CI/CD review. Deploy a green `hatsoffVms` revision. For a new empty tenant, run the Bangalore bootstrap once after migration. Read the first administrator password from a vault and pipe it into the command. Keep the password out of shell history, logs and arguments.

   ```sh
   cd /opt/hatsoff/current
   set -a
   . ./images.env
   export APP_ENV_FILE=/etc/hatsoff/runtime.env
   export MIGRATION_ENV_FILE=/etc/hatsoff/migration.env
   export RDS_CA_FILE=/etc/hatsoff/rds-global-bundle.pem
   set +a
   read -rsp 'Initial administrator password: ' bootstrap_password
   printf '\n'
   printf '%s' "$bootstrap_password" | docker compose -f compose.production.yml run --rm -T --no-deps \
     --entrypoint node migrate dist/config/bootstrap-bangalore.js \
     'admin@your-company-domain' 'Administrator Name' 'EMP-0001' 'Approved Bangalore address'
   unset bootstrap_password
   ```

9. Verify public health, direct origin denial, hostname and certificate chains, private DB and S3, identity URL expiry, worker readiness and email delivery. Run the Swagger guide with synthetic users and visitors. Test ARM image startup, physical badge printing, restoration and rollback. Review WAF counts for registration and capture before production promotion.

## 2. Promote to production

1. Repeat the setup with a dedicated account or isolated VPC, DNS and secrets. Use a **new** backend key `hatsoff/blr/production.tfstate`, an unused CIDR, and `environment = "production"`. Reinitialize Terraform explicitly and inspect the plan for the production account, hostnames and deletion protection. Never import the legacy ECS stack or reuse its state.
2. Keep production Swagger disabled. Confirm SES production access and reply/return-path policies, verify budget alarms and acquire the approved data migration window. For a fresh environment use the bootstrap command above with production identity. For an existing visitor database, take an encrypted snapshot, verify it can restore, migrate the authoritative MySQL data into private RDS, and stop old writers. Before exposing the new API, run the encryption job once using the production key:

   ```sh
   docker compose -f compose.production.yml stop api worker
   docker compose -f compose.production.yml run --rm --no-deps migrate
   docker compose -f compose.production.yml run --rm --no-deps encrypt-evidence
   ```

   The job counts migrated rows and can resume after a failure. Re-run it to confirm zero remaining raw rows, and compare authorized synthetic image reads. The production API rejects raw records left behind. The RDS recovery process must protect existing backups containing legacy form data.
3. Merge the accepted stage PR into `main` and approve the production GitHub Environment deployment. Confirm the expected SHA and digests in `/opt/hatsoff/current/images.env`. Check the public endpoint, DNS, service health and authorized sign-in. Reconfirm WAF bypass prevention, branch isolation, SES delivery, and alert delivery. Record who verified the rollout and the previous release SHA.

## Rollback and recovery

The release link updates only after containers are healthy and the local proxy can read API health. If startup fails, inspect container status and restricted SSM logs. Deploy the last known compatible release with `sudo bash /opt/hatsoff/releases/<sha>/release.sh /opt/hatsoff/releases/<sha>`. Check migration compatibility first. Once evidence is encrypted, do not roll back to an image that expects raw JPEGs. If a schema or key change blocks rollback, restore and test an encrypted snapshot in an isolated RDS instance, reconcile newer records, and approve the cutover. Do not destroy old storage until the recovery and retention windows have passed.

- Read AWS Docs for RDS TLS certificates and CloudFront HTTPS origin requirements before configuring the trust chain. [RDS TLS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html) · [CloudFront HTTPS to custom origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-https-cloudfront-to-custom-origin.html)

## Copy-and-run setup commands

The commands below expand the staging instructions. Run them from a trusted Mac using Bash, AWS CLI v2, Terraform 1.11+, GitHub CLI, and the AWS Session Manager plugin. Set an authenticated AWS CLI profile through IAM Identity Center or another approved federation source. Repeat with the production values only after accepting staging.

### Set your own identifiers

```bash
git clone https://github.com/UID-lab/visitorManagementSystem.git
cd visitorManagementSystem
git switch hatsoffVms

export AWS_PROFILE='your-staging-admin-profile'
export AWS_REGION='ap-south-1'
export DEPLOY_ENV='staging'
export APP_DNS='stage-vms.your-domain.example'
export ORIGIN_DNS='stage-vms-origin.your-domain.example'
export SES_DOMAIN='stage-mail.your-domain.example'
export ALERT_EMAIL='operations@your-domain.example'
export VPC_CIDR='10.42.0.0/20'
export TF_STATE_BUCKET='your-secure-terraform-state-bucket'
export TF_STATE_KMS_ARN='your-existing-state-key-arn'
aws sts get-caller-identity
gh auth status --hostname github.com
```

For production, use the production AWS profile, DNS names, SES domain, alert contact and a separate CIDR, for example `10.43.0.0/20`. Use `DEPLOY_ENV=production`. Check the displayed AWS account ID every time you switch profiles.

If your organization already has a protected state bucket, use it. Otherwise create one once in the intended state account. This example assumes an existing customer-managed KMS key for the state bucket.

```bash
aws s3api create-bucket --bucket "$TF_STATE_BUCKET" \
  --region "$AWS_REGION" --create-bucket-configuration "LocationConstraint=$AWS_REGION"
aws s3api put-public-access-block --bucket "$TF_STATE_BUCKET" \
  --public-access-block-configuration   'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true'
aws s3api put-bucket-versioning --bucket "$TF_STATE_BUCKET" --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket "$TF_STATE_BUCKET" --server-side-encryption-configuration \
  "$(jq -cn --arg arn "$TF_STATE_KMS_ARN" '{Rules:[{ApplyServerSideEncryptionByDefault:{SSEAlgorithm:"aws:kms",KMSMasterKeyID:$arn},BucketKeyEnabled:true}]}')"
```

Use your organization's TLS-only bucket policy. The Terraform principal needs permissions to read and write its state object and to read, write and delete its lock object. Allow decrypt and data-key generation on the state KMS key. GitHub's deployment role does not need state-bucket access.


### Request and validate the viewer certificate

```bash
export VIEWER_CERT_ARN=$(aws acm request-certificate --region us-east-1 \
  --domain-name "$APP_DNS" --validation-method DNS \
  --query CertificateArn --output text)

aws acm describe-certificate --region us-east-1 \
  --certificate-arn "$VIEWER_CERT_ARN" \
  --query 'Certificate.DomainValidationOptions[].ResourceRecord' --output table

aws acm wait certificate-validated --region us-east-1 \
  --certificate-arn "$VIEWER_CERT_ARN"
```

Publish the CNAME returned by the second command before running the waiter. Request a separate publicly trusted certificate for `ORIGIN_DNS` using your DNS provider's DNS-01 workflow. Store its full chain and private key on the EC2 host. Use an approved DNS-based renewal process.

### Prepare the infrastructure inputs outside Git

```bash
umask 077
SETUP_DIR=$(mktemp -d)
export SETUP_DIR
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export ACCOUNT_ID
export GITHUB_OIDC_ARN="arn:aws:iam::${ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com"
aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$GITHUB_OIDC_ARN"

jq -n --arg env "$DEPLOY_ENV" --arg region "$AWS_REGION" --arg cidr "$VPC_CIDR" \
  --arg app "$APP_DNS" --arg origin "$ORIGIN_DNS" --arg cert "$VIEWER_CERT_ARN" \
  --arg sender "$SES_DOMAIN" --arg alerts "$ALERT_EMAIL" --arg oidc "$GITHUB_OIDC_ARN" \
  '{environment:$env,region:$region,vpc_cidr:$cidr,app_dns:$app,origin_dns:$origin,
    viewer_certificate_arn:$cert,ses_domain:$sender,alert_email:$alerts,github_oidc_provider_arn:$oidc}' \
  > "$SETUP_DIR/blr.tfvars.json"
```

Stop if the GitHub identity provider cannot be found. Create it in IAM with provider URL `https://token.actions.githubusercontent.com` and audience `sts.amazonaws.com`, then rerun the lookup. Generate an environment-specific origin token with `openssl rand -hex 32` and store it in the approved vault. Load it without printing. Keep the saved Terraform plan and selected backend accessible only to the deployment operator.

```bash
read -rsp 'Origin token from vault: ' TF_VAR_origin_token
printf '\n'
export TF_VAR_origin_token
cd infra/terraform
terraform init -reconfigure \
  -backend-config="bucket=$TF_STATE_BUCKET" \
  -backend-config="region=$AWS_REGION" \
  -backend-config="key=hatsoff/blr/$DEPLOY_ENV.tfstate" \
  -backend-config="kms_key_id=$TF_STATE_KMS_ARN" \
  -backend-config="encrypt=true" -backend-config="use_lockfile=true"

terraform plan -var-file="$SETUP_DIR/blr.tfvars.json" -out="$SETUP_DIR/blr.tfplan"
terraform show "$SETUP_DIR/blr.tfplan"
terraform apply "$SETUP_DIR/blr.tfplan"
terraform output -json > "$SETUP_DIR/outputs.json"
unset TF_VAR_origin_token
cd ../..
```

Inspect the plan before running `apply`. Do not reuse the previous ECS state, and do not commit these local files. Publish the resulting origin A record and application alias in your DNS provider. In SES, publish both domain ownership verification and the three DKIM records, wait until verified, and move the production Region out of the SES sandbox. Ensure the administrator accounts that send password resets are covered by the verified sender policy. Configure SPF and DMARC for the mail domain.

### Set up the EC2 origin

```bash
export INSTANCE_ID=$(jq -r '.instance_id.value' "$SETUP_DIR/outputs.json")
aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$INSTANCE_ID" \
  --query 'InstanceInformationList[0].PingStatus' --output text
aws ssm start-session --target "$INSTANCE_ID"
```

In the EC2 session, install a pinned Compose v2 plugin and the AWS RDS CA bundle. The host uses ARM64. Check the existing Docker service and AWS CLI first.

```bash
docker --version
aws --version
release='v2.40.3'
asset='docker-compose-linux-aarch64'
download=$(mktemp -d)
curl -fSsL "https://github.com/docker/compose/releases/download/$release/$asset" -o "$download/$asset"
curl -fSsL "https://github.com/docker/compose/releases/download/$release/$asset.sha256" -o "$download/checksum"
sha_expected=$(awk 'NR==1 {print $1}' "$download/checksum")
printf '%s  %s\n' "$sha_expected" "$download/$asset" | sha256sum -c
sudo install -d /usr/libexec/docker/cli-plugins /etc/hatsoff
sudo install -m 0755 "$download/$asset" /usr/libexec/docker/cli-plugins/docker-compose
curl -fSsL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o "$download/rds.pem"
sudo install -m 0644 "$download/rds.pem" /etc/hatsoff/rds-global-bundle.pem
sudo docker compose version
```

Set up the origin certificate, origin-token check, and Nginx proxy from step 5. Validate with `sudo nginx -t`. Use the RDS administrator secret to open a MySQL 8 client with the verified CA. On the EC2 host you can use the same pinned client image as CI:

```bash
sudo docker run --rm -it --network host -e MYSQL_HISTFILE=/dev/null \
  -v /etc/hatsoff/rds-global-bundle.pem:/rds-ca.pem:ro \
  mysql:8.4.9@sha256:c36050afdca850f23cef85703f84c7531a5ae155a11b5ee1c60acb09937c4084 \
  mysql --ssl-mode=VERIFY_IDENTITY --ssl-ca=/rds-ca.pem \
  --host='replace-with-the-RDS-endpoint' --user=hatsoff_admin --password
```

Inside MySQL, substitute independently generated passwords. Use the least-privileged runtime user for the application, and the migration user only for schema updates and initial setup.

```sql
CREATE USER 'hatsoff_app'@'%' IDENTIFIED BY '<generated-runtime-password>' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE ON hal_vms.* TO 'hatsoff_app'@'%';
CREATE USER 'hatsoff_migrate'@'%' IDENTIFIED BY '<generated-migration-password>' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
  ON hal_vms.* TO 'hatsoff_migrate'@'%';
```

### Set the environment secrets and GitHub release variables

Copy `infra/deploy/runtime.env.example` to `$SETUP_DIR/runtime.env` on the trusted Mac and fill every required key using the Terraform outputs, your generated credentials and the SES SMTP endpoint. Use a text editor with temporary recovery files disabled for this directory. For `migration.env`, include the DB host, port, database, migration user/password and `BRANDING_PUBLIC_TENANT_ID`. Single-quote dotenv credentials that contain characters Compose interprets. Keep the 32-byte `IDENTITY_DATA_KEY` stable across deployments and backup restores.

```bash
chmod 600 "$SETUP_DIR/runtime.env" "$SETUP_DIR/migration.env"
for secret in runtime migration; do
  secret_arn=$(jq -r --arg key "${secret}_secret" '.[$key].value' "$SETUP_DIR/outputs.json")
  aws secretsmanager put-secret-value --secret-id "$secret_arn" \
    --secret-string "file://$SETUP_DIR/$secret.env" --query ARN --output text
done
```

Provision `/etc/hatsoff/migration.env` from the restricted migration secret. One option is SSH tunneled through SSM using a short-lived EC2 Instance Connect key. This requires the operator to have `ec2-instance-connect:SendSSHPublicKey` and `ssm:StartSession`, an SSH daemon on the instance, and the Session Manager plugin. It requires no inbound SSH security group rule. Verify the instance SSH host key fingerprint independently from an SSM shell before accepting it. Do not paste dotenv secrets into a recorded session.

```bash
ssh-keygen -q -t ed25519 -N '' -f "$SETUP_DIR/bootstrap-ssh"
INSTANCE_AZ=$(aws ec2 describe-instances --instance-ids "$INSTANCE_ID" \
  --query 'Reservations[0].Instances[0].Placement.AvailabilityZone' --output text)
aws ec2-instance-connect send-ssh-public-key --instance-id "$INSTANCE_ID" \
  --availability-zone "$INSTANCE_AZ" --instance-os-user ec2-user \
  --ssh-public-key "file://$SETUP_DIR/bootstrap-ssh.pub"

ssh -i "$SETUP_DIR/bootstrap-ssh" \
  -o "ProxyCommand=aws ssm start-session --region $AWS_REGION --target %h --document-name AWS-StartSSHSession --parameters portNumber=%p" \
  "ec2-user@$INSTANCE_ID" \
  'sudo install -d -m 0700 /etc/hatsoff && sudo sh -c "umask 077; cat > /etc/hatsoff/migration.env"' \
  < "$SETUP_DIR/migration.env"
```

In GitHub, create the named environment before setting its variables and restrict its deployment branch. Require a production reviewer. Then set:

```bash
gh secret set DEPLOY_ROLE_ARN --env "$DEPLOY_ENV" \
  --body "$(jq -r '.deploy_role_arn.value' "$SETUP_DIR/outputs.json")"
gh variable set AWS_REGION --env "$DEPLOY_ENV" --body "$AWS_REGION"
gh variable set API_REPOSITORY --env "$DEPLOY_ENV" --body "hatsoff-blr-$DEPLOY_ENV-api"
gh variable set WEB_REPOSITORY --env "$DEPLOY_ENV" --body "hatsoff-blr-$DEPLOY_ENV-web"
gh variable set PUBLIC_ORIGIN --env "$DEPLOY_ENV" --body "https://$APP_DNS"
for pair in 'INSTANCE_ID instance_id' 'RELEASE_BUCKET release_bucket' 'RELEASE_DOCUMENT release_document'; do
  read -r variable output <<< "$pair"
  gh variable set "$variable" --env "$DEPLOY_ENV" \
    --body "$(jq -r --arg key "$output" '.[$key].value' "$SETUP_DIR/outputs.json")"
done
```

Enable staging only when its origin, secrets and deployment role are ready.

```bash
gh variable set STAGING_DEPLOY_ENABLED --body true
```

Merge a reviewed update into `hatsoffVms` to release. On the first deploy, run the Bangalore bootstrap command in step 8. After staging acceptance, repeat provisioning for production and enable the separate deployment flag.

```bash
gh variable set PRODUCTION_DEPLOY_ENABLED --body true
```

Merge the accepted release PR into `main` and approve only the workflow for that commit. Remove the restricted temporary files after recording the required outputs and preserving needed credentials in the vault.


### Go-live checklist

- [ ] Staging passes all 37 operations with synthetic data and each role works through the UI.
- [ ] A synthetic government ID and face image can be retrieved only by the authorized branch or reviewer. The 60-second link expires, and the read is audited.
- [ ] A new visit emits a printable one-page badge. Both the QR and barcode read correctly on the Bangalore printer and gate hardware.
- [ ] RDS enforces TLS, restoring a snapshot with the application data key works, and S3 blocks unprotected access.
- [ ] Direct requests to the EC2 origin are blocked, CloudFront forwards HTTPS, and WAF allows valid uploads while limiting abuse.
- [ ] SES sends a staging pass and password reset. SNS confirmation and DLQ alerts reach the operations team.
- [ ] Production has a rollback reference, recovery contacts, an approved window, and a pending GitHub deployment approval.
