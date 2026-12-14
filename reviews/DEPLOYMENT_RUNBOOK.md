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
