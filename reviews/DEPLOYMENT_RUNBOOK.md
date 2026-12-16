# Bangalore production deployment

For the provisioned Mumbai environment, start with [First application release on existing infrastructure](FIRST_APPLICATION_RELEASE.md). Skip the new-infrastructure steps below. For `sts:AssumeRoleWithWebIdentity` failures, follow the [OIDC trust recovery steps](FIRST_APPLICATION_RELEASE.md#recover-github-oidc-trust).

Use the same infrastructure for restricted bootstrap and live service. Work through the production checklist and secure approval at each phase. This runbook assumes federation or IAM Identity Center and a dedicated production account in Mumbai. Never paste keys, passwords, secret values, or state into GitHub.

```mermaid
flowchart LR
  A["Restricted bootstrap · SSM or tester IPs"] --> B["Deploy exact CI-tested SHA · synthetic acceptance"]
  B --> C["Stop bootstrap · publish approved DNS · configure TLS"]
  C --> D["Deploy live configuration · verify SES and production health"]
```

## Phase 1 — New infrastructure only

1. On your Mac, install AWS CLI v2, the Session Manager plugin, Terraform 1.11+, and GitHub CLI. Sign in with a short-lived federated profile. From the original repository, verify the checkout and target account.

   ```sh
   git status --short --branch
   brew install awscli hashicorp/tap/terraform gh
   brew install --cask session-manager-plugin
   export AWS_PROFILE='your-approved-production-profile'
   export AWS_REGION=ap-south-1 AWS_DEFAULT_REGION=ap-south-1
   aws sso login --profile "$AWS_PROFILE"
   aws sts get-caller-identity
   terraform version
   session-manager-plugin --version
   ```

   Compare the printed AWS account ID against the approved account before proceeding. The infrastructure role needs Terraform state bucket and lockfile permissions plus approved resource-management permissions. A tester needs `ssm:StartSession` for the designated EC2 instance and `AWS-StartPortForwardingSession`, plus permission to end their session. Testers need no RDS or Secrets Manager access.

2. In AWS Console, select **Mumbai**, confirm current resources and state ownership, then open **Billing and Cost Management → Budgets**. Create a monthly budget with actual and forecast alerts. In **IAM → Identity providers**, use the approved GitHub OIDC provider `https://token.actions.githubusercontent.com` with audience `sts.amazonaws.com`. Copy its ARN. Ask networking to review the VPC CIDR, outbound destinations and AWS service offerings in the selected AZs.

3. In **S3**, use the approved Terraform state bucket or review the separate state bootstrap plan. The state bootstrap root creates a private, versioned, encrypted bucket and blocks unencrypted transport. Store its initial state under controlled custody. Use the production state path only after you have checked it belongs to this environment.

   ```sh
   export TF_STATE_BUCKET='your-approved-state-bucket'
   terraform -chdir=infra/terraform/bootstrap init
   terraform -chdir=infra/terraform/bootstrap plan -var="state_bucket=$TF_STATE_BUCKET"
   ```

   An authorized administrator applies the approved state plan separately if the state bucket is needed. For the production plan keep your tfvars file outside the repo. The example tester list is empty, which keeps port 80 closed until explicitly authorized. Add only approved public tester IPs as `/32` when direct HTTP is necessary.

   ```sh
   root=infra/terraform/environments/production
   secure_dir="$(mktemp -d)"
   chmod 700 "$secure_dir"
   cp "$root/terraform.tfvars.example" "$secure_dir/production.tfvars"
   chmod 600 "$secure_dir/production.tfvars"
   "${EDITOR:-vi}" "$secure_dir/production.tfvars"
   terraform -chdir="$root" init -reconfigure \
     -backend-config="bucket=$TF_STATE_BUCKET" -backend-config=region=ap-south-1 \
     -backend-config=key=hatsoff/production.tfstate -backend-config=encrypt=true \
     -backend-config=use_lockfile=true
   terraform -chdir="$root" validate
   terraform -chdir="$root" plan -var-file="$secure_dir/production.tfvars" -out="$secure_dir/review.tfplan"
   terraform -chdir="$root" show "$secure_dir/review.tfplan"
   terraform -chdir="$root" show -json "$secure_dir/review.tfplan" |
     jq -e -f infra/deploy/check-encryption-plan.jq |
     jq -e 'length == 0'
   ```

   For existing infrastructure already using the customer-managed key for RDS, EC2, Secrets Manager or release storage, set `preserve_existing_customer_encryption=true` before the plan. Stop on key or destructive changes. The only normal phase-change deletions are removal of explicitly approved bootstrap ingress rules. Record those separately in the reviewed plan. Expect a bootstrap-mode plan with one ARM64 EC2 and EIP, private RDS, private buckets, ECR, SES configuration, queues and scoped roles. SES domain and sender may be blank during bootstrap. Confirm no unintended replacement or deletion and that tester ingress is restricted. For same-day bootstrap, use the temporary outbound option below only with written operator approval. Otherwise provide a real approved allowlist covering AWS APIs and host package endpoints. See the [AWS plan](AWS_PLAN.md). Only the approved operator applies the reviewed plan.

4. After the approved apply, open **Systems Manager → Fleet Manager** and confirm the instance is online. In **EC2 → Security Groups**, confirm zero inbound rules by default, or port 80 scoped to the approved tester networks. In **RDS → Databases**, confirm the private MySQL instance, encryption, TLS-required parameter group and backup retention. In **Secrets Manager**, fill only the bootstrap runtime secret using the plain-text dotenv layout in `infra/deploy/runtime-bootstrap.env.example`. Resource identifiers can be listed with `terraform -chdir="$root" output`.

5. A DBA connects from an approved private path to RDS, using its exact DNS endpoint for certificate verification. On the EC2 Session Manager shell, if the approved MySQL client is installed:

   ```sh
   export MYSQL_HISTFILE=/dev/null
   mysql --host='YOUR_RDS_ENDPOINT' --user=hatsoff_admin --password \
     --ssl-mode=VERIFY_IDENTITY --ssl-ca=/etc/hatsoff/rds-global-bundle.pem
   ```

   Create a separate `hal_vms_bootstrap` schema and two users with distinct random passwords from your vault. Both users require TLS. Grant the runtime user `SELECT, INSERT, UPDATE, DELETE` on `hal_vms_bootstrap.*` only. Give the migration identity the required schema-scoped DDL plus DML, without global grants. Prepare root-only `/etc/hatsoff/migration-bootstrap.env` on the instance with the endpoint, port, migration credentials, and literal `DB_NAME=hal_vms_bootstrap`. Use the organization’s secure secret-delivery procedure and keep credentials out of shell history, session logs and command arguments. Never run the Compose demo seed in either mode.

### Same-day bootstrap option

Keep DNS and TLS out of the initial plan. Use the defaults for ARM64 `t4g.large`, private Single-AZ MySQL `db.t4g.medium` and both 50 GiB volumes. Set the following in the private production tfvars file after approval:

```hcl
deployment_mode                    = "bootstrap"
bootstrap_allow_public_https_egress = true
origin_https_egress_cidrs           = []
bootstrap_tester_cidrs             = []
ses_domain                         = ""
ses_sender_email                   = ""
```

Set `vpc_cidr`, `alert_email`, `github_oidc_provider_arn`, `owner`, and `cost_center` to approved account values. Keep `preserve_existing_customer_encryption=true` if the target state already uses the historical customer key assignments. An empty tester list leaves inbound ports closed. If testers need the Elastic IP health smoke, list their approved public IPv4 addresses as `/32` values. The EIP serves a notice and GET/HEAD health only. All browser login, employee and visitor data entry goes through SSM port forwarding.

This opt-in adds public outbound IPv4 TCP/443 during bootstrap so Ubuntu, SSM, ECR, S3 and the required AWS endpoints can connect. It also permits connections to other HTTPS destinations from the host. Keep a named owner, approval record and removal deadline. It leaves inbound security controls and the RDS-only TCP/3306 rule in place. Bootstrap disables application SES, SQS and evidence/archive traffic and uses a separate runtime secret and synthetic schema. The ordinary security scans remain enabled. Record the intentionally broad egress finding separately if scanning the opted-in plan.

Before live cutover, collect and verify the real egress destinations while still in bootstrap. Include package endpoints and redirects, runtime AWS service endpoints, SSM, Secrets Manager, ECR/S3, SES, SQS, CloudWatch and certificate renewal as applicable. Add the approved destination CIDRs, set `bootstrap_allow_public_https_egress=false` and review a new plan. The removal of the temporary HTTPS rule is expected. The existing plan guard flags deletions, so get a separate explicit review of that specific rule instead of bypassing the check. Confirm the plan keeps RDS, EIP, storage, keys and approved ingress controls. After the separately approved restriction change, recheck SSM, packages and a digest pull on the restricted policy. Keep the flag false for live mode.

## Phase 2 — Production CI/CD and synthetic acceptance

1. Configure GitHub as in [CI/CD configuration](CI_CD.md). After separate approval, publish a green, protected-main revision and dispatch **Production release** in bootstrap mode. Select the full commit SHA, operation `deploy`, and attest backup and schema review. GitHub waits for SSM and the host checks MySQL, Redis, the containers and the Nginx bootstrap proxy over loopback.
2. Forward the private bootstrap HTTP listener from your Mac:

   ```sh
   export HATSOFF_INSTANCE="$(terraform -chdir="$root" output -raw instance_id)"
   aws ssm start-session --target "$HATSOFF_INSTANCE" \
     --document-name AWS-StartPortForwardingSession \
     --parameters '{"portNumber":["80"],"localPortNumber":["15173"]}'
   ```

   Keep that terminal open. In another terminal:

   ```sh
   curl -fsS http://localhost:15173/v1/health
   curl -fsS http://localhost:15173/login >/dev/null
   ```

   Health returns JSON with `status: "ok"`. Browse to `http://localhost:15173/login`. Direct `http://ELASTIC_IP` is limited to approved CIDRs and serves health and a bootstrap notice over cleartext HTTP. Use SSM localhost for all application login and data entry, including camera and microphone testing. Use reserved `.test` email addresses and synthetic data for every visitor and companion. Public recovery, application email, external queue processing and S3 evidence writes are disabled in bootstrap.

3. Create the first Super Admin after the migration through an authorized SSM shell. Set the bootstrap tenant ID to the same value used in the runtime secret. Repeat with the live tenant and credentials only in Phase 3. Execute on the EC2 host as the authorized operator:

   ```bash
   sudo -i
   cd /opt/hatsoff/current
   export VMS_DEPLOYMENT_MODE=bootstrap VMS_REDIS_DATABASE=1
   export APP_ENV_FILE=/etc/hatsoff/runtime-bootstrap.env
   export MIGRATION_ENV_FILE=/etc/hatsoff/migration-bootstrap.env
   export RDS_CA_FILE=/etc/hatsoff/rds-global-bundle.pem
   export API_IMAGE="$(sed -n 's/^API_IMAGE=//p' images.env)"
   export WEB_IMAGE="$(sed -n 's/^WEB_IMAGE=//p' images.env)"
   export REDIS_IMAGE="$(sed -n 's/^REDIS_IMAGE=//p' images.env)"
   read -r -s -p "Temporary first administrator password (20–128 chars): " first_password
   printf '%s\n' "$first_password" | docker compose -f compose.production.yml run --rm --no-deps -T \
     -e BRANDING_PUBLIC_TENANT_ID=tenant-bootstrap --entrypoint node migrate \
     dist/config/bootstrap-bangalore.js admin@example.test 'Synthetic Admin' 'BOOT-001' 'Bengaluru test site'
   unset first_password
   ```

   Expect `Bangalore tenant and first super administrator created.` The command refuses insertion where that tenant already exists. Use employee administration to create temporary roles before executing the [acceptance checklist](PRODUCTION_CHECKLIST.md). Existing tenant IDs and live customer data belong only in the live schema and live secret.

4. For an approved rollback choose `rollback` and an already installed healthy SHA in the same mode. The host checks its recorded healthy mode and migration fingerprint. When these differ, stop and coordinate recovery. Rehearse point-in-time restoration to a separate RDS instance, with output kept private. Restore the encryption key and approved S3 versions and rerun access and record checks. Do not overwrite the original database in a rollback.

## Phase 3 — Domain, HTTPS, SES and go-live

1. Obtain the explicit change approval and request an **A record** for `www.hatsoff-training.co.in` pointing to the existing Elastic IP `16.4.16.104`. Confirm ownership of the existing `www` record and coordinate any website cutover with company IT. Preserve unrelated DNS and mail records. Disable the workflow deployment flag during the transition. Stop the bootstrap app and replace its enabled Nginx site with an ACME-only configuration **before** allowing public port 80. Confirm the old bootstrap server block is absent from `nginx -T`. Use the ACME-only site from the current approved bundle:

   ```sh
   for service in api worker web; do
     id=$(sudo docker ps -q --filter label=com.docker.compose.project=hatsoff-vms \
       --filter "label=com.docker.compose.service=$service")
     if [ -n "$id" ]; then sudo docker stop "$id"; fi
   done
   sudo install -d /var/www/acme
   sudo install -m 0644 /opt/hatsoff/current/nginx-acme-only.conf.example /etc/nginx/sites-available/hatsoff-acme
   sudo ln -sfn /etc/nginx/sites-available/hatsoff-acme /etc/nginx/sites-enabled/hatsoff
   sudo nginx -t
   sudo systemctl reload nginx
   ```

   During this step public HTTP must serve only ACME challenges and otherwise return 404. Update the reviewed Terraform input to `deployment_mode="live"`, empty the tester list and review the plan before an approved apply. Keep the same state, endpoint, EIP and storage. Reject unexpected replacements. The public security group now permits HTTP/HTTPS for ACME, redirection and TLS. Continue only once `dig +short www.hatsoff-training.co.in A` returns `16.4.16.104`.

2. On the origin, issue the certificate through the webroot, install the TLS site, and enable unattended renewal. Verify the TLS-only marker before enabling releases:

   ```sh
   sudo certbot certonly --webroot -w /var/www/acme --cert-name www.hatsoff-training.co.in -d www.hatsoff-training.co.in
   sudo install -m 0644 /opt/hatsoff/current/nginx-production.conf.example /etc/nginx/sites-available/hatsoff-live
   sudo ln -sfn /etc/nginx/sites-available/hatsoff-live /etc/nginx/sites-enabled/hatsoff
   sudo nginx -t
   sudo systemctl reload nginx
   sudo install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
   sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx >/dev/null <<'SH'
   #!/bin/sh
   set -eu
   /usr/sbin/nginx -t
   /usr/bin/systemctl reload nginx
   SH
   sudo chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
   sudo systemctl enable --now certbot.timer
   sudo certbot renew --dry-run --run-deploy-hooks
   curl -fsS -o /dev/null -w '%{http_code}\n' https://www.hatsoff-training.co.in/__hatsoff_tls_ready
   ```

   The final command returns `204`. The Certbot dry run also exercises the deploy hook, which validates Nginx and reloads it after a successful renewal. Check that ordinary HTTP redirects to HTTPS and the challenge path stays reachable. If company IT approves a different hostname, update both templates and the configured URLs before the cutover.

3. Follow [Live SES setup and acceptance](#live-ses-setup-and-acceptance). Keep bootstrap email disabled. Confirm the SES identity, SQS routes and live sender settings before enabling the live dispatch.
4. In **Secrets Manager**, fill the live secret separately using `infra/deploy/runtime.env.example`. Use new signing keys and the approved live DB user. Set `RESET_PUBLIC_ORIGIN=https://www.hatsoff-training.co.in`, `PUBLIC_ORIGIN=https://www.hatsoff-training.co.in` in the GitHub production environment and `CORS_ORIGINS=https://www.hatsoff-training.co.in` in the live secret. Existing sign-in uses tab-local tokens rather than app cookies. For future cookies use Secure and an appropriate SameSite setting. Verify password-reset links start with the approved HTTPS origin. Visitor invitation emails carry a signed pass token, and QR passes encode that token for authenticated gate scanning. Test both with synthetic live records. Have the DBA create the separate `hal_vms` schema and dedicated live migration and runtime users with TLS required. Give the runtime user only schema-scoped DML and the migration user the schema-scoped DDL and DML required by the migrations. Prepare root-only `/etc/hatsoff/migration-live.env` with `DB_NAME=hal_vms` and the live migration credentials. Set GitHub `PRODUCTION_RELEASE_MODE=live` and re-enable approved dispatch.
5. Deploy the exact scanned revision, initialize the live Super Admin as needed, then test the checklist with authorized test identities. The release verifies local TLS before migrations and application readiness after containers are up. GitHub verifies the external HTTPS endpoint. Record the release SHA, image digests, test evidence, owners and rollback decision. Remove tester access and temporary credentials per the approved procedure. Keep backups and originals under the approved retention policy.

### Live SES setup and acceptance

1. **Confirm the region and sender.** Work in the existing Mumbai account (`ap-south-1`). Obtain company approval for one From address in the approved sending domain. Use that exact address for Terraform `ses_sender_email` and in the live secret. Review the current SES identity before any change. If the identity is already managed in production state, preserve it. If it is missing, use `ses_domain` and `ses_sender_email` in the separately approved live plan so Terraform can manage the identity and the EC2 role can send only from that address. Do not create a duplicate console-managed identity.
2. **Verify ownership and authentication.** In **Amazon SES → Configuration → Verified identities**, select the approved domain in Mumbai. Give the DNS administrator the verification TXT record and Easy DKIM CNAMEs from SES. Wait for both identity and DKIM verification. Review SPF alignment and DMARC with the mail administrator. For an approved custom MAIL FROM, use a dedicated subdomain with the exact SES-provided MX and SPF. The VMS web hostname can differ from the sender domain.
3. **Check SES account and event delivery before sending.** On **SES → Account dashboard** in Mumbai, confirm sending is enabled, check quotas, and request production access for approved external delivery if the account is in the sandbox. The existing configuration set `hatsoff-vms-production` suppresses bounces and complaints. Its enabled `mail-outcomes` destination must publish `DELIVERY`, `BOUNCE`, and `COMPLAINT` to the encrypted `hatsoff-blr-production-ses-events` SNS topic. Verify its raw subscription targets the encrypted SES outcomes SQS queue. Confirm the queue policy allows sends from that topic only and that its redrive policy points to its existing dead-letter queue. Check the jobs and notifications queues and dead-letter queues as well. Preserve their policies and the existing SNS key.

   Run the read-only checks below from the approved workstation. Use the existing Terraform root and intended sender domain. These commands do not send or dequeue messages.

   ```bash
   read -r -p 'Approved SES sender domain: ' ses_domain
   aws sesv2 get-account --region ap-south-1 \
     --query '{Sending:SendingEnabled,ProductionAccess:ProductionAccessEnabled,Quota:SendQuota}'
   aws sesv2 get-email-identity --region ap-south-1 --email-identity "$ses_domain" \
     --query '{Verified:VerifiedForSendingStatus,DKIM:DkimAttributes.Status}'
   aws sesv2 get-configuration-set --region ap-south-1 --configuration-set-name hatsoff-vms-production \
     --query '{Sending:SendingOptions.SendingEnabled,Suppression:SuppressionOptions.SuppressedReasons}'
   aws sesv2 get-configuration-set-event-destinations --region ap-south-1 \
     --configuration-set-name hatsoff-vms-production \
     --query 'EventDestinations[?Name==`mail-outcomes`].{Enabled:Enabled,Events:MatchingEventTypes,Topic:SnsDestination.TopicArn}'
   for output in jobs_url notifications_url ses_events_url; do
     queue_url="$(terraform -chdir="$root" output -raw "$output")"
     aws sqs get-queue-attributes --region ap-south-1 --queue-url "$queue_url" \
       --attribute-names QueueArn SqsManagedSseEnabled RedrivePolicy
   done
   ```

4. **Set the live secret only.** With `infra/deploy/runtime.env.example`, use `AWS_REGION=ap-south-1`, `EMAIL_PROVIDER=ses`, and `SES_CONFIGURATION_SET=hatsoff-vms-production`. Set `VISITOR_MAIL_FROM` to the same address as `ses_sender_email`. Set `REPORTS_FROM` to that address as well if reports are enabled. Set `SQS_JOBS_URL`, `SQS_NOTIFICATIONS_URL`, and `SQS_SES_EVENTS_URL` to the `jobs_url`, `notifications_url`, and `ses_events_url` Terraform outputs. Leave `SMTP_URL` unset. The live instance profile supplies credentials for SES and SQS. Keep all external mail and queue settings unset in the bootstrap secret. Do not use permanent access keys.
5. **Run approved live delivery tests.** Keep `PRODUCTION_DEPLOY_ENABLED=false` and GitHub in bootstrap mode until publication and bootstrap runtime readiness checks pass. After separately approved live cutover, use controlled synthetic records and the SES mailbox simulator. Exercise a real notification from the application to `success@simulator.amazonses.com`, then use separate controlled records for `bounce@simulator.amazonses.com` and `complaint@simulator.amazonses.com`. Verify provider acceptance and correlate the SES message IDs with one `Delivery`, `Bounce`, or `Complaint` record per message in `mail_provider_outcomes`. Check CloudWatch for `ses.outcome` logs, queue age, and zero unexpected dead-letter messages. Acceptance by SES alone does not prove delivery. Review suppression settings without suppressing a real address during testing. After SES production access is approved, send one application notification to an authorized company test mailbox and confirm arrival and authenticated headers. Test the approved HTTPS origin with a separate password-reset email.
6. **Stop on failure.** If sending, delivery, or outcome reporting fails, pause rollout and check the region, verified identity, matching From address, instance IAM, SNS/KMS and SQS policies, and the worker logs. Do not retry real recipients or manually drain shared queues as part of a smoke test. Record sanitized evidence and the approved release SHA.

[SES mailbox simulator](https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html) · [SES production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)

## Troubleshooting

| Symptom | Check |
|---|---|
| SSM instance offline | Check IAM instance profile, DNS, outbound HTTPS destinations, Session Manager agent and cloud-init. Keep SSH closed. |
| Bootstrap HTTP times out | Use SSM port forwarding. Compare the tester's actual public egress IP to the exact SG CIDR. |
| Migration times out or returns access denied | Confirm private networking, RDS TLS CA and hostname, credentials, and the mode-specific schema and grants. |
| SSM refuses deployment | Match GitHub and Terraform modes, verify secret exists, confirm the architecture and available disk, then inspect redacted SSM status and CloudWatch. |
| TLS marker fails | Check DNS, Nginx site, Certbot certificate host and full chain before deploying. Use ACME-only responses while issuing the first cert. |
| SES remains limited | Confirm the account, approved sender identity, region, sandbox restrictions and SNS/SQS outcome records. |
