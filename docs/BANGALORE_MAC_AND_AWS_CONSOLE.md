---

> Historical deployment reference. For current AWS setup, use the [production-only runbook](../reviews/DEPLOYMENT_RUNBOOK.md).
title: "HATSOFF VMS — Bangalore setup guide"
subtitle: "Mac verification, staging in the AWS Console, and production promotion"
---

Cloud resources in this guide are created from the AWS Console. The Terminal commands are for local testing on your Mac. Host preparation and releases run through Systems Manager and GitHub Actions.

![Promotion flow](assets/bangalore-promotion.png){width=6.1in}

# 1. Run the correct version on your Mac

GitHub publishes **`hatsoffVms`**. The name is case-sensitive. Your checkout tried to fetch **`hatsoffVMS`**, which GitHub does not publish. There is no `feat/` prefix on this branch. The Git error precedes Docker startup.

## Recommended fix using a clean checkout

Open Terminal in your existing `visitorManagementSystem` folder. These commands create a sibling folder and leave any changes and local commits in your current checkout available.

```bash
git status --short --branch
git ls-remote --exit-code --heads origin refs/heads/hatsoffVms
git clone --single-branch --branch hatsoffVms \
  "$(git remote get-url origin)" ../visitorManagementSystem-hatsoff
cd ../visitorManagementSystem-hatsoff
git branch --show-current
git rev-parse --abbrev-ref '@{upstream}'
git rev-parse HEAD
./scripts/start-local.sh
```

If that sibling folder already exists, pick a different new folder name in both commands. The branch and upstream should print `hatsoffVms` and `origin/hatsoffVms`. Record the commit printed by `git rev-parse HEAD`. The script builds or starts the containers and prints the exact local app URL. First run may need Docker Desktop or Colima to finish starting. With Docker Desktop, open it and wait for the engine before trying again.

If the branch lookup fails, check that you are using the right repository:

```bash
git remote -v
git ls-remote --heads origin | grep -i hatsoff
```

The public GitHub repository is `https://github.com/UID-lab/visitorManagementSystem.git`. The clean clone also avoids a collision between differently capitalized tracking refs on a typical Mac.

### Optional repair in the existing checkout

If your prompt still shows `hatsoffVMS` and `git status` is clean, this points the local branch at the correctly spelled remote ref. It retains your current local branch name and commits.

```bash
test "$(git branch --show-current)" = hatsoffVMS && \
  git config branch.hatsoffVMS.remote origin && \
  git config branch.hatsoffVMS.merge refs/heads/hatsoffVms && \
  ./scripts/start-local.sh
```

If Git refuses the fast-forward, use the clean checkout above so your local commits remain available.

### If another local stack is already running

If you see a host port conflict followed by `getaddrinfo ENOTFOUND db`, update the branch and stop this checkout's containers before starting with free loopback ports. Docker keeps the database volume.

```bash
git pull --ff-only
docker compose stop
VMS_DB_PORT=0 VMS_REDIS_PORT=0 VMS_AWS_PORT=0 VMS_MAIL_PORT=0 \
  VMS_API_PORT=0 VMS_WEB_PORT=0 ./scripts/start-local.sh
```

Use the new app and Mailpit URLs printed by the script.

## Which version to test

| Branch | What you can test |
|---|---|
| `hatsoffVms` | PR #15. Use it for the login logo, branding uploads, Division/Department, badge printing, and the Docker and deployment changes. It includes the earlier group DB and voice fixes. |
| `main` | The merged baseline from PR #14. Use it to compare group bookings, dictation and greetings with the release branch. |

To compare `main` later, start in the original repository and use a different sibling folder:

```bash
git clone --single-branch --branch main \
  "$(git remote get-url origin)" ../visitorManagementSystem-main-test
cd ../visitorManagementSystem-main-test
./scripts/start-local.sh
```

## Local checks

Use the URL printed by the script. In the PR #15 checkout these commands use Docker's actual published ports, so they work after the script changes a busy host port.

```bash
docker compose ps -a
APP_BINDING=$(docker compose port web 8080)
MAIL_BINDING=$(docker compose port mailpit 8025)
APP_URL="http://localhost:${APP_BINDING##*:}"
MAILPIT_URL="http://localhost:${MAIL_BINDING##*:}"
curl -fsS "$APP_URL/v1/health"
open "$APP_URL/login"
open "$APP_URL/docs"
open "$MAILPIT_URL"
VMS_VERIFY_URL="$APP_URL" VMS_VERIFY_MAILPIT="$MAILPIT_URL" python3 scripts/verify-api.py
```

Expect health to report `"status":"ok"` and the API smoke to report 37 operations. Use the local seed password `Dev@12345` with `super.admin@hal.example.com`, `host.ravi@hal.example.com`, `reception.blr@hal.example.com`, and `security.blr@hal.example.com`. These are local fixtures. The staging and production accounts you create have their own credentials.

1. **Super Admin** — check the login logo, image and logo upload controls, and employee CSV/Excel import. Open another tab with a different role to check the independent session.
2. **Host and Reception** — submit three-person pre-registration and walk-in bookings with synthetic contact details. Try typing and live dictation, including phone and email. Inspect the companion details in the directory and approval view.
3. **Security** — scan a test pass, capture synthetic photo and ID for each arrival, issue the pass, print the badge, and check out. The badge should fit one 100 × 78 mm page. Check Mailpit and the checkout time in the app.
4. **Reports** — check the Branch Admin dashboard and CSV for **Division/Department**. Verify the label and data agree.
5. If startup stalls after the branch check, run the diagnostics below and keep the first failing service's output. Stop the matching Compose project with `docker compose stop` if you want to free its ports while preserving the test data.

```bash
docker info
docker compose version
docker compose ps -a
docker compose logs --tail=80 db migrate seed localstack mailpit api worker web
```

# 2. Decide what to keep in AWS

![Bangalore architecture](assets/bangalore-aws.png){width=6.1in}

| Service | Keep it? | Why |
|---|---|---|
| **KMS** | **Yes for this release** | The private S3 proof workflow uses SSE-KMS. The production app also encrypts image records in MySQL with its own application data key, stored as a secret. Use an approved existing symmetric KMS key if it covers the environment and its policy allows the required roles and AWS services. |
| **SQS** | **Yes for this release** | The worker and API use separate jobs and notifications queues. Removing SQS requires a different queue implementation. Use Standard queues and SQS-managed encryption. |
| **SNS** | **Optional** | It delivers operational alerts to email. It is safe to skip for this setup if someone watches the CloudWatch alarms through your existing monitoring. |
| **SES** | **Optional** | The app needs working SMTP for visitor passes, reminders, resets and reports. Use your approved company SMTP relay if it supports authenticated TLS and the required sender addresses. Choose SES if you need an SMTP provider. |

Use one EC2 origin and a private RDS instance for Bangalore. CloudFront and WAF protect the public entry point. Use AWS **Mumbai `ap-south-1`** for the regional resources, and **N. Virginia `us-east-1`** for the CloudFront viewer certificate and global WAF. Separate stage and production resources and secrets. The Dockerized application has web, API, worker and Redis containers. Local Compose also runs MySQL, LocalStack and Mailpit.

# 3. Staging in the AWS Console

In the following steps, use `staging` as **ENVIRONMENT**, names beginning with `hatsoff-blr-staging`, and the AWS account number you see in the console. Keep a private note of the values you collect. The reusable [policy and Systems Manager templates](https://github.com/UID-lab/visitorManagementSystem/tree/hatsoffVms/infra/deploy/console) use placeholders. Replace all placeholders in your local text editor before pasting them into the indicated console form. Never put secret values in the policies or repository.

## A. Domains, certificates and access to AWS

1. In your DNS provider reserve the app hostname and a distinct origin hostname. Example names are `stage-vms.company.example` and `stage-vms-origin.company.example`.
2. In **Certificate Manager → Request a certificate**, switch to **N. Virginia** and request a public certificate for the app hostname. Select **DNS validation**. Publish the CNAME shown in ACM with your DNS provider and wait for **Issued**.
3. Obtain a publicly trusted certificate and full chain for the separate origin hostname through your existing CA. If you use ACM for the origin, request an **exportable** public certificate in Mumbai, validate it through DNS, then use **Export** and download the chain and encrypted private key. Exportable ACM certificates can incur fees. Store the PEM and passphrase in a vault until you add them to your temporary setup secret.
4. In **IAM → Identity providers**, use or add `https://token.actions.githubusercontent.com` with audience `sts.amazonaws.com`.

## B. Network, compute and MySQL

1. In **VPC → Create VPC → VPC and more**, choose two Availability Zones, public and private subnets, and **no NAT gateway**. Use a vacant range such as `10.42.0.0/20` only if it is unused in your organization. The public origin subnet needs a route to the internet gateway. RDS uses the two private subnets.
2. In **EC2 → Security Groups**, create `hatsoff-blr-staging-origin`. Allow inbound **HTTPS 443** from the AWS-managed prefix list `com.amazonaws.global.cloudfront.origin-facing` only. Add no inbound SSH rule. Create `hatsoff-blr-staging-rds` and allow inbound **MySQL 3306** only from the origin security group.
3. In **KMS → Customer managed keys**, use an approved existing regional symmetric key or create a symmetric **Encrypt and decrypt** key. Record its ARN. The key policy must let the instance and GitHub roles use their scoped IAM permissions. With a new key, enable rotation and keep recovery access in your AWS account.
4. In **RDS → Subnet groups**, create a group containing both private subnets. In **Parameter groups**, create a custom **MySQL 8.4** DB parameter group and set `require_secure_transport` to `ON`.
5. In **RDS → Databases → Create database → Standard create**, choose **MySQL 8.4**, **Single-AZ**, and start with **db.t4g.micro** if offered. Use encrypted gp3, 20 GiB, **Public access: No**, the private subnet group, the RDS security group, and your custom parameter group. Set **Initial database name** to `hal_vms`. Choose **Manage master credentials in Secrets Manager**, username `hatsoff_admin`, and your KMS key. Record the DB endpoint and managed master secret ARN. Enable deletion protection in production.
6. Prepare the EC2 role in section D before launching EC2. In **EC2 → Launch instances**, choose **Amazon Linux 2023 ARM64**, **t4g.small**, the public subnet and the origin security group. Attach the instance profile from section D, require **IMDSv2** with hop limit **2**, and encrypt the gp3 root volume. Use Systems Manager access only. The instance needs outbound HTTPS access to SSM, ECR, AWS service endpoints, Docker Hub and the package/download sources used by the preparation document. Allocate and associate an **Elastic IP** and point the origin hostname's A record to it. Verify the instance appears under **Systems Manager → Fleet Manager → Managed nodes**.

## C. Private buckets, queues, images and mail

1. In **S3 → Create bucket**, make two unique buckets in Mumbai for **documents** and **release bundles**. Example suffixes are `docs` and `releases`. Leave **Block all public access** on and choose **Bucket owner enforced**. In **Default encryption**, choose **SSE-KMS**, the selected key, and **Bucket Key enabled**. In **Permissions → Bucket policy**, paste the supplied `bucket-policy.json` after replacing the bucket and key ARN. In **Management → Lifecycle**, expire `identity-preview/` after one day on the document bucket. The application link itself is valid for one minute.
2. In **SQS → Create queue**, use **Standard** and **SQS-managed SSE**. Create `hatsoff-blr-staging-jobs-dlq` and `hatsoff-blr-staging-notifications-dlq` first. Create the matching `-jobs` and `-notifications` queues, select their matching dead-letter queues, set five receives, a 120-second visibility timeout and 20-second receive wait. Record the two main queue URLs. Optional alarms use **CloudWatch → Alarms**. Leave SNS out if existing monitoring suffices.
3. In **ECR → Private registry → Repositories**, create two private repositories named `hatsoff-blr-staging-api` and `hatsoff-blr-staging-web`. Enable **immutable tags** and image scanning.
4. Use your approved TLS SMTP relay. If you choose SES instead, open **SES → Verified identities**, add your staging sending domain, publish the DKIM and verification DNS records, then create regional SMTP credentials under **SMTP settings**. Stay with verified test recipients while sandboxed. Apply for production sending access in Mumbai when external recipients are required. Store credentials securely and make sure all senders used by the application are permitted.

## D. Runtime secret and IAM roles

1. In **Secrets Manager → Store a new secret → Other type of secret → Plaintext**, create `hatsoff-blr-staging/runtime` using the [runtime template](https://github.com/UID-lab/visitorManagementSystem/blob/hatsoffVms/infra/deploy/runtime.env.example). Use the environment KMS key. Enter the RDS endpoint, `hatsoff_app`, document bucket and key ARN, both queue URLs, an authenticated TLS SMTP URL, visitor/report sender addresses, and the HTTPS application origin. Set separate strong values for JWT, QR and OTP secrets. Supply a base64-encoded 32-byte identity encryption key generated in your approved secret manager. Choose a stable tenant ID and the primary admin's email. Keep Swagger disabled on public hosts.
2. Create the temporary `hatsoff-blr-staging/initial-setup` secret from `bootstrap-secret.example.json`. Provide the RDS administrator secret ARN and endpoint, independent hex-only database passwords of 32–128 characters, the same tenant ID and runtime DB password, the origin certificate chain, key and passphrase, a 64-character random hexadecimal origin token, the site address, and the first admin details. The admin password must be 20–128 characters. Set the admin email to the protected address in the runtime secret. Use a JSON editor so PEM line breaks are escaped. Store the origin token in your vault for CloudFront.
3. In **IAM → Roles → Create role → AWS service → EC2**, create the instance role. Attach **AmazonSSMManagedInstanceCore**. Under **Permissions → Add permissions → Create inline policy → JSON**, paste the filled `instance-permissions.json`. Temporarily add the filled `instance-bootstrap-permissions.json` to allow initial host setup. Select this role when launching EC2. Use the same KMS key for these secrets and the RDS admin secret, or separately grant the temporary role decrypt permission for the admin secret's key.
4. In **IAM → Roles → Create role → Custom trust policy**, paste the filled `github-oidc-trust.json`. Add `github-deployment-permissions.json` as an inline policy, filling the EC2 instance ID, key ARN, bucket and environment. Record the deployment role ARN. Use the GitHub environment name `staging` exactly.

## E. Systems Manager and the public endpoint

1. In **Systems Manager → Documents → Create document → Command document**, paste `prepare-host.json`. Name it `hatsoff-blr-staging-prepare`. Create the release command document `hatsoff-blr-staging-release` from `release-document.json`, after replacing the runtime secret ARN and release bucket. The GitHub role can invoke only the release document on this instance.
2. In **Systems Manager → Run Command → Run command**, select the prepare document, enter **Mode** `prepare`, and enter the temporary **SetupSecret** name. Target only the staging instance and wait for **Success**. The document installs Compose, verifies the RDS CA, configures HTTPS on the origin, and initializes the two restricted DB users.
3. In **WAF → Web ACLs**, choose **Global (CloudFront)**. Create a web ACL for staging with default allow, **AWS Managed Common Rule Set**, and an IP-based rate rule scoped to `/v1/auth/`. Start with 120 requests in five minutes. Set only `SizeRestrictions_BODY` to **Count** so photo/ID uploads can reach the application's own limits. Turn off request sampling and avoid logging request data that may include credentials.
4. In **CloudFront → Create distribution**, select a custom origin for the origin hostname. Set **HTTPS only**, port **443**, TLS **1.2**, and add origin header **X-Hatsoff-Origin-Token** with the vault value. Set the default behavior to **Redirect HTTP to HTTPS**, allow all methods, use **CachingDisabled** and **AllViewerExceptHostHeader**. Attach the web ACL and the N. Virginia ACM certificate, then add the public application hostname as an alternate domain. Use the DNS provider's alias/CNAME to point that hostname at CloudFront. If CloudFront offers a bundled security plan selection, choose the configuration that supports your manual web ACL and confirm its cost.
5. Open the public hostname after the first GitHub release and check the HTTPS certificate and health. The EC2 origin security group and token protect direct origin access. Confirm legitimate uploads work through WAF before enabling real data.

## F. Deploy and accept staging from GitHub

1. In **GitHub → Settings → Environments → New environment**, create **staging**, allow only branch `hatsoffVms`, and add secret `DEPLOY_ROLE_ARN`. Add the following environment variables. Create **production** separately but leave its deploy flag off.

| GitHub environment variable | Staging value |
|---|---|
| `AWS_REGION` | `ap-south-1` |
| `API_REPOSITORY` / `WEB_REPOSITORY` | `hatsoff-blr-staging-api` / `hatsoff-blr-staging-web` |
| `RELEASE_BUCKET` | Your staging release bucket |
| `INSTANCE_ID` | Staging EC2 instance ID |
| `RELEASE_DOCUMENT` | `hatsoff-blr-staging-release` |
| `PUBLIC_ORIGIN` | Your HTTPS staging app URL, with no trailing slash |

2. In **Settings → Secrets and variables → Actions → Variables**, add repository variable `STAGING_DEPLOY_ENABLED` = `true`. In **Actions → CI/CD**, use **Run workflow** with `hatsoffVms` if offered. Before the workflow supports manual runs on the default branch, merge a small reviewed documentation change into `hatsoffVms` through a staging PR to trigger its normal push workflow. Keep PR #15 open for production promotion. Record the staged Git SHA.
3. Wait for the GitHub deploy job and SSM release to succeed. In **Systems Manager → Run Command**, run the prepare document again on the same host using **Mode** `create-admin`. After logging in with the new administrator account, remove the temporary IAM bootstrap policy and retire the setup secret under your organization's retention policy. Keep the TLS renewal materials under secure management.
4. Create synthetic role accounts in the UI and run the Mac checklist on staging. Check **live** mail, cross-branch access, signed image URLs after 60 seconds, CloudFront HTTPS, backup/restore with the retained application data key, and both codes on the real Bangalore printer and scanner. Where your team permits Swagger, restrict it to approved access before enabling it. Sign off the exact PR #15 head SHA. Any new commit or a base update that changes the release should be staged and verified again.

# 4. Production only after staging passes

1. Repeat sections A to E using **production**, a separate account or isolated VPC, distinct DNS names, secrets, S3 buckets, queues, ECR repositories and IAM roles. Use `hatsoff-blr-production` names and **production** for the GitHub OIDC subject. Enable RDS deletion protection and an appropriate backup window. For an existing database, use your approved migration window and the [legacy evidence migration and rollback procedure](https://github.com/UID-lab/visitorManagementSystem/blob/hatsoffVms/reviews/DEPLOYMENT_RUNBOOK.md#2-promote-to-production) before exposing production. The console host preparation steps above are for a fresh site.
2. In **GitHub → Settings → Environments → production**, restrict deployments to `main`, require a reviewer if available, and enter the production equivalents of the stage secret and variables. In **Settings → Rules** for `main`, require PR review and passing checks. Keep `PRODUCTION_DEPLOY_ENABLED` disabled until the organization has signed off.
3. Compare the staged SHA with PR #15's latest commit and confirm the staging checklist is signed off. In **Actions → Variables**, set `PRODUCTION_DEPLOY_ENABLED` = `true`. In **Pull requests → PR #15**, mark the draft ready, review and merge only after all required checks pass. In **Actions**, verify the production deployment belongs to that merge and approve it through the production environment.
4. After release, check `/v1/health`, sign in through the production HTTPS hostname, and verify one approved test visit and its email where permitted. Use **Mode** `create-admin` only for a fresh tenant after the first rollout. Inspect SSM command status and CloudWatch alarms. Keep the previous known-good release identifier and the backup reference. Follow the linked rollback procedure if validation fails.

**Stop before the production merge if staging fails or the tested SHA changes.** Fix on `hatsoffVms`, deploy that revision to staging, and repeat acceptance.
