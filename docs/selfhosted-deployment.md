# Self-hosted production deployment (single Ubuntu PC, no AWS)

Runs Hatsoff VMS in production on Gilbert's own PC (`vms_admin@hatsoffvms`,
Ubuntu 26.10, Docker + Compose) at the root domain
`https://hatsoff-training.co.in` (`www` redirects to root). This replaces the
AWS-coupled `compose.production.yml` for this machine. Never use
`docker-compose.yml` here: it is the development stack with seeded accounts.

## Pending decisions (Gilbert / IT)

These are **not** decided yet and are not chosen by this document:

1. **Public access** — Cloudflare Tunnel (free, no port forwarding, works with
   dynamic IP/CGNAT) vs ISP static public IP + router forwarding 80/443 to a
   reverse proxy (e.g. Caddy) with automatic HTTPS. Either way only the `web`
   service is exposed; it publishes `127.0.0.1:8088` for the tunnel/proxy.
   HTTPS is required for browser camera access (QR scan / photo capture).
   If DNS moves to Cloudflare, copy existing MX/SPF/DKIM/TXT records first.
   Who manages DNS for `hatsoff-training.co.in` is still to confirm.
2. **SMTP provider** — e.g. Brevo/Resend free tiers or existing company mail.
   Configure SPF, DKIM and DMARC for the sending domain. Do not send mail
   directly from the PC's IP.
3. **Backup destination and retention** — off-PC location for database backups
   (see Backup below). A backup that only lives on this PC is not a backup.
4. IT items: wired Ethernet with a DHCP reservation fixing `192.168.31.109`,
   UPS, BIOS auto power-on after power loss, surge protector, and changing
   the Wi-Fi/server passwords that appeared in setup photos.

## Architecture

`compose.selfhost.yml` services, all `restart: unless-stopped` except the
one-shot migration:

| Service | Role | Reachable from |
| --- | --- | --- |
| `web` | React app + NGINX, proxies `/v1/` to `api:3000` | `127.0.0.1:8088` only |
| `api` | NestJS API (`VMS_DEPLOYMENT_MODE=selfhosted`) | Docker network only |
| `worker` | Queue consumer, visitor-pass mail, outbox relay | Docker network only |
| `db` | MySQL 8.0.46, named volume `db-data` | Docker network only |
| `redis` | Redis 7.4.9, AOF, named volume `redis-data` | Docker network only |
| `elasticmq` | SQS-compatible queue (replaces AWS SQS), volume `elasticmq-data` | Docker network only |
| `migrate` | TypeORM migrations, one-shot; runs automatically before `api`/`worker` start | — |

Key design points:

- **`selfhosted` deployment mode** behaves like `live` everywhere except
  production config validation (`backend/src/config/production.ts`): it allows
  the internal ElasticMQ endpoint with dummy credentials and internal `http:`
  queue URLs, makes `DB_TLS_CA` optional (MySQL is docker-network-local; TLS
  is still used if set), and requires SMTP email. Strong JWT/QR/OTP secrets,
  the identity data key, HTTPS reset origin and all other live checks stay
  enforced. Swagger stays off unless `ENABLE_SWAGGER=true`.
- **Queue**: ElasticMQ pre-creates `hal-vms-notifications` and `hal-vms-jobs`
  plus dead-letter queues (`infra/selfhost/elasticmq.conf`), with messages
  persisted on a volume. ElasticMQ has no authentication — never publish its
  port. It is a single node without replication; queued jobs also have the
  database outbox/notification records behind them.
- **Visitor evidence** (face photos, government ID, gadget photos) stays
  AES-256-GCM encrypted in MySQL (`visit_identity_evidence`); S3 archival is
  off and `DOCUMENTS_BUCKET`/`DOCUMENTS_KMS_KEY` must remain unset. There is
  no public file route. Trade-off: there is no off-database evidence copy, so
  the MySQL backup **and** a separate `IDENTITY_DATA_KEY` backup are critical,
  and evidence created while archival is off will not auto-archive to S3 later
  without a backfill.
- No development seed data: the seed refuses `NODE_ENV=production` and is not
  part of this Compose file. First data comes from the bootstrap below.

## First install

On the PC, in a checkout of this repository at the approved commit:

```bash
cp .env.example.selfhost .env.selfhost
chmod 600 .env.selfhost
# Edit .env.selfhost: replace every REPLACE_* value.
#   openssl rand -hex 32        (JWT / QR / OTP / DB passwords)
#   openssl rand -base64 32     (IDENTITY_DATA_KEY)
docker compose -f compose.selfhost.yml --env-file .env.selfhost build
docker compose -f compose.selfhost.yml --env-file .env.selfhost up -d
curl -fsS http://127.0.0.1:8088/v1/health
```

`up -d` runs the `migrate` one-shot first; `api` and `worker` start only
after it completes successfully. To re-run migrations manually:
`docker compose -f compose.selfhost.yml --env-file .env.selfhost run --rm migrate`.

### First tenant and Super Admin

Run the existing bootstrap once, inside the API image. It creates the tenant
(from `BRANDING_PUBLIC_TENANT_ID`), a Bengaluru (`BLR`) branch, a "Main Gate",
the six roles and the first Super Admin (argon2id; password read from stdin,
20–128 characters). It is **not idempotent** — running it again fails because
the tenant exists. Note the tenant name ("HATSOFF Aviation Services Limited"),
branch code/city and gate name are hardcoded in
`backend/src/config/bootstrap-bangalore.ts`; confirm they are acceptable or
adjust them in the UI/database afterwards.

```bash
docker compose -f compose.selfhost.yml --env-file .env.selfhost run --rm api \
  node dist/config/bootstrap-bangalore.js admin@example.com "Full Name" EMP001 "Branch address"
# type/paste the Super Admin password, then Ctrl-D
```

Then sign in at the public origin once public access is connected (or via an
SSH tunnel to `127.0.0.1:8088` before that) and create branches, gates and
staff accounts. Decide privacy/retention rules for face and government-ID
images before real visitor data is entered.

## Backup and restore

Back up, on a schedule, to the off-PC destination (pending decision):

1. **MySQL** — `mysqldump` of `hal_vms` (includes encrypted evidence):
   ```bash
   docker compose -f compose.selfhost.yml --env-file .env.selfhost exec -T db \
     sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction hal_vms' \
     | gzip > backups/hal_vms-$(date +%F).sql.gz
   ```
2. **`IDENTITY_DATA_KEY`** — stored separately from the database backup
   (password manager / sealed envelope). Without it, evidence is unreadable;
   with only it, nothing is exposed.
3. **`.env.selfhost`** — same protected place as the identity key.

Redis loss only forces users to log in again; ElasticMQ loss can drop queued
jobs, which the database outbox/notification state makes visible and
re-drivable. Test a restore before go-live: restore the dump into a scratch
MySQL, start the stack against it with the same `IDENTITY_DATA_KEY`, and check
sign-in plus one visitor record with evidence.

## Update and rollback

CI currently publishes images only to AWS ECR (arm64 default), so the default
path on this x86_64 PC is building locally from an approved commit:

```bash
git fetch && git checkout <approved-commit>
# take a database backup first (above)
docker compose -f compose.selfhost.yml --env-file .env.selfhost build
docker compose -f compose.selfhost.yml --env-file .env.selfhost up -d
curl -fsS http://127.0.0.1:8088/v1/health
```

Rollback is checking out the previous approved commit and repeating
build/up; restore the pre-update database backup only if a migration is not
backward-compatible. Future GitHub Actions deployment to this PC must use a
protected `production` environment with manual approval, deploy an exact
approved commit, back up before migrations, health-check, and never run
pull-request/fork code on a runner on or near this machine.

## Power cuts

All services restart automatically and data lives on named volumes, so after
power and internet return the stack should recover by itself (MySQL crash
recovery, ElasticMQ persisted messages, tunnel/proxy reconnect). The site is
unreachable during a long outage — one PC cannot avoid that without a
UPS/generator/cloud failover. Before go-live, do a deliberate power-cut test:
pull power, restore it, and verify the site, sign-in, a queued visitor-pass
email and evidence display all recover without manual steps. BIOS auto
power-on and a UPS (IT items above) make this hands-free.
