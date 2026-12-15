# HAL Visitor Management System — Architecture

> Historical deployment reference. For current AWS setup, use the [production-only runbook](../reviews/DEPLOYMENT_RUNBOOK.md).

## Assumptions

1. **Tenant model**: HAL is the single tenant at launch; the schema is branch-scoped, with a `tenants` table so multi-tenant (other MNCs or HAL subsidiaries) can be enabled later without migration pain. Row-level scoping by `branch_id` (and `tenant_id` when multi-tenancy is switched on) rather than schema-per-tenant.
2. **Scale**: ~5,000 visitors/day across all branches at launch, peak 500 concurrent users, 3-year growth to ~25,000/day. Not web-scale; correctness and auditability beat exotic scaling.
3. **OTP/QR**: OTP via SMS (SNS) + email (SES); QR codes are signed tokens (HMAC-SHA256) so they can be validated offline at gates even if the API is degraded.
4. **Badge printing**: reception desks use standard network thermal/label printers; the app renders a printable badge (HTML/CSS) and the browser's print dialog drives the printer. No proprietary printer SDK.
5. **Compliance**: DPDP Act 2023 (India) primary, GDPR-ready controls (consent, retention, DSR/erasure) because vendors/hosts may be EU-linked.
6. **Auth**: local email/password + refresh rotation at launch; SAML/OIDC SSO available for corporate users, gated behind config.
7. **Check-in must never hard-depend on SMS/email providers** — provider failure degrades to "notification queued, check-in proceeds."

## Architecture Diagram

```mermaid
flowchart TB
    subgraph Edge
        CF[CloudFront] --> WAF[AWS WAF]
        WAF --> ALB[Application Load Balancer - Multi-AZ]
    end

    subgraph Users
        REC[Reception / Security Kiosk]
        HOST[Host Employee Portal]
        ADM[Admin Dashboards]
        MOB[Visitor mobile - invite links]
    end

    REC & HOST & ADM & MOB --> CF

    subgraph Compute[ECS Fargate - 3 AZs]
        API[nestjs-api task - private subnets]
        WORKER[worker task - queues/notifications/badges/reports]
    end

    ALB --> API

    subgraph Data
        RDS[(RDS MySQL 8 Multi-AZ +\n1 read replica)]
        REDIS[(ElastiCache Redis -\nsessions, OTP, rate limits,\nQR token blacklist)]
        S3P[(S3 - photos, ID docs,\nreports; SSE-KMS)]
    end

    subgraph Async
        SQS_N[SQS - notifications queue]
        SQS_J[SQS - jobs queue]
        SQS_DLQ[SQS DLQs]
        EVENT[EventBridge -\nretention, overstays cron]
    end

    subgraph Providers
        SES[SES email]
        SNS_SMS[SNS SMS]
        PUSH[Web push / WebSocket]
        WH[Outbound webhooks]
    end

    API --> RDS & REDIS & S3P
    API --> SQS_N & SQS_J
    WORKER --> SQS_N & SQS_J & RDS & S3P
    WORKER --> SES & SNS_SMS & PUSH & WH
    EVENT --> SQS_J
    API -. reads .-> RDS

    subgraph Obs[Observability]
        CW[CloudWatch Logs/Metrics/Alarms]
        XRAY[X-Ray tracing]
    end

    API & WORKER --> CW & XRAY
```

## Key Design Decisions

### D1 — Monolith-first (modular NestJS), workers as separate ECS tasks of the same image
- **Why**: 5k visitors/day is far below the point where microservices pay off. A modular monolith with enforced module boundaries (each module owns its tables; cross-module access via services/events only) gives transactional integrity for the check-in/approval lifecycle, one deploy artifact, and trivial local dev.
- **Trade-off considered**: microservices per branch function. Rejected: distributed transactions across approval → badge → notification would add saga complexity for zero load benefit. The seam is preserved: the `queue` module emits domain events on SQS, so extracting `notifications` or `reporting` into its own service later is a deployment change, not a rewrite.

### D2 — MySQL 8 on RDS Multi-AZ + 1 read replica; TypeORM with versioned migrations
- **Why**: relational integrity fits the approval/audit domain (an approval must reference a real visitor request; audit rows must never orphan). Read replica absorbs dashboard/report reads. TypeORM chosen over Prisma because the team needs raw cursor pagination and partial indexes where Prisma's abstraction leaks.
- **Trade-off**: TypeORM's decorator API is looser than Prisma's type generation. Mitigated by a repository pattern + integration tests against real MySQL in CI (testcontainers).

### D3 — Signed QR tokens (stateless) + Redis blacklist
- **Why**: gates must scan QR codes even under API degradation; the QR embeds `visitorVisitId` + expiry signed with HMAC-SHA256 (secret in Secrets Manager). Redis holds a revocation blacklist (e.g., invite canceled). Stateless verification means check-in latency is one Redis GET + one DB write.
- **Trade-off**: rotated signing keys require a dual-accept window; implemented via key version byte in the token.

### D4 — Asynchronous everything that isn't the write path
- **Why**: check-in and approval are synchronous (user is standing at the gate); emails, SMS, push, webhooks, badge rendering, report exports, screening against an updated watchlist are queued on SQS with idempotency keys, exponential backoff, and DLQs. Provider outage = queued retries, never a blocked gate.
- **Trade-off**: at-least-once delivery → all consumers idempotent (dedupe on `event_id` in Redis).

### D5 — RBAC as DB-driven roles + policies, not hardcoded role checks
- **Why**: Super Admin vs Branch Admin vs Security vs Host vs Approver differs per branch, and HAL wants to tune who can approve. Roles are rows; a policy table maps role→permission; a NestJS `PermissionsGuard` resolves per-request with a short Redis cache. Branch scoping is enforced in every repository query (`branch_id IN (user's branches)`), never in the controller only.
- **Trade-off**: one extra join per request; cached, ~µs cost.
- **Auth status codes**: 401 for missing/invalid token on protected routes; 403 only for authenticated users lacking a permission or acting outside their branch.

### D11 — HOST_ONLY approval semantics
- **Decision**: a visit with `approvalPolicy = HOST_ONLY` created by a host starts as **INVITED** with zero approval steps; the act of pre-registering is the host's approval. Check-in accepts both INVITED and APPROVED.
- **Why**: HOST_ONLY would otherwise require the host to approve a request they just made — pure ceremony, and it blocks the gate for no security gain. Explicit steps (HOST_THEN_APPROVER, APPROVER_ONLY) still gate visits where a second party must consent.
- **Walk-ins**: the local reception flow defaults to `HOST_ONLY` and can issue a QR immediately. Use `HOST_THEN_APPROVER` when a separate host decision is required.

### D6 — Personal data minimization and retention as first-class
- **Why**: DPDP/GDPR. ID documents and photos in S3 with SSE-KMS, per-object lifecycle (auto-delete after retention window, default 365 days, configurable per branch), purpose-scoped signed URLs (5-minute TTL), audit of every read of a document. Visitor rows pseudonymized on retention expiry (kept for aggregate stats), not hard-deleted, except on erasure request where supported.
- **Trade-off**: erasure request handling is more complex than "delete the row"; a documented erasure job handles S3 objects, audit chains (audit logs reference pseudonymous ids), and backups (erasure reapplied on restore; backups expire in 35 days).

### D7 — Idempotent writes
Every mutating endpoint accepts an `Idempotency-Key` header; the API stores request-hash → response in Redis for 24h and replays on retry. Check-in/out, approvals, and pre-registration are idempotent — safe for kiosk retries on flaky networks.

### D8 — Read strategy
- Cursor pagination (keyset) on all list endpoints — offset pagination only for small admin pickers.
- Read replica for: dashboards, reports, roll-call (read of "who is inside" must not add load to the primary). Writes and QR validation use the primary.

### D9 — Emergency mode
Per-branch flag. When on: writes restricted to check-out/roll-call, roll-call served from a materialized `presence` table (maintained on every check-in/out via trigger-in-code) + Redis snapshot, so the "who is inside" list is a single indexed read, live-updated over WebSocket to all screens at the branch.

### D10 — SSO
SAML/OIDC via a corporate IdC (assumed Azure AD/Entra). Local auth retained for reception kiosks (shared accounts, device-scoped). Mapping: IdP group → VMS role per branch.

## Visitor entry implementation

See the [visitor-entry guide](visitor-entry.md) for the active employee ID, meeting details, equipment approval, and SMTP delivery behavior. Gadget requests add a branch approval step even when the host selected the host-only policy.


### Walk-in identity evidence

Each walk-in roster member gets a row in `visit_identity_evidence`. Registration writes the face and government ID images in the same MySQL transaction as the visit. Gate check-in requires both a branch approval and a complete roster of evidence. `ix_visit_directory` supports tenant- and branch-scoped ordering by registration time. The private image routes audit each authorized read. The existing S3 document service remains separate from this flow.
