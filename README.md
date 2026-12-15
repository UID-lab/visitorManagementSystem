# Hatsoff Visitor Management System

## 1. What this is

Hatsoff VMS tracks visits across branches so staff can see who is expected, who is inside, and when visitors leave.\
Visitors present a QR code at the gate.\
Hosts pre-register visitors and can request another approval when needed.\
Security and Reception register walk-ins, check visitors in and out, and print badges.\
Approvers review visits assigned to their branch or role.\
Branch Admins oversee a branch. Super Admins have tenant-wide permissions.

## 2. Features

| Feature | Status | Current behavior |
| --- | --- | --- |
| Seeded tenants, branches, departments, gates, and roles | Implemented for local development | One development tenant and Bengaluru, Nashik, and Hyderabad fixtures. |
| Employee directory and onboarding | Implemented | Scoped create, edit, deactivate, and CSV/XLSX bulk import as Hosts. Six chronologically ordered results per page and generated initial passwords. |
| JWT login and RBAC | Implemented with gaps | Local sign-in, protected endpoints, scoped access on the gate write path, and basic refresh. Refresh replay detection and authorization across every resource are incomplete. |
| Host pre-registration and walk-in records | Implemented | Both visit sources capture nationality and international phone numbers, create records and return signed QR codes. Host-created `HOST_ONLY` visits start as `INVITED` because registration serves as host approval. |
| Group bookings and vehicle number | Implemented | Both registration forms support one lead, up to 49 companions, and an optional vehicle number. Review and confirm the details before creating the visit. The group uses one pass and one presence record. |
| Check-in, checkout, badges, and presence | Implemented | Scan or paste a QR. The guard reviews submitted and stored details and branch visit history before issuing a printable badge. MySQL tracks presence and division. |
| Invite and host notification delivery | Implemented for SMTP | Approved email invitations, host arrival/departure messages, and gate-triggered approval reminders are sent by the queue worker. Local messages appear in Mailpit. |
| Face photo and government ID | Implemented for walk-ins | Reception captures a face photo and photographs the government ID for each walk-in guest. The API enforces complete evidence at registration and at both gate check-in paths. |
| Visitor directory and browser dictation | Implemented with browser dependencies | Authorized branch staff can browse newest-first visitor records and identity images. Walk-in and pre-registration users can dictate supported fields through the browser speech service or type. |
| Phone OTP and S3 document storage | Scaffolded | The walk-in flow does not verify a phone. Its identity images are stored in MySQL and archived to private S3 when configured. |
| Approvals and screening | Implemented with gaps | Walk-ins require a recorded branch approval before entry. Assigned hosts and branch approvers also review pre-registered visits when required. Blacklist and identity reuse exist. Auto-approve matching, escalation, and watchlist matching are incomplete. |
| Rooms, recurrence, assets, vehicle tracking, NDA, and health declarations | Scaffolded | The visit stores a vehicle number. Vehicle entry and exit tracking and these other workflows remain open. |
| Branch presence and reporting | Implemented with gaps | Branch-scoped presence, division filtering, CSV/PDF exports, and scheduled and manual SMTP reports work. Roll-call marks persist while a booking is inside. The checklist also shows today’s recent checkout times in IST. |
| Audit, retention, and privacy | Scaffolded | Audit and retention structures exist. Audit coverage, erasure, and operational compliance remain open. |
| Notification center, outbound webhooks, SAML/OIDC | Not built | Some interfaces or worker placeholders exist. |

## 3. Tech stack

| Tool | Purpose |
| --- | --- |
| React 18, TypeScript 5, Vite 7 | Typed browser UI and development and production builds. |
| Tailwind CSS 3, PostCSS | Compiled styles for the UI. |
| React Query 5, Axios | Request caching, polling, mutations, and HTTP. |
| React Hook Form 7, Zod 4 | Form state and runtime form validation. |
| Node.js 20, NestJS 11, Swagger | Modular API, worker, and interactive route explorer. |
| MySQL 8, TypeORM 0.3 | Relational records and transactional visit and presence writes. |
| Redis 7, ioredis | Refresh tokens, OTP state, role caching, and idempotency storage. |
| LocalStack 3.8, SQS, S3 | Local emulation of the queue and object-storage APIs used by the application. |
| NGINX 1.27 | Serves the UI and proxies `/v1/` to the API. |
| Docker Compose, Terraform, GitHub Actions | Local orchestration, planned AWS infrastructure, and CI/CD. |
| Jest, Supertest, Vitest, k6 | Backend unit and HTTP integration tests, frontend component tests, and a load-test draft. |

## 4. Architecture at a glance

```mermaid
flowchart LR
  Browser --> Web["web · NGINX + React"]
  Web -->|/v1/| API["api · NestJS"]
  API --> DB[("db · MySQL")]
  API --> Redis[("redis")]
  API --> Q["localstack · SQS"]
  Q --> Worker["worker · queue polling"]
  Worker --> Redis
  Seed["seed · development fixtures"] --> DB
  Init["LocalStack readiness hook"] --> Q
  Init --> Bucket["localstack · documents bucket"]
```

API and worker share one image. MySQL owns visits and current presence. The worker consumes background jobs, though most job handlers are placeholders. See the [project guide](docs/PROJECT_GUIDE.md) and [architecture decisions](docs/architecture.md).

## 5. Repository structure

```text
.github/workflows/ci.yml  Lint, tests, security, deployment, and k6 jobs.
api/openapi.yaml         Snapshot of the OpenAPI document served at /docs-json.
backend/                 API, worker, Dockerfile, dependencies, and tests.
  scripts/seed.mjs       Local fixtures and staff logins.
  src/config/            Runtime configuration and TypeORM CLI data source.
  src/migrations/        Versioned MySQL migrations.
  src/modules/           Auth, visit, gate, approvals, storage, and queue code.
  test/                  Jest unit and Supertest integration tests.
db/                      MySQL schema and local authentication initialization.
docs/                    Project guide, architecture decisions, and phased rollout.
frontend/                React/Vite app, Dockerfile, and NGINX proxy config.
infra/terraform/         Draft AWS infrastructure.
k6/load-test.js          Draft load scenarios and thresholds.
docker-compose.yml       Local services and startup dependencies.
README.md                Local setup and developer reference.
```

## 6. Prerequisites

- Docker Engine **29.9.2** and Compose **2.40.3** were used in Cloud. Docker Desktop or Colima can supply the daemon on macOS. A Colima version was not verified.
- Images use `node:20-alpine`, `nginx:1.27-alpine`, `mysql:8.0`, `redis:7-alpine`, and `localstack/localstack:3.8`. CI targets Node **20**. The Cloud containers reported Node **20.20.2**, npm **10.8.2**, MySQL **8.0.46**, Redis **7.4.12**, LocalStack **3.8.1**, and NGINX **1.27.5**. Host-side Node was **24.22.3** with npm **11.19.1**.
- Git **2.56.1**, curl **8.14.1**, jq **1.7**, and Python **3.12.14** were used for the walkthrough. The load-test draft was inspected with k6 **0.54.0**.
- Free host ports **3000**, **5173**, **33061**, **6379**, and **4566**, plus **8025** for Mailpit. MySQL listens on **3306** inside Compose, not on host port 3306.

## 7. Run it locally

Clone the repo first if you don’t have it. Run the startup command from the checkout you want to test.

```sh
git clone https://github.com/UID-lab/visitorManagementSystem.git
cd visitorManagementSystem
```

1. From the repository root, run **`./scripts/start-local.sh`**.
2. The script syncs the checked-out branch, clears local Vite output, checks the container runtime, and builds and starts the stack. On macOS it can start Docker Desktop or install and start Homebrew-based Colima. On Linux it can install Docker and Compose from supported apt or dnf repositories. On Windows run it in WSL 2, or launch it from Git Bash to start WSL setup. First-time OS installation, administrator prompts, or a Windows restart may require interaction.
3. Open the application and Mailpit URLs printed by the script. Confirm startup with `docker compose ps -a`. Expect `migrate` and `seed` to exit with code 0, MySQL and LocalStack to be healthy, and API, web, and worker to be running.

   ```sh
   curl -fsS "http://$(docker compose port api 3000)/v1/health"
   docker compose logs --tail=80 migrate seed localstack
   ```

Git and curl are used on the host. The script installs missing copies on supported apt or dnf systems. On macOS, install Apple Command Line Tools if Git is unavailable. The startup script uses the current branch’s Git upstream and stops if tracked changes need to be committed or stashed. Git and Docker registry access is required when fetching changes or building missing images. If the distro has no Compose v2 package, use Docker’s official repository for that distro. If Git, curl, Docker, Compose and Buildx are usable, startup skips host installation. On macOS the script links existing Homebrew plugins when needed before installing missing packages. Node is built into the Docker images. Compose checks the build cache and reruns package installation inside the image only when the dependency layer needs rebuilding.

The Docker ports are loopback-only. The startup script retries a bind conflict once per affected service with a free port and keeps existing volumes. If another VMS project already owns the default ports, stop the old stack or use new ports in one command.

```sh
VMS_WEB_PORT=15173 VMS_API_PORT=13000 VMS_DB_PORT=13306 VMS_REDIS_PORT=16379 VMS_AWS_PORT=14566 VMS_MAIL_PORT=18025 docker compose up -d --build
```

Keep those overrides for subsequent Compose startup commands. In this example, open `http://localhost:15173` for Hatsoff VMS and `http://localhost:18025` for Mailpit.

All eight local accounts use **`Dev@12345`**.

| Role | Login | Scope |
| --- | --- | --- |
| Super Admin | `super.admin@hal.example.com` | HAL tenant |
| Branch Admin | `admin.blr@hal.example.com` | Bengaluru |
| Security | `security.blr@hal.example.com` | Bengaluru |
| Reception | `reception.blr@hal.example.com` | Bengaluru |
| Host | `host.ravi@hal.example.com` | Bengaluru |
| Approver | `approver.blr@hal.example.com` | Bengaluru |
| Host | `host.meera@hal.example.com` | Bengaluru |
| Host | `host.arjun@hal.example.com` | Bengaluru |

### Resolve a missing Buildx warning on macOS

Docker Desktop bundles Buildx. For a Homebrew Docker CLI with Colima, run this once if `docker buildx version` fails:

```sh
brew install docker-buildx
mkdir -p "${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins"
ln -sfn "$(brew --prefix docker-buildx)/bin/docker-buildx" "${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins/docker-buildx"
docker buildx version
```

Open Docker Desktop or start Colima before running the startup script. Use the same Docker context for the app and its follow-up checks.

### Update an existing Mac checkout

From the repository root with Docker Desktop or Colima running:

```sh
git switch main
git pull --ff-only origin main
export VMS_WEB_PORT=15173 VMS_API_PORT=13000 VMS_DB_PORT=13306 VMS_REDIS_PORT=16379 VMS_AWS_PORT=14566 VMS_MAIL_PORT=18025
./scripts/start-local.sh
docker compose ps -a
curl -fsS http://localhost:13000/v1/health
```

Open `http://localhost:15173/login` and `http://localhost:18025` for Mailpit. Use the same exported ports when restarting this Compose project. If any published port is occupied, the startup script retries that service with a free loopback port. Use the addresses printed by the script or set the corresponding `VMS_*_PORT` variable to `0` in advance. To run the curl visitor flow below on these ports, use `API=http://127.0.0.1:13000/v1`.

### Connect DBeaver on your Mac

1. In the repository root, confirm Docker is pointed at the local engine and that the database is running. Run these from the same checkout and Docker context used to start the app.

   ```sh
   docker context show
   docker compose ps db
   docker compose port db 3306
   docker compose exec -T db mysql --protocol=TCP -h127.0.0.1 -uvms -pvms hal_vms -e 'SELECT DATABASE(), CURRENT_USER();'
   ```

   Expect a healthy `db`, a binding such as `127.0.0.1:33061`, and a result containing `hal_vms` and `vms@%`. If the port command fails, start the app with `./scripts/start-local.sh` and rerun these commands. If startup used `VMS_DB_PORT=13306`, use the port from the binding.

2. Test the published port on the Mac. Replace `33061` with the value you saw.

   ```sh
   nc -vz 127.0.0.1 33061
   ```

3. In DBeaver, choose **New Database Connection → MySQL**. Set host to `127.0.0.1`, port to the published port, database to `hal_vms`, and username and password to `vms`. Accept the driver download, select **Test Connection**, then **Finish**. For this local-only connection, clear **Use SSL** if the driver requires SSL and the server refuses it. These credentials are for the Compose database.

If the in-container SQL succeeds but `nc` fails, check that Docker Desktop or Colima is running on the same Mac and that you used the published host port. A remote Docker context publishes the port on its own machine. If SQL returns **Access denied**, inspect `docker compose logs --tail=80 db` and check how that existing database volume was initialized. Rebuilding the container keeps its existing MySQL users and passwords.

You can inspect the result after registering a group.

```sql
SELECT id, vehicle_no, no_of_persons, group_companions
FROM visits ORDER BY created_at DESC LIMIT 10;
```

For an isolated Mac run, use the [clean startup and full verification checklist](docs/VMS_10_MAC_VERIFICATION.md).

## 8. URLs and services

| Service | Host address | Role |
| --- | --- | --- |
| `web` | [http://localhost:5173](http://localhost:5173) | React UI at `/` and `/login`, with an NGINX reverse proxy for API requests. |
| `api` | [Health](http://localhost:3000/v1/health), [Swagger](http://localhost:3000/docs) | REST API at `http://localhost:3000/v1`. |
| `worker` | None | SQS consumer. Its inherited HTTP health check is disabled because it does not listen on HTTP. |
| `db` | `127.0.0.1:33061` | MySQL 8. Containers use `db:3306`. |
| `redis` | `127.0.0.1:6379` | Redis 7. Containers use `redis:6379`. |
| `localstack` | `http://localhost:4566` | Emulates S3, SQS, and SNS. |
| `migrate` | None | Applies TypeORM migrations, including division and report delivery history. |
| `seed` | None | Loads local fixtures and exits. |
| `mailpit` | [http://localhost:8025](http://localhost:8025) | Captures local invitations, notifications, and daily reports. |

### Interactive API reference

Open `/docs` on the API host or web host. Use **Auth → Sign in** with a seeded staff account, copy `accessToken`, then select **Authorize** and paste the token. Switch tokens when moving from host to approver or security. The reference includes request examples and schemas for registration, approvals, QR review, check-in and checkout, presence, and reports. Download the live OpenAPI contract at `/docs-json` for an API client.

## 9. Environment variables

| Variable | Default or local Compose value | Purpose | Dev-only |
| --- | --- | --- | --- |
| `NODE_ENV` | Unset on host, `production` in image, Compose `development` | Runtime mode. The seed refuses production. | No |
| `PORT` | `3000` | API listen port. | No |
| `CORS_ORIGINS` | Unset | Comma-separated origins. Compose web uses the same-origin proxy. | No |
| `IS_WORKER` | Unset, worker `true` | Starts SQS polling instead of HTTP. | No |
| `DB_HOST` | `localhost`, Compose `db` | MySQL host. | No |
| `DB_PORT` | `3306` | MySQL port. Host access to Compose uses 33061. | No |
| `DB_USER`, `DB_PASSWORD`, `DB_NAME` | `vms`, `vms`, `hal_vms` | MySQL credentials and database. | Sample credentials only |
| `DB_REPLICA_HOST` | Unset | Optional MySQL read replica. | No |
| `REDIS_URL` | `redis://localhost:6379`, Compose `redis://redis:6379` | Redis connection. | Sample URLs only |
| `JWT_ACCESS_SECRET` | `dev-only`, Compose `dev-access-secret` | Access token signing and authentication. | Sample secrets only |
| `LOGIN_RATE_LIMIT` | 5/minute, development 20/minute | Login limit. Outside development, overrides are capped at 5. | Relaxation only |
| `QR_SIGNING_SECRET` | Compose `dev-qr-secret` | Signs and verifies QR tokens. Set explicitly outside Compose. | Sample secret only |
| `QR_TTL_HOURS` | `24` | Exposed config. The gate currently uses scheduled end plus six hours. | No |
| `OTP_PEPPER` | Compose `dev-pepper` | Hashes OTP codes when the OTP service is used. | Sample secret only |
| `RETENTION_DAYS` | `365` | Exposed retention config. The retention job is a placeholder. | No |
| `AWS_REGION` | `ap-south-1` | AWS SDK region. | No |
| `AWS_ENDPOINT` | Unset, Compose `http://localstack:4566` | Local SQS endpoint override. | Yes |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Unset, Compose `test` / `test` | SDK credentials. ECS should use task roles. | Sample credentials only |
| `AWS_DEFAULT_REGION`, `SERVICES` | Compose `ap-south-1`, `s3,sqs,sns` | AWS CLI region and emulator service list. | Compose settings |
| `NO_PROXY`, `no_proxy` | Init service `localstack,localhost,127.0.0.1` | Sends the AWS CLI setup traffic directly to LocalStack. | Yes |
| `SQS_NOTIFICATIONS_URL` | Compose `http://localstack:4566/000000000000/hal-vms-notifications` | Notification queue. | Sample URL only |
| `SQS_JOBS_URL` | Compose `http://localstack:4566/000000000000/hal-vms-jobs` | Background-job queue. | Sample URL only |
| `DOCUMENTS_BUCKET`, `DOCUMENTS_KMS_KEY` | Unset | Private production evidence bucket and KMS key. | No |
| `LOG_LEVEL`, `SERVICE_NAME` | `info`, `hal-vms-api` | Pino verbosity and service field. | No |
| `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` | Compose `root`, `hal_vms`, `vms`, `vms` | MySQL container initialization. | Sample credentials only |
| `K6_BASE_URL`, `K6_VUS`, `K6_TOKEN` | `http://localhost:3000`, `500`, `test-token` | k6 target, steady-user count, and a token variable the draft currently ignores. | Test only |
| `ECR_REPO`, `DEPLOY_ROLE_ARN` | `hal-vms-api`, GitHub secret | CI deployment repository and AWS OIDC role. Workflow region is `ap-south-1`. | CI only |

| Variable | Local value | Purpose |
| --- | --- | --- |
| `VMS_SMTP_URL` | `smtp://mailpit:1025` | Docker SMTP transport for branch report delivery. |
| `VMS_REPORTS_FROM` | `reports@hal.example.com` | Branch report sender address. |
| `VMS_REPORT_CRON` | `0 9 * * *` | Daily at 09:00. |
| `VMS_REPORT_TIMEZONE` | `Asia/Kolkata` | IANA timezone for the schedule and report dates. |
| `VMS_*_PORT` | See quick start | Override local host bindings if another project is running. |

For an API outside Compose, set `SMTP_URL`, `REPORTS_FROM`, `DAILY_REPORT_CRON`, and `WEEKLY_REPORT_TIMEZONE`. The daily report covers the previous calendar day in the configured timezone. Each active Branch Admin receives only their assigned branch report. Each active Super Admin receives one digest for all branches in their tenant. Recipient overrides have been removed so reports follow role assignments. The dashboard calls authenticated `POST /v1/reports/branches/:branchId/daily/send` for a manual run. Open Mailpit and check the envelope recipients and CSV attachments.

Terraform declares `vpc_cidr` with default `10.20.0.0/16` and requires `container_image`. The frontend uses relative `/v1` requests and has no Vite environment variables.

## 10. Common tasks

```sh
docker compose run --rm seed
docker compose up -d --build --no-deps api
docker compose logs --tail 50 api worker db localstack
```

To reset a **disposable local database**, delete the project's Compose volumes and start fresh.

```sh
docker compose down -v
docker compose up -d --build
```

Run migrations from the repository's backend so the migration can find `db/schema.sql`. Compose initializes its database from SQL on first boot. An external database must exist before running migrations.

```sh
cd backend
npm ci
npm run build
DB_HOST=127.0.0.1 DB_PORT=33061 npm run migration:run
npm test -- --runInBand
DB_HOST=127.0.0.1 DB_PORT=33061 DB_USER=vms DB_PASSWORD=vms npm run test:e2e -- --runInBand
cd ..
```

The k6 invocation below targets **500** steady virtual users. The script needs valid fixtures and supported endpoints before its output can be used as an acceptance result.

```sh
K6_BASE_URL=http://127.0.0.1:3000 K6_VUS=500 k6 run k6/load-test.js
```

## 11. Try it

[Visitor entry and approval details](docs/visitor-entry.md)

1. Sign in as **Host** (`host.ravi@hal.example.com`) and open **Pre-registration**. Choose Bengaluru and a visit window ending later today. Enter a synthetic visitor name, phone and email. Enter Ravi’s employee ID, **`EMP-0005`**, and fill in the meeting subject and agenda.
2. Choose **2 visitors** to add a companion, and optionally enter **Vehicle No**. Select **Me + approver** and declare a gadget. Select **Register visit**. Confirm the review dialog shows the host, schedule, vehicle, companion and gadget. Use **Back to edit** to make a correction, then choose **Confirm and register**. Copy the QR token from the pending pass.
3. Sign in as **Security** (`security.blr@hal.example.com`) and paste the token into **Gate operations**. Check the group roster and vehicle. **Confirm check-in** should be disabled while the visit is pending. Select **Trigger approval reminder**. In [Mailpit](http://localhost:8025), confirm Ravi received **Hatsoff visitor approval reminder**.
4. As **Host**, open **Visit approvals** and find the highlighted visitor card. Approve the host step. As **Security**, review the pass again and trigger a reminder for the next step. Check that Mailpit has an email for `approver.blr@hal.example.com`. Sign in as **Approver**, confirm the highlighted card, review the gadget, and approve the visit.
5. Review the pass again as **Security**, by pasting the token or scanning the QR from another display. Compare visitor details and check in. Verify the host’s arrival email in Mailpit and the lead’s presence in **Emergency roll-call**. Mark the lead or entire booking accounted for and reload to confirm the mark persists. Print or export the muster sheet, then check out and confirm that the presence row disappears.
6. Sign in as **Reception** (`reception.blr@hal.example.com`) and open **Walk-in registration**. Select Ravi and confirm **Host employee ID** displays **`EMP-0005`** automatically. Add a companion, leave **Vehicle No** empty, and try submitting before capturing images. Capture a face photo and photograph the government ID for the lead and each companion. Then review and confirm the booking. Try the pass in **Gate operations** and confirm entry is blocked. Sign in as **Approver** and approve the pending visit, then check it in and out. Use **Approvals history** to filter by date and decision, then open the record. Try a second walk-in and reject it to verify the rejected pass stays blocked.
7. As **Branch Admin** (`admin.blr@hal.example.com`), filter **Admin dashboard** by division, export a report, or send one to Mailpit. Reports count bookings. The roll-call summary counts everyone in the booking. Switch to **Super Admin** and send the daily digest to compare recipients and attachments.

Open **Visitor directory** as Reception, Security, or an administrator. Search for the new booking and check its two circular previews, company, host, clearance, and entry/exit times. Use **View details** to inspect the full images and group roster. Reviewers see images while their step is actionable. Use synthetic images when testing.

In walk-in and pre-registration, the group lead and every companion have their own **Voice mode**. Choose a field under **Dictate into** to start. The app requests the English (India) pack automatically where the browser supports it, and reuses an installed pack. Stay connected while the browser downloads it. The browser still controls microphone access. On browsers without local recognition, use **Type mode**.

Use the sun or moon button on sign-in or in the workspace to change the theme. If **Start QR scan** cannot open your camera, use `http://localhost:<web port>` or HTTPS, allow camera access in Chrome and macOS settings, and close other apps using it. A pasted QR token uses the same review path.

All seeded accounts use `Dev@12345`. The Employee ID check confirms the selected host identity within the current tenant and branch. Staff sign-in still controls access. Visit registration, approvals, and gate actions give toast feedback and inline errors where needed. Pass and page transitions respect the operating system’s reduced-motion preference.

**curl**

Run the block in one terminal. Each lifecycle should print a badge, `true`, `CHECKED_OUT`, and another `true`.

```sh
set -e
API=${API:-http://127.0.0.1:3000/v1}

token() {
  jq -nc --arg email "$1" '{email:$email,password:"Dev@12345"}' |
    curl -fsS "$API/auth/login" -H 'Content-Type: application/json' --data-binary @- |
    jq -er .accessToken
}

HOST_TOKEN=$(token host.ravi@hal.example.com)
RECEPTION_TOKEN=$(token reception.blr@hal.example.com)
SECURITY_TOKEN=$(token security.blr@hal.example.com)
APPROVER_TOKEN=$(token approver.blr@hal.example.com)
# Supply a readable synthetic JPEG fixture when testing walk-in registration.
TEST_JPEG=${TEST_JPEG:-./test-identity.jpg}
test -r "$TEST_JPEG"
IMAGE="data:image/jpeg;base64,$(base64 < "$TEST_JPEG" | tr -d '\r\n')"

START=$(python3 -c 'from datetime import datetime,timezone; print(datetime.now(timezone.utc).isoformat())')
END=$(python3 -c 'from datetime import datetime,timedelta,timezone; print((datetime.now(timezone.utc)+timedelta(hours=2)).isoformat())')

create() {
  jq -nc --arg source "$1" --arg name "$2" --arg phone "$3" --arg start "$START" --arg end "$END" --arg image "$IMAGE" \
    '{branchId:"branch-blr",hostUserId:"user-host-ravi",hostEmployeeId:"EMP-0005",meeting:{category:"MEETING",subject:"Demo visit",agenda:"Review the local visitor flow"},approvalPolicy:"HOST_ONLY",visitor:{fullName:$name,phone:$phone,email:("demo-" + ($phone|ltrimstr("+")) + "@example.test"),division:"Flight Test"},source:$source,scheduledStart:$start,scheduledEnd:$end} + (if $source=="WALK_IN" then {identityEvidence:[{face:$image,governmentId:$image}]} else {} end)' |
    curl -fsS "$API/visits" -H "Authorization: Bearer $4" -H 'Content-Type: application/json' --data-binary @-
}

lifecycle() {
  visit_id=$(printf '%s' "$1" | jq -er '.visit.id')
  qr=$(printf '%s' "$1" | jq -er .qrToken)
  jq -nc --arg qr "$qr" '{qrToken:$qr,gateId:"gate-blr-main"}' |
    curl -fsS "$API/checkin/qr" -H "Authorization: Bearer $SECURITY_TOKEN" \
      -H 'Content-Type: application/json' --data-binary @- | jq -er 'select(.status=="CHECKED_IN") | .badgeNo'
  curl -fsS "$API/checkin/emergency/branch-blr/presence" -H "Authorization: Bearer $SECURITY_TOKEN" |
    jq -e --arg id "$visit_id" 'any(.[]; .visit_id==$id)'
  curl -fsS -X POST "$API/checkin/$visit_id/checkout" -H "Authorization: Bearer $SECURITY_TOKEN" |
    jq -er 'select(.status=="CHECKED_OUT") | .status'
  curl -fsS "$API/checkin/emergency/branch-blr/presence" -H "Authorization: Bearer $SECURITY_TOKEN" |
    jq -e --arg id "$visit_id" 'all(.[]; .visit_id!=$id)'
}

lifecycle "$(create PRE_REG 'Demo pre-registration' '+919880000091' "$HOST_TOKEN")"
walkin=$(create WALK_IN 'Demo walk-in' '+919880000092' "$RECEPTION_TOKEN")
walkin_id=$(printf '%s' "$walkin" | jq -er '.visit | select(.status=="PENDING_APPROVAL") | .id')
step=$(curl -fsS "$API/approvals/pending?branchId=branch-blr" -H "Authorization: Bearer $APPROVER_TOKEN" |
  jq -er --arg id "$walkin_id" '.[] | select(.visitId==$id) | .id')
curl -fsS "$API/approvals/$step/decide" -H "Authorization: Bearer $APPROVER_TOKEN" \
  -H 'Content-Type: application/json' -d '{"decision":"APPROVED"}' | jq -e '.visitApproved'
lifecycle "$walkin"
```

### Employee directory and separate tab sign-ins

1. Open the same login URL in two tabs. Use `admin.blr@hal.example.com` in one and `super.admin@hal.example.com` in the other. Both local accounts use `Dev@12345`. Reload both tabs and verify their **Employee management** pages show Bengaluru-only and tenant-wide access respectively. After upgrading from older builds, sign in once per tab to replace the previous shared browser credentials.
2. As Branch Admin, add a Host, Approver, Security, or Reception employee at Bengaluru. Enter the name, email, employee ID and department. The form shows a generated initial password once. Share it directly through your approved channel. Existing or new departments are scoped to the selected branch.
3. As Super Admin, select another branch and create a Branch Admin. Test name/ID search, the branch and role filters, and page two of the unfiltered directory. Existing multi-assignment records appear once per assignment and are read-only.
4. Edit a test employee’s department or role, sign them in again, then select **Delete** → **Deactivate**. Old access and refresh tokens fail after an edit or deactivation. Use the **Inactive** filter to find the deactivated account. Historical visits and approvals stay linked.

### Bulk onboarding, international visitors, and checkout verification

1. As Branch Admin or Super Admin, open **Employee management → Bulk import** and select the target branch. Download the template or prepare a CSV/XLSX with these headers in any order:

   ```csv
   Full name,Email,Employee ID,Department
   Kiran Example,kiran.bulk@example.test,EMP-BULK-001,Quality
   ```

2. Choose the file and review the mapped rows. Excel import reads the first worksheet. Keep employee IDs formatted as text if they contain leading zeros. The limit is 50 rows and 1 MB. A supplied Branch column must match the selected branch.
3. Select **Import as Hosts**. A file’s Role column is ignored and the API always creates Hosts. If a row conflicts with an existing email or employee ID, the entire batch is rolled back. The new accounts appear at the top of the directory. Download and securely share the initial passwords before switching forms.
4. In both registration forms choose **Indian National** to use **+91**, or **Foreign National** to search the country list and apply its calling code. Enter national digits or paste a complete matching international number. The country options and phone prefix show the flag. Repeat for companions if needed. Confirm registration to see the pass and a brief paper-confetti burst. Reduced-motion settings skip the burst.
5. In the approval queue, confirm the latest registration is first. Create another pending visit, then re-trigger the earlier visit’s reminder at the gate. **Visit approvals** moves the reminded step above later-created visits after its next refresh, subject to the one-minute reminder cooldown.
6. At the gate, check out a visitor and reload **Emergency roll-call**. The checklist shows recent checkout times in IST and can filter to **Checked out today**. These rows stay out of the inside and accounted-for totals. The CSV includes both timestamps.

See the [development journey](docs/DEVELOPMENT_JOURNEY.md) for the full project history, [startup and registration diagrams](docs/VMS_09_WORKFLOW.md) for this stage, and the [VMS-08 workflow diagrams](docs/VMS_08_WORKFLOW.md) for roster import and checkout.

## 12. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Port 3306 or 33061 already in use | A host MySQL instance may use 3306. This Compose file binds 33061, so only a listener on 33061 conflicts. | Use 33061 to connect from the host. Free 33061 or update the port mapping and host commands together. |
| Docker cannot connect to daemon on macOS | Docker Desktop or the selected Colima VM is stopped, or Docker is using another context. | Start the selected Docker backend and check `docker version`. |
| `caching_sha2_password` authentication fails | An older client or reused development volume may use different authentication settings. | Use the supplied MySQL 8 image and driver. Recreate disposable volumes to apply the local native-password initialization. |
| LocalStack stays unhealthy or queues are missing | Its readiness hook failed before creating all resources. | Check `docker compose logs --tail=100 localstack`. Verify the bind-mounted `scripts/localstack-ready.sh` is executable and check the readiness status below. |
| NGINX cannot resolve upstream `api` or returns 502 | API startup failed or the containers are in separate Compose networks. | Check `docker compose ps -a` and `docker compose logs api web`. The web container now waits for API health. |
| Health or web returns a local 403 | A proxy intercepted loopback health traffic, or the NGINX user could not read an SPA file. | The image health commands bypass proxies. The frontend build sets readable output permissions. |
| MySQL cannot read a mounted schema file | The MySQL container user cannot read the bind mount. | Make both SQL files readable through the mount. Reset a disposable volume if the first boot partially initialized it. |
| npm stalls or build reports no disk space | The proxied Cloud builder needed its CA, and Docker exhausted its local disk during concurrent image work. | Supply the managed CA as a build secret in proxied environments and free disposable build caches. Keep TLS verification enabled. |

If Docker reports `port is already allocated`, the startup script retries the affected service with a Docker-assigned loopback port. To request automatic ports for Mailpit and LocalStack before starting, run:

```sh
VMS_MAIL_PORT=0 VMS_AWS_PORT=0 ./scripts/start-local.sh
docker compose port mailpit 8025
docker compose port localstack 4566
```

Use the published addresses shown by the script. Services inside Compose still reach Mailpit and LocalStack through their usual internal ports. The script starts published services one at a time, verifies their bindings, and waits for MySQL and the other dependencies before running migrations. An orphan warning for a stopped `localstack-init` container may appear during the upgrade.

To inspect queue and bucket provisioning, query LocalStack's readiness endpoint from its container:

```sh
docker compose exec -T localstack curl -fsS http://127.0.0.1:4566/_localstack/init/ready
docker compose logs --tail=80 localstack
```

Expect `hal-vms-ready.sh` to report `SUCCESSFUL`. A startup failure prints Compose status and recent service logs.

The startup script exits if a dependent service fails. View `docker compose ps -a` and `docker compose logs --tail=80 migrate seed localstack worker api`. If disk space is exhausted during an image build, run on a machine with enough Docker storage. If LocalStack prints Ready but times out, inspect its loopback health check and confirm you have the latest Compose file. Use the alternate ports from the quick start if another project already owns the defaults. Removing database volumes erases local data and is unnecessary for those checks.

## 13. Testing

Jest unit tests cover refresh replacement and gate success and failure cases. The HTTP integration tests use seeded MySQL and Redis and stub the SQS producer. Vitest covers accessible field validation and status messages. From the repo root, run `npm --prefix frontend ci`, `npm --prefix frontend test -- --maxWorkers=1`, and `npm --prefix frontend run build`. The k6 draft uses missing routes, credentials that differ from the seed, and dummy QR signatures. See the verification notes for what ran.

For a browser smoke test, follow the visit walkthrough above. At 360, 768, and 1440 px, open each workspace page and check for horizontal scrolling, clipped fields, and unreadable table rows. On mobile and tablet, use Tab and Enter to open the navigation and Escape to close it. With a gate device, scan a printed QR pass and confirm the badge prints at the expected size.

## 14. Deployment

The production root in Mumbai uses one EC2 instance with an Elastic IP and private RDS. Start with restricted bootstrap access through SSM. Switch the same environment to the approved company subdomain and HTTPS after acceptance.

GitHub Actions checks lint, types, isolated MySQL integration, Compose startup, Terraform and image scans. Trusted main can publish scanned image digests to ECR after activation. A protected manual workflow handles production releases and rollback. See the [production runbook](docs/production-runbook.md).

## 15. Known limitations and next steps

See the [HATSOFF recovery and registration guide](docs/VMS_11_RECOVERY.md) for the admin reset workflow, chronological list rules, mandatory emails and the API contract smoke test.

The full persistence walkthrough, startup timings, and release checks are in the [development journey](docs/VMS_10_PERSISTENCE_JOURNEY.md). Review the [bug register](bugs/README.md) before release. Single employee creation sends the welcome email after commit using `SMTP_URL` and `VISITOR_MAIL_FROM`. The response indicates whether SMTP accepted it. Visit entry uses live gadget capture, and phone dictation fills only a complete number.

The [production readiness audit](docs/production-readiness-audit.md) tracks outstanding privacy approval, image security, load capacity, and AWS validation.

### Historical verification notes

- The Cloud stack passed a clean `docker compose down -v` followed by `docker compose up -d --build` with local build overrides. The builder used the Cloud CA for the backend, a primed npm cache for the frontend, and a locally flattened copy of the upstream LocalStack 3.8 image to fit the Docker storage driver. Compose ran MySQL, Redis, LocalStack, the real API and worker, and NGINX. The frontend, API health, and Swagger responded with HTTP 200.
- The automatic seed completed before API startup. Two manual seed runs kept the same counts across 15 fixture tables, including eight users, eight role grants, and five sample visits. Production-mode seeding returned exit code 1.
- All eight accounts logged in and the role status matrix matched. A host-only visit started as `INVITED`. A signed QR created a MySQL presence row, and checkout removed it. The browser and curl walkthroughs completed both visits. The browser also displayed seeded branch presence.
- The TypeORM baseline migration, five backend unit tests, and four HTTP integration tests passed. In a separate production-mode login check with `LOGIN_RATE_LIMIT=200`, the first five invalid attempts returned 401 and the sixth returned 429. The k6 script passed inspection only.
- Unverified items are a clean macOS/Colima run and an unmodified Cloud image pull, physical camera scanning and printer output, SES/SNS delivery, AWS deployment, and 500-user load capacity. For the new identity workflow, fresh cross-platform runtime installation and real offline speech recognition still need device verification.

### Branch and pull request names

Use the next unused branch in the `feat/VMS-01`, `feat/VMS-02` sequence. Title its pull request `chore(feat/VMS-01): Short summary` using the branch number, and list the changes, files, and verification steps in the description.

See the [branding, voice entry and shared approvals guide](docs/VMS_11_BRANDING_AND_APPROVALS.md) for Super Admin settings, named approvers and the gate reminder queue.

### Bangalore production setup

Follow the [three-phase runbook](reviews/DEPLOYMENT_RUNBOOK.md), [AWS plan](reviews/AWS_PLAN.md), [CI/CD configuration](reviews/CI_CD.md), and [production checklist](reviews/PRODUCTION_CHECKLIST.md). Bootstrap uses the same production infrastructure and a separate synthetic database, with mail, password recovery, and S3 evidence writes disabled. Elastic IP HTTP access is limited to approved tester CIDRs, with SSM port forwarding as the default.

Production uses Node.js 24.22.3 on Ubuntu 24.04. Terraform defaults to ARM64 EC2 `t4g.large` and private MySQL 8.4 `db.t4g.medium`, with 50 GiB storage each. Deployments read mode-specific credentials from AWS Secrets Manager. Live delivery uses SES v2, and private S3 stores archived evidence alongside retained encrypted MySQL originals. The [readiness audit](docs/production-readiness-audit.md) describes latest evidence and blockers. Local Docker development continues to use its database, queue emulator and Mailpit. Use `VMS_SKIP_GIT_SYNC=1 ./scripts/start-local.sh` to start the current local checkout.
