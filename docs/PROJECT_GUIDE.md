# HAL VMS project guide

> Historical deployment reference. For current AWS setup, use the [production-only runbook](../reviews/DEPLOYMENT_RUNBOOK.md).

## Part 1 — The big picture

### What happens to a visitor

A host can register a visitor ahead of time, or reception can register a walk-in. Both flows save a visitor identity and a separate visit, which holds the branch, host, planned time, and status. For pre-registration, the default `HOST_ONLY` policy treats registration as approval and creates an `INVITED` visit. Walk-ins require a recorded branch approver decision. A visitor gets a signed QR code from the person who registered them. The worker emails approved passes and sends host arrival and departure messages via SMTP. Read the [visitor-entry guide](visitor-entry.md) for employee ID validation, structured meeting details, group booking, vehicle number, gadget approval, and gate reminders. [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Approval plan](../backend/src/modules/approvals/approval-plan.service.ts) · [Worker](../backend/src/modules/queue/worker.main.ts)

At the gate, Security scans or pastes the QR. The API verifies it, checks the visit and gate, and records the arrival. The screen shows a printable badge. **Presence** is the database record that says the visitor is currently inside. At checkout the API records the departure and deletes the presence row. The Bengaluru presence screen polls this list. **Muster**, also called evacuation roll-call, means marking visitors accounted for after an evacuation. Authorised security and admin staff can mark the full booking accounted for. The API persists the mark on the presence row until checkout. [Gate service](../backend/src/modules/checkin/checkin.service.ts) · [Gate screen](../frontend/src/screens/security/SecurityCheckInOut.tsx) · [Presence screen](../frontend/src/screens/emergency/EmergencyRollCall.tsx)

### System context

Amazon Simple Email Service (SES) is the planned email provider. Amazon Simple Notification Service (SNS) is the planned SMS provider. Amazon Simple Storage Service (S3) stores objects such as documents. Single sign-on (SSO) means signing in through an identity provider. The application currently uses its local login. [Worker](../backend/src/modules/queue/worker.main.ts) · [Storage](../backend/src/modules/storage/storage.service.ts) · [Auth controller](../backend/src/modules/auth/auth.controller.ts) · [OpenAPI snapshot](../api/openapi.yaml)

```mermaid
flowchart LR
  Visitor -->|presents QR| Gate["Security and reception"]
  Host -->|registers visit| VMS["HAL VMS"]
  Gate -->|registers and scans| VMS
  Approver -->|records decision| VMS
  Admin["Branch and super admins"] -->|staff login| VMS
  VMS -->|browser print dialog| Printer
  VMS -.->|SMTP relay| SES
  VMS -.->|SMS stub| SNS
  VMS -.->|storage service without HTTP wiring| S3
  VMS -.->|documented SSO routes only| IdP["Identity provider"]
```

### Running containers

Redis stores short-lived application state. Amazon Simple Queue Service (SQS) holds work for the background **worker**, a process that reads messages independently of browser requests. LocalStack emulates AWS services locally. NGINX serves the React frontend and forwards API requests. [Compose](../docker-compose.yml) · [NGINX config](../frontend/nginx.conf) · [API entry point](../backend/src/main.ts) · [Queue producer](../backend/src/modules/queue/queue.producer.ts)

```mermaid
flowchart LR
  B["Browser"] -->|HTTP| W["web: NGINX"]
  W -->|"/v1/"| A["api: NestJS"]
  A -->|SQL| M[("MySQL")]
  A -->|keys and caches| R[("Redis")]
  A -->|publish| Q["SQS via LocalStack"]
  Q -->|poll and acknowledge| J["worker: Node"]
  J -->|seen event IDs| R
  A -.->|unwired storage methods| S["S3"]
```

### Visit lifecycle

The database defines all eight states below. Creation first writes `PENDING_APPROVAL` inside the transaction and commits either that state or `INVITED`. `APPROVED` on creation is a code branch that `matchRule()` cannot reach today. An assigned host or branch reviewer can decide the current step of a pending visit. An earlier unresolved step blocks later decisions. Final approval admits the visitor only after any gadget declarations were confirmed by a branch reviewer. No endpoint or job sets `EXPIRED` or `CANCELLED`. Gate expiry returns 410 without changing state. [Schema](../db/schema.sql) · [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Plan](../backend/src/modules/approvals/approval-plan.service.ts) · [Decisions](../backend/src/modules/approvals/approvals.service.ts) · [Gate service](../backend/src/modules/checkin/checkin.service.ts)

```mermaid
stateDiagram-v2
  [*] --> INVITED: POST visits, zero steps
  [*] --> PENDING_APPROVAL: POST visits, one or more steps
  PENDING_APPROVAL --> APPROVED: Final step approved
  PENDING_APPROVAL --> REJECTED: Assigned reviewer rejects
  INVITED --> CHECKED_IN: POST checkin QR or manual
  APPROVED --> CHECKED_IN: POST checkin QR or manual
  CHECKED_IN --> CHECKED_OUT: POST checkout
  state "EXPIRED (schema only)" as Expired
  state "CANCELLED (schema only)" as Cancelled
```

### One HTTP request

**Middleware** runs before the route. A **guard** decides whether it may run. An **interceptor** wraps the route to add behavior such as logging. A validation **pipe** checks or converts inputs that have runtime metadata. A **repository** is TypeORM's interface for reading or writing an entity, a class mapped to a database table. The following trace describes `POST /v1/visits`. A cache hit can return before validation and service logic. The global validation pipe uses runtime decorators on the visit, meeting and gadget request classes. [NGINX](../frontend/nginx.conf) · [Bootstrap](../backend/src/main.ts) · [App module](../backend/src/app.module.ts) · [Route](../backend/src/modules/visitors/visitors.controller.ts) · [Service](../backend/src/modules/visitors/visits.service.ts)

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as NGINX
  participant A as Nest API
  participant S as VisitsService
  participant D as TypeORM and MySQL
  B->>N: POST /v1/visits
  N->>A: Forward request
  A->>A: JWT middleware, throttler, permissions guard
  A->>A: Logging, idempotency, then validation pipe
  A->>S: VisitorsController.create calls createVisit
  S->>D: Repository calls and visit transaction
  D-->>S: Saved visit
  S-->>A: Visit and QR token
  A-->>N: 201 JSON or filtered error
  N-->>B: HTTP response
```

## Part 2 — Backend modules

All paths below are API paths. `Public` means the route has no permission requirement in `PermissionsGuard`. `Authenticated` means the route requires a valid access token without a named permission. The **tenant** is the organization owning the data. The **branch** is a site inside that organization. [App module](../backend/src/app.module.ts) · [Permission guard](../backend/src/common/guards/permissions.guard.ts)

### Auth

**Purpose.** Auth checks staff credentials and issues access tokens for signed-in requests. A JSON Web Token (JWT) carries signed user and role claims, and an opaque refresh token requests a replacement pair.

| Files | Responsibility |
| --- | --- |
| [auth.module.ts](../backend/src/modules/auth/auth.module.ts), [auth.controller.ts](../backend/src/modules/auth/auth.controller.ts) | Register the service and expose routes with login throttling. |
| [auth.service.ts](../backend/src/modules/auth/auth.service.ts) | Load credentials and roles, issue and rotate tokens, and check one-time passwords (OTP). |
| [jwt.strategy.ts](../backend/src/modules/auth/jwt.strategy.ts), [config.service.ts](../backend/src/config/config.service.ts) | Parse Bearer headers, read the Redis deny key, verify JWT issuer and signature, and set the 900-second token lifetime. |

**Data.** Reads `tenants.id`, `users.password_hash`, `users.is_active`, `users.mfa_enabled`, and branch grants in `user_roles`. Redis stores `rt:<hash>` with `userId` and `familyId` for 30 days, plus `otp:<purpose>:<target>`. A family is the intended chain of refresh tokens from one login. [Schema](../db/schema.sql) · [Redis store](../backend/src/common/redis.module.ts) · [Service](../backend/src/modules/auth/auth.service.ts)

| Method and path | Permission | Behavior |
| --- | --- | --- |
| POST `/v1/auth/login` | Public | 200 with a token pair or `mfaRequired`. Invalid credentials return 401. |
| POST `/v1/auth/refresh` | Public | Replaces a known refresh token. Success uses Nest's default 201. |
| POST `/v1/auth/mfa/verify` | Public | Checks an existing OTP and returns a boolean. |
| POST `/v1/auth/logout` | Authenticated | Deletes the supplied refresh token's Redis key. |
| GET `/v1/auth/me` | Authenticated | Returns `{ok:true}`. |

[Auth controller](../backend/src/modules/auth/auth.controller.ts) · [Auth service](../backend/src/modules/auth/auth.service.ts)

1. `login()` calls `loadUserByEmail()`, which picks the first tenant, then reads the active user and role grants. The Argon2 password check gates `issueTokens()`.
2. `refresh()` looks up the SHA-256 token hash, deletes the old key, reloads roles with `loadUser()`, and calls `issueTokens()`. That call generates a fresh family ID.
3. On a cache miss it checks `rtfam:<hash>`. This path would call `revokeFamily()`, but the marker is never written and the revocation method is empty. [Auth service](../backend/src/modules/auth/auth.service.ts)

```mermaid
sequenceDiagram
  participant C as Client
  participant A as AuthService
  participant D as MySQL
  participant R as Redis
  C->>A: login
  A->>D: loadUserByEmail and role grants
  A->>A: Compare password hash
  A->>R: Store refresh hash if no MFA gate
  A-->>C: Token pair or MFA-required response
  C->>A: refresh
  A->>R: Read rt hash
  alt Known token
    A->>R: Delete old key and store replacement
    A-->>C: New pair after reloading roles
  else Unknown or used token
    A->>R: Look for rtfam marker
    Note over A,R: Marker writer and revokeFamily are stubs
    A-->>C: 401
  end
```

**Failures and security.** DB or Redis errors can prevent login and refresh. Concurrent refresh requests can both read the token before deletion. Logout does not invalidate the access token. Login throttling defaults to five attempts per minute outside development and is in memory per API process. MFA stops at the challenge flag or OTP boolean, with no issuance route, SMS delivery, or token exchange; SSO has no controller. **Status:** local login and basic rotation implemented; replay, MFA, and SSO incomplete. [Service](../backend/src/modules/auth/auth.service.ts) · [Throttle](../backend/src/modules/auth/auth.controller.ts) · [App module](../backend/src/app.module.ts)

### RBAC and permissions

**Purpose.** Role-based access control (RBAC) grants named actions to roles. Branch scoping limits a grant to the site where it applies.

**Files/data/endpoints.** [permissions.ts](../backend/src/common/permissions.ts) defines keys, [permissions.guard.ts](../backend/src/common/guards/permissions.guard.ts) reads route metadata and validates it, and [redis.module.ts](../backend/src/common/redis.module.ts) holds the live role map. It has no routes of its own. Auth reads `roles.code` and `user_roles.branch_id`; `permissions` and `role_permissions` are seeded but the guard loads the code map. [Schema](../db/schema.sql) · [Seed](../backend/scripts/seed.mjs)

1. `canActivate()` reads `RequirePermissions` metadata and checks `req.user`.
2. It reads `branchId` from params, query, then body, filters grants to that branch when present, and loads `rbac:<role>` with a five-minute cache.
3. It verifies all requested permissions. A super admin bypasses the branch and named-permission checks. Gate writes also call `assertResourcePermission()` on the database row's tenant and branch. [Guard](../backend/src/common/guards/permissions.guard.ts) · [Gate service](../backend/src/modules/checkin/checkin.service.ts)

```mermaid
sequenceDiagram
  participant N as Nest router
  participant G as PermissionsGuard
  participant R as Redis
  N->>G: canActivate with route metadata and user
  alt Protected route without user
    G-->>N: 401
  else Named permission required
    G->>G: Select grants for requested branch
    G->>R: Read role permission cache
    opt Cache miss
      G->>G: Load code role map
      G->>R: Cache for five minutes
    end
    G-->>N: Allow or 403
  else Public or authenticated-only route
    G-->>N: Allow if its user requirement passed
  end
```

**Failures and security.** Redis failure has no fail-open path for cached permission reads. A route addressed only by resource ID needs a second branch check. The approval decision route checks the visit branch and reviewer assignment. Access claims can outlive a database grant change until the token expires. **Status:** implemented with gaps in resource-level enforcement. [Guard](../backend/src/common/guards/permissions.guard.ts) · [Approval service](../backend/src/modules/approvals/approvals.service.ts)

### Users

The employee directory exposes `GET /v1/employees`, `POST /v1/employees`, `PATCH /v1/employees/:id`, and `DELETE /v1/employees/:id`. It checks tenant, branch and role assignment, then writes the identity and role grant in one transaction. A branch administrator manages only non-admin accounts within their scope. Editing or deactivating increases `users.auth_version`, which the JWT middleware and refresh flow compare against the issued tokens. [Controller](../backend/src/modules/users/employees.controller.ts) · [Service](../backend/src/modules/users/employees.service.ts) · [Migration](../backend/src/migrations/0006-employee-directory.ts)

**Purpose.** User records represent staff identities and their branch assignments. Auth reads them even though the Users module has no handlers.

**Files/data/endpoints.** [users.module.ts](../backend/src/modules/users/users.module.ts) is empty. `users` stores `tenant_id`, `email`, `password_hash`, `is_active`, and `sso_subject`. `user_roles` joins a user to a role and optional branch. No Users endpoint exists. [Schema](../db/schema.sql) · [Auth queries](../backend/src/modules/auth/auth.service.ts)

1. The seed creates users and grants.
2. Auth reads them with `loadUserByEmail()` or `loadUser()`. [Seed](../backend/scripts/seed.mjs) · [Auth service](../backend/src/modules/auth/auth.service.ts)

```mermaid
sequenceDiagram
  participant S as Seed script
  participant D as MySQL users and grants
  participant A as AuthService
  S->>D: Insert or update fixture rows
  A->>D: Look up credentials and grants
  D-->>A: User and branch roles
```

**Failures and security.** The login lookup requires an active account; refresh checks that the account is active and its authorization version still matches. A DB outage blocks these lookups. Employee role assignment is available through the scoped directory. SSO admin endpoints are absent. **Status:** representative module; staff data and auth queries implemented. [Auth service](../backend/src/modules/auth/auth.service.ts) · [OpenAPI snapshot](../api/openapi.yaml)

### Branches

**Purpose.** A branch groups gates, departments, and rooms. Its tenant ID is used to scope gate operations and presence reads.

**Files/data/endpoints.** [branches.module.ts](../backend/src/modules/branches/branches.module.ts) is empty. The seed manages `branches`, `departments`, and `gates`; schema includes `meeting_rooms`, `branches.emergency_mode`, and `branches.retention_days`. Branch CRUD, room lookup, and emergency toggles have no routes. [Schema](../db/schema.sql) · [Seed](../backend/scripts/seed.mjs)

1. `createVisit()` checks that the host has a `HOST` grant at the requested tenant and branch.
2. `performCheckIn()` verifies that the gate is active and belongs to the visit branch. [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Gate service](../backend/src/modules/checkin/checkin.service.ts)

```mermaid
sequenceDiagram
  participant S as Visit or gate service
  participant D as MySQL
  S->>D: Validate branch host or gate
  D-->>S: Matching row or empty result
```

**Failures and security.** Missing host or ineligible gate returns 403. DB failure blocks writes. `emergency_mode` is read by the gate query and has no effect on the decision. **Status:** branch data used by visits; administration is scaffolded. [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Gate service](../backend/src/modules/checkin/checkin.service.ts)

### Visitors and screening

**Purpose.** A visitor row identifies a person across repeated visits. **Screening** is checking for restrictions such as a blacklist or watchlist before allowing registration.

**Files/data/endpoints.** [visitors.module.ts](../backend/src/modules/visitors/visitors.module.ts) wires [entities.ts](../backend/src/modules/visitors/entities.ts), [screening.service.ts](../backend/src/modules/visitors/screening.service.ts), and [visitors.controller.ts](../backend/src/modules/visitors/visitors.controller.ts). The identity fields are `tenant_id`, `identity_hash`, contact details, and blacklist flags. `watchlist` and `screening_results` exist in SQL. `POST /v1/visitors/:id/photo` requires `visitor.create` and returns success without saving the photo. The visitor directory supports branch-scoped search and paginated listing. The walk-in visit request is the entry point for identity evidence. Blacklist administration remains unwired. [Schema](../db/schema.sql) · [Controller](../backend/src/modules/visitors/visitors.controller.ts)

1. `resolveVisitor()` calls `identityHash()` on the tenant, trimmed lowercased phone, and optional email.
2. It finds the matching visitor or inserts one, then `screen()` checks the blacklist flag. Its repeat test counts records by the visitor's unique ID, so it does not count past visits. [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Screening service](../backend/src/modules/visitors/screening.service.ts)

```mermaid
sequenceDiagram
  participant V as VisitsService
  participant D as Visitor repository
  participant S as ScreeningService
  V->>D: Find identity hash within tenant
  opt New identity
    V->>D: Insert visitor
  end
  V->>S: screen tenant and visitor
  S-->>V: Blacklisted or proceed
```

**Failures and security.** Concurrent first-time registration can hit the identity unique key. The identity and visit writes share a transaction. Watchlist matching and screening-result writes are unwired. **Status:** identity reuse and blacklist checks implemented; walk-in capture is implemented alongside representative S3 storage. [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Schema](../db/schema.sql) · [Worker](../backend/src/modules/queue/worker.main.ts)

### Visits

**Purpose.** A visit schedules a lead visitor and any companions with a host at a branch. The service chooses the starting status, signs a QR token, and publishes queue messages.

**Files/data.** [visits.service.ts](../backend/src/modules/visitors/visits.service.ts) implements creation and signing. [visitors.controller.ts](../backend/src/modules/visitors/visitors.controller.ts) exposes the routes. [entities.ts](../backend/src/modules/visitors/entities.ts) maps `visits` with `visitor_id`, `host_user_id`, `branch_id`, `source`, schedule, status, approval policy, vehicle number, and companion roster. [Schema](../db/schema.sql)

| Method and path | Permission | Behavior |
| --- | --- | --- |
| POST `/v1/visits` | `visit.create` | Creates either source and returns the visit and QR token. |
| GET `/v1/visits/:id/invite/resend` | `visit.update` | Stub returns `queued:true` without publishing. |
| POST `/v1/visits/:id/nda` | `checkin.execute` | Stub accepts a signature-shaped body and returns success. |
| POST `/v1/visits/:id/assets` | `checkin.execute` | Stub returns success without writing assets. |
| POST `/v1/visits/:id/vehicle` | `checkin.execute` | Stub returns success without writing a vehicle record. |

[Visit controller](../backend/src/modules/visitors/visitors.controller.ts)

1. `createVisit()` parses the dates, verifies the host and branch, then calls `resolveVisitor()` and `screen()`.
2. It writes the visit and calls `ApprovalPlanService.build()` in the same transaction. `signQr()` adds a message authentication code to the ID and expiry. The expiry is scheduled end plus six hours.
3. It awaits `enqueueScreening()` for both sources and `enqueueInvite()` for `PRE_REG` before committing. The worker acknowledges the invite job without delivering it. [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Worker](../backend/src/modules/queue/worker.main.ts)

```mermaid
sequenceDiagram
  participant H as Host UI
  participant V as VisitsService
  participant D as MySQL
  participant Q as SQS
  participant W as Worker
  H->>V: POST visits with PRE_REG
  V->>D: Verify host and resolve visitor
  V->>V: Screen, plan approval, and sign QR
  V->>Q: Publish screening and invite
  V->>D: Save final starting status and commit
  V-->>H: Visit and QR for manual sharing
  Q->>W: Deliver invite job
  Note over W: sendInvite is a placeholder
```

```mermaid
flowchart LR
  R["Reception form"] --> V["POST visits with WALK_IN"]
  V --> S["Resolve identity and screen"]
  S --> A["Build approval plan"]
  A --> Q["Return QR after successful write"]
  Q --> G["Gate check-in and printable badge"]
  R -.-> U["Photo and government ID required; phone OTP outside the flow"]
```

**Failures and security.** Invalid dates return 422; blacklist matches return 409. Queue publication failures abort the visit transaction. There is no transactional outbox, meaning a database table of messages to publish after commit, so a message sent before a failed commit can remain in the queue. `INVITED` and `APPROVED` are gate-eligible. The API enforces identity evidence for walk-ins at registration and check-in. Reception visually checks the document. Phone OTP is unavailable. **Status:** walk-in identity capture and gate checks are implemented. [Visit service](../backend/src/modules/visitors/visits.service.ts) · [Walk-in screen](../frontend/src/screens/reception/WalkInRegistration.tsx) · [Gate service](../backend/src/modules/checkin/checkin.service.ts)

### Approvals

**Purpose.** An approval plan describes which decisions a visit needs. A decision updates one step and may update the visit.

**Files/data/endpoints.** [approvals.module.ts](../backend/src/modules/approvals/approvals.module.ts) wires [approval-plan.service.ts](../backend/src/modules/approvals/approval-plan.service.ts), [approvals.service.ts](../backend/src/modules/approvals/approvals.service.ts), and [approvals.controller.ts](../backend/src/modules/approvals/approvals.controller.ts). `approval_steps` includes `seq`, `approver_user_id`, `approver_role`, `status`, and `reminded_at`. `auto_approve_rules` stores intended matching criteria. [Schema](../db/schema.sql)

| Method and path | Permission | Behavior |
| --- | --- | --- |
| GET `/v1/approvals/pending` | `visit.approve` | Returns actionable pending steps assigned to this reviewer at the selected branch. |
| POST `/v1/approvals/visits/:visitId/remind` | `checkin.execute` | Queues email for the current step and marks the card in this branch. |
| GET `/v1/approvals/history` | `visit.approve` | Returns reviewer-scoped recorded decisions by branch and date. |
| POST `/v1/approvals/:stepId/decide` | `visit.approve` | Locks a step and writes a decision. |

[Approval controller](../backend/src/modules/approvals/approvals.controller.ts) · [Decision service](../backend/src/modules/approvals/approvals.service.ts)

1. `build()` calls `matchRule()`, which always returns `NONE`. It saves zero steps for `HOST_ONLY`, one role step for `APPROVER_ONLY`, and an assigned host step plus a role step for `HOST_THEN_APPROVER`.
2. `decide()` locks the step and visit, verifies assignment and order, and requires the branch reviewer to confirm any declared gadgets. The last approved step grants entry.
3. Gate staff can call `remind()` for the current step. The worker checks that the step is still actionable, then emails its assignee or eligible branch role. Scheduled escalation remains outside the current workflow. [Plan](../backend/src/modules/approvals/approval-plan.service.ts) · [Decision service](../backend/src/modules/approvals/approvals.service.ts) · [Schema](../db/schema.sql)

```mermaid
sequenceDiagram
  participant C as Approval controller
  participant S as ApprovalsService
  participant D as MySQL
  C->>S: decide step
  S->>D: SELECT step and visit FOR UPDATE
  alt Pending step
    S->>D: Write step and conditional visit status
    S-->>C: Decision result
  else Missing or previously decided
    S-->>C: 404 or 409
  end
```

```mermaid
flowchart TD
  P["build: matchRule returns NONE"] --> C{"Policy"}
  C -->|HOST_ONLY or AUTO| I["Zero steps and INVITED"]
  C -->|APPROVER_ONLY| A["One approver step"]
  C -->|HOST_THEN_APPROVER| H["Host step and approver step"]
  P -.-> X["Auto-approval branch unreachable"]
```

**Failures and security.** A database error rolls back the decision. Tenant and branch scope, assignment, prior decisions, and a valid decision are enforced on the server. Rejected or pending visits cannot check in. [Decision service](../backend/src/modules/approvals/approvals.service.ts) · [Approval screen](../frontend/src/screens/approvals/Approvals.tsx)

### Check-in, checkout, and current presence

**Purpose.** The gate manages the transition between an expected visit and someone inside the branch. Each arrival or departure updates the visit and presence together in MySQL.

**Files/data.** [checkin.module.ts](../backend/src/modules/checkin/checkin.module.ts) wires [checkin.controller.ts](../backend/src/modules/checkin/checkin.controller.ts) and [checkin.service.ts](../backend/src/modules/checkin/checkin.service.ts). Arrival writes `visits.checked_in_at`, `checked_in_gate`, and `badge_no`. Departure writes `checked_out_at`. `presence.visit_id` is its primary key. [Schema](../db/schema.sql)

| Method and path | Permission | Behavior |
| --- | --- | --- |
| POST `/v1/checkin/qr` | `checkin.execute` | Checks the signed QR and its Redis revocation marker. |
| POST `/v1/checkin/manual` | `checkin.execute` | Uses a visit ID directly and applies the same gate and status policies. |
| POST `/v1/checkin/:visitId/checkout` | `checkout.execute` | Records departure and removes presence. |
| GET `/v1/checkin/emergency/:branchId/presence` | `visit.read` | Returns current presence sorted by arrival for the requested branch and caller's tenant. |

[Gate controller](../backend/src/modules/checkin/checkin.controller.ts) · [Gate service](../backend/src/modules/checkin/checkin.service.ts)

1. `checkInByQr()` calls `verifyQr()`. Invalid, expired, or revoked tokens return 410. The manual route skips this token check.
2. `performCheckIn()` locks the row with `SELECT … FOR UPDATE`. That lock makes a simultaneous scan of the same visit wait. It verifies the caller's tenant and branch permission, active gate, blacklist, visit status, and time window.
3. The service updates the visit, inserts or updates presence, queues a host notice, and returns badge HTML. `checkOut()` holds a row lock while marking departure and removing presence. [Gate service](../backend/src/modules/checkin/checkin.service.ts)

```mermaid
sequenceDiagram
  participant C as Gate client
  participant G as CheckinService
  participant R as Redis
  participant D as MySQL
  participant Q as SQS
  C->>G: Signed QR and gate ID
  G->>R: Check QR revocation after signature verification
  G->>D: Lock visit and check tenant, role, gate and status
  G->>D: Update visit and upsert presence
  G->>Q: Queue arrival notice
  G-->>C: Commit and return badge HTML
  C->>G: Check out by visit ID
  G->>D: Lock visit, update departure, remove presence
  G->>Q: Queue departure notice
  G-->>C: Commit and return CHECKED_OUT
```

```mermaid
sequenceDiagram
  participant U as Presence screen
  participant A as CheckinController
  participant D as MySQL
  loop Every ten seconds
    U->>A: GET branch presence
    A->>D: rollCall filtered by branch and tenant
    D-->>A: Current presence rows, accounted set to zero
    A-->>U: Render names, hosts, badges and arrival times
  end
  Note over U,D: Emergency flag changes and evacuation marking are missing
```

**Failures and security.** A concurrent retry with a different key sees the committed state and fails the status check. Redis is required for QR revocation lookup. Arrival catches an SQS publishing failure and commits with `hostNotified:false`; departure does not catch it and the transaction rolls back. That field means queue publication, not actual delivery. Badge HTML escapes visitor, company, and host text. `pin` is accepted but unused, and emergency mode does not block the gate. **Status:** gate and presence implemented; evacuation workflow missing. [Gate service](../backend/src/modules/checkin/checkin.service.ts) · [Presence screen](../frontend/src/screens/emergency/EmergencyRollCall.tsx)

### Notifications, queues, and worker

**Purpose.** A producer sends job messages so a separate process can act on them. A dead-letter queue (DLQ) is a queue for messages that repeatedly fail processing.

**Files/data/endpoints.** [queue.module.ts](../backend/src/modules/queue/queue.module.ts) exports [queue.producer.ts](../backend/src/modules/queue/queue.producer.ts). [worker.main.ts](../backend/src/modules/queue/worker.main.ts) polls, dispatches, and deletes messages. [notifications.module.ts](../backend/src/modules/notifications/notifications.module.ts) is empty. The worker records successfully processed event IDs in Redis for seven days. The unused SQL `notifications` table has `channel`, `status`, `attempts`, and `next_retry_at`. No notification routes exist. [Schema](../db/schema.sql)

1. `QueueProducer.send()` publishes a JSON body with `eventId`, `type`, `payload`, and timestamp.
2. `runWorker()` runs two `poll()` loops. Each waits up to 20 seconds for a batch of 10, skips known IDs, calls the matching handler, marks the ID seen, and deletes the message.
3. The worker uses `createVisitorMailer()` for invites, check-in, and checkout. It looks up the visitor and host within the visit tenant and sends through SMTP. Terraform describes DLQ redrive after five receives. Compose creates the DLQ names and uses the queue visibility timeout for retry. [Producer](../backend/src/modules/queue/queue.producer.ts) · [Worker](../backend/src/modules/queue/worker.main.ts) · [Terraform](../infra/terraform/main.tf) · [Compose](../docker-compose.yml)

```mermaid
sequenceDiagram
  participant P as QueueProducer
  participant Q as SQS
  participant W as Worker
  participant R as Redis
  participant M as SMTP relay
  P->>Q: Send event ID and payload
  W->>Q: Poll
  Q-->>W: Batch
  W->>R: Check processed event key
  opt New ID
    W->>M: Send invitation, gate notification or approval reminder
    W->>R: Save event ID with expiry
  end
  alt Success
    W->>Q: Delete message
  else Handler or Redis error
    Note over W,Q: Leave for retry after visibility timeout
    Note over Q: Terraform configures DLQ redrive
  end
```

**Failures and security.** A failed poll pauses five seconds before retry. A failed handler or Redis call leaves the message for redelivery. The worker uses a seven-day replay record after successful processing. A process failure between SMTP delivery and writing the record can repeat the email. Messages can contain a QR token or visitor name. **Status:** SQS and SMTP email are implemented. SMS, notification center, retention, and webhooks remain incomplete. [Worker](../backend/src/modules/queue/worker.main.ts) · [Producer](../backend/src/modules/queue/queue.producer.ts)

### Audit

**Purpose.** An audit record describes an action and the person or process responsible. The audit module supplies database methods for recording and reading those entries.

**Files/data/endpoints.** [audit.module.ts](../backend/src/modules/audit/audit.module.ts) exports [audit.service.ts](../backend/src/modules/audit/audit.service.ts). `audit_log` includes tenant, branch, actor, action, entity, before and after JSON, and request ID. It has no HTTP endpoints or lifecycle write callers. [Schema](../db/schema.sql) · [Visits module](../backend/src/modules/visitors/visitors.module.ts)

1. `record()` serializes before and after values and inserts a row if called.
2. `tail()` constructs a read by entity kind and ID, with an optional cursor, a marker used to resume a list. No route calls either method. [Audit service](../backend/src/modules/audit/audit.service.ts)

```mermaid
sequenceDiagram
  participant C as Potential caller
  participant A as AuditService
  participant D as MySQL
  C-->>A: record or tail, unwired
  A->>D: Insert or read audit_log
```

**Failures and security.** There is no fallback if the DB fails. The service does not mask supplied JSON or apply tenant scope to `tail()`. The cursor parameter list includes the optional cursor even when the SQL omits its placeholder. **Status:** representative methods; comprehensive audit and retention missing. [Audit service](../backend/src/modules/audit/audit.service.ts)

### Storage

**Purpose.** The storage service provides low-level operations for visitor files. A presigned URL is a short-lived link that lets a holder read one object without their own AWS credentials.

**Files/data/endpoints.** [storage.module.ts](../backend/src/modules/storage/storage.module.ts) exports [storage.service.ts](../backend/src/modules/storage/storage.service.ts). SQL `documents` stores owner kind and ID, object key, checksum, and expiry. The storage methods do not write that table. The legacy photo route is a stub. Per-visit walk-in evidence uses private image read routes and a separate MySQL table. [Schema](../db/schema.sql) · [Visit controller](../backend/src/modules/visitors/visitors.controller.ts) · [OpenAPI](../api/openapi.yaml)

1. `uploadDocument()` checks bytes and the declared MIME type, which is the file type supplied by the caller.
2. It uses `PutObject` with a generated key, a checksum, and KMS encryption. `signedReadUrl()` defaults to 300 seconds. `delete()` removes the object by key. [Storage service](../backend/src/modules/storage/storage.service.ts)

```mermaid
sequenceDiagram
  participant C as Potential caller
  participant S as StorageService
  participant O as S3
  C-->>S: uploadDocument, unwired
  S->>S: Check size and declared type
  S->>O: Put object with KMS and checksum
  O-->>S: Result
  S-->>C: Key, hash and size
```

**Failures and security.** SDK errors propagate. The advertised content sniffing, audit, ownership check, and document metadata persistence are absent. The S3 client uses the SDK's default endpoint. **Status:** representative helper methods, the separate walk-in evidence flow stores images in MySQL. [Storage service](../backend/src/modules/storage/storage.service.ts)

### Health

**Purpose.** The liveness route shows that the HTTP process can answer. Compose uses it to decide when to start the web container.

**Files/data/endpoints.** [health.controller.ts](../backend/src/modules/health.controller.ts) owns public `GET /v1/health`; it returns service name and process uptime. It reads no tables or queues. [Dockerfile](../backend/Dockerfile) · [Compose](../docker-compose.yml)

1. The Docker probe calls `/v1/health` directly.
2. `HealthController.check()` returns the process's uptime. [Health controller](../backend/src/modules/health.controller.ts)

```mermaid
sequenceDiagram
  participant D as Docker
  participant H as HealthController
  D->>H: GET /v1/health
  H-->>D: 200 and uptime
```

**Failures and security.** The route can still return 200 after a dependency failure if the API stays up. The worker has no HTTP server and its Compose HTTP probe is disabled. **Status:** liveness implemented; dependency readiness missing. [Health controller](../backend/src/modules/health.controller.ts) · [Compose](../docker-compose.yml)

### Redis and common HTTP code

**Purpose.** Shared code supplies the cache connection, request logging, and response error format. An **idempotency key** is a client-supplied identifier the server can use to replay a previous response for the same write.

**Files/data/endpoints.** [redis.module.ts](../backend/src/common/redis.module.ts) exposes the shared connection and Redis methods. [auth.types.ts](../backend/src/common/auth.types.ts) defines authenticated claims. [public.decorator.ts](../backend/src/common/public.decorator.ts) sets metadata; the permissions guard uses permission metadata rather than the public flag. [idempotency.interceptor.ts](../backend/src/common/interceptors/idempotency.interceptor.ts) stores `idem:<hash>` records. [logging.interceptor.ts](../backend/src/common/interceptors/logging.interceptor.ts), [logger.ts](../backend/src/common/logger.ts), and [http-exception.filter.ts](../backend/src/common/filters/http-exception.filter.ts) format logs and errors. [config.service.ts](../backend/src/config/config.service.ts), [config.module.ts](../backend/src/config/config.module.ts), [data-source.ts](../backend/src/config/data-source.ts), and [0001-init.ts](../backend/src/migrations/0001-init.ts) wire environment configuration and the CLI migration. No common module exposes HTTP routes. [Bootstrap](../backend/src/main.ts)

1. `LoggingInterceptor.intercept()` accepts `X-Request-Id` or generates one and logs route and elapsed time.
2. `IdempotencyInterceptor.intercept()` applies to authenticated POST, PATCH, and PUT requests with a header. It keys by tenant, user, method, URL, and supplied key, then compares a hash of the JSON body.
3. A match replays the body. A payload mismatch returns 422. A cache miss runs the handler and stores its response for 24 hours. [Logging](../backend/src/common/interceptors/logging.interceptor.ts) · [Idempotency](../backend/src/common/interceptors/idempotency.interceptor.ts)

```mermaid
sequenceDiagram
  participant C as Authenticated client
  participant I as IdempotencyInterceptor
  participant R as Redis
  participant H as Route handler
  C->>I: Write with Idempotency-Key
  I->>R: Get scoped key
  alt Cached and body matches
    I-->>C: Replay response body
  else Same key and changed body
    I-->>C: 422
  else Cache miss
    I->>H: Process write
    H-->>I: Result
    I->>R: Store for 24 hours
    I-->>C: Return result
  end
```

**Failures and security.** Two simultaneous misses can both run the handler. A failed Redis cache write may surface an error after MySQL committed. The exception filter generates a fresh response request ID, so it may differ from the one in the logs. **Status:** replay and logging implemented; atomic replay reservation and full request correlation missing. [Idempotency](../backend/src/common/interceptors/idempotency.interceptor.ts) · [Error filter](../backend/src/common/filters/http-exception.filter.ts)

### Entity relationships and indexes

The diagrams cover all 23 tables in `db/schema.sql`. Relationship labels identify declared foreign keys (database constraints) and logical references the application or schema names imply. Tables can appear more than once for context. Primary keys identify rows and support point lookups; MySQL also indexes foreign-key columns as needed. The table below covers all explicit secondary keys, including uniqueness rules. SQL names are shortened only in diagram labels. [Schema](../db/schema.sql) · [Entity mappings](../backend/src/modules/visitors/entities.ts)

```mermaid
erDiagram
  TENANTS ||--o{ BRANCHES : fk
  BRANCHES ||--o{ DEPARTMENTS : fk
  BRANCHES ||--o{ GATES : fk
  BRANCHES ||--o{ MEETING_ROOMS : fk
  TENANTS ||..o{ USERS : logical
  USERS ||--o{ USER_ROLES : fk
  ROLES ||--o{ USER_ROLES : fk
  BRANCHES o|--o{ USER_ROLES : fk_nullable
  ROLES ||--o{ ROLE_PERMISSIONS : fk
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : fk
```

```mermaid
erDiagram
  TENANTS ||..o{ VISITORS : logical
  VISITORS ||--o{ VISITS : fk
  BRANCHES ||--o{ VISITS : fk
  USERS ||--o{ VISITS : host_fk
  MEETING_ROOMS o|..o{ VISITS : logical
  DEPARTMENTS o|..o{ VISITS : logical
  VISITS ||--o| PRESENCE : fk
  VISITS ||--o{ APPROVAL_STEPS : fk
  BRANCHES ||--o{ AUTO_APPROVE_RULES : fk
  TENANTS ||..o{ WATCHLIST : logical
  VISITS ||--o{ SCREENING_RESULTS : fk
```

```mermaid
erDiagram
  VISITS ||--o{ ASSETS : fk
  VISITS ||--o{ VEHICLES : fk
  VISITS o|..o{ OTP_CODES : logical
  VISITS o|..o{ NOTIFICATIONS : logical
  TENANTS ||..o{ AUDIT_LOG : logical_tenant
  VISITS o|..o{ DOCUMENTS : polymorphic_owner
  VISITORS o|..o{ DOCUMENTS : polymorphic_owner
  ASSETS o|..o{ DOCUMENTS : polymorphic_owner
  VEHICLES o|..o{ DOCUMENTS : polymorphic_owner
```

| Table | Explicit indexes and intended access |
| --- | --- |
| `branches` | `uq_tenant_branch_code` prevents duplicate branch codes within a tenant. `ix_emergency` finds flagged branches. |
| `departments`, `gates`, `meeting_rooms` | `uq_branch_dept`, `uq_branch_gate`, `uq_branch_room` enforce unique names at each branch. |
| `users` | `uq_tenant_email` supports tenant login. `ix_sso` looks up external subject IDs. `ix_active_name` supports active staff directory searches. |
| `roles`, `permissions`, `user_roles` | `uq_role_code` and `uq_perm_code` identify codes. `uq_user_role_branch` guards duplicate scoped grants, with MySQL's nullable branch behavior. `ix_ur_branch` finds grants at a branch. |
| `visitors` | `uq_tenant_identity` finds the same identity by hash. `ix_blacklist` supports tenant blacklist filters. `ix_name` supports name lookup. |
| `visits` | `ix_branch_day_status` serves branch status and schedule. `ix_branch_present` supports arrival/departure filters. `ix_host` and `ix_visitor` serve schedules and history. `ix_group` groups visits. |
| `presence` | `ix_presence_branch` reads people inside a branch in arrival order. |
| `approval_steps`, `auto_approve_rules` | `ix_visit_seq` orders steps. `ix_pending_escalation` filters pending steps by role. `ix_rules_branch` filters active branch rules by priority. |
| `watchlist`, `screening_results` | `ix_watch_tenant_name` and `ix_watch_tenant_phone` find tenant matches. `ix_screening_visit` finds results for one visit. |
| `documents` | `ix_docs_owner` finds files by owner kind and ID. `ix_docs_expiry` supports deletion sweeps. |
| `assets`, `vehicles` | `ix_asset_visit` finds a visit's assets. `uq_plate_visit` prevents duplicate vehicles on one visit. `ix_vehicle_plate` supports plate history by entry date. |
| `otp_codes` | `ix_otp_target` finds codes by purpose, target, and expiry. The current auth service uses Redis. |
| `notifications` | `ix_notif_status_retry` finds due notices. `ix_notif_visit` finds a visit's notices. `ix_notif_tenant_created` orders a tenant feed. |
| `audit_log` | `ix_audit_entity_created_id`, `ix_audit_actor`, and `ix_audit_branch_day` support entity, actor, and branch history ordered by time. |

Index purposes describe the SQL design. Several related readers, including reports, watchlist matching, and retention jobs, are incomplete. [Schema and index notes](../db/schema.sql) · [Worker](../backend/src/modules/queue/worker.main.ts)

## Part 3 — Frontend

[main.tsx](../frontend/src/main.tsx) mounts [App.tsx](../frontend/src/App.tsx). `App` wraps the routes in React Query's provider, which caches requests and can retry or poll them, and in React Router. `screens/` holds page components; [lib/api.ts](../frontend/src/lib/api.ts) is the shared Axios HTTP client. The workspace checks for a tab-scoped access token and uses branch-scoped permissions for screen access and navigation. [Login.tsx](../frontend/src/screens/Login.tsx) calls `POST /v1/auth/login`, stores the token pair in tab-scoped session storage, and navigates home. [NGINX config](../frontend/nginx.conf) serves the same HTML for frontend routes.

| Route | Component |
| --- | --- |
| `/`, `/login` | `Home`, `Login` |
| `/reception/walk-in` | `WalkInRegistration` |
| `/host/pre-register` | `HostPreRegistration` |
| `/security/checkin` | `SecurityCheckInOut` |
| `/emergency/rollcall` | `EmergencyRollCall` |
| `/approvals` | `Approvals` |
| `/admin/dashboard` | `AdminDashboard` |

[Routes](../frontend/src/App.tsx)

### Walk-in

`WalkInRegistration → BookingPanel and EntryDetailsFields → ReviewBooking → PassSummary`. React Hook Form and Zod validate the lead fields. A branch-scoped host selection from `GET /v1/auth/me` supplies the read-only employee ID. Confirmation posts `WALK_IN` to `/v1/visits` with a four-hour window. The form requires a face and government ID image for each visitor. On-device voice input is optional. Phone OTP is unavailable. [Walk-in screen](../frontend/src/screens/reception/WalkInRegistration.tsx)

```mermaid
flowchart LR
  A["Enter visitor, branch and host"] --> B{"Valid form"}
  B -->|yes| R["Review details"]
  B -->|no| A
  R -->|Back to edit| A
  R -->|Confirm| C["Create WALK_IN"]
  C --> D["Show signed QR or error"]
```

### Pre-registration

`HostPreRegistration → BookingPanel and visit settings → ReviewBooking → PassSummary`. React Hook Form and Zod handle identity, purpose, schedule, and policy input. The account ID comes from workspace access or the selected host for staff with walk-in permission. Confirmation posts `PRE_REG` to `/v1/visits`. The room selector is disabled. [Host screen](../frontend/src/screens/host/HostPreRegistration.tsx)

```mermaid
flowchart LR
  A["Enter visitor and time window"] --> B["Choose policy"]
  B --> R["Review details"]
  R -->|Back to edit| A
  R -->|Confirm| C["Create PRE_REG"]
  C --> D["Share QR manually or review error"]
```

### Gate scanner

`SecurityCheckInOut → scanner or token form → GuardReview → badge and presence table`. The branch presence query polls every 15 seconds. Camera scan or paste calls `POST /v1/checkin/qr/review`. Confirmation posts the pass and selected branch gate to `POST /v1/checkin/qr`. For a pending pass, gate staff can queue a reminder. The approvals list polls every ten seconds and highlights the marked step. Checkout refreshes presence. [Gate screen](../frontend/src/screens/security/SecurityCheckInOut.tsx)

```mermaid
flowchart LR
  A["Enter gate screen"] --> B["Read who is inside"]
  B --> C["Scan or paste token"]
  C --> R{"Review visit details"}
  R -->|Pending| P["Trigger approval reminder"]
  R -->|Approved or invited| D["Check in and refresh list"]
  D --> E["Optional badge print"]
  D --> F["Choose Check out"]
  F --> G["Check out and refresh list"]
```

### Roll-call screen

`EmergencyRollCall → current presence table`. React Query calls `GET /v1/checkin/emergency/branch-blr/presence` and polls every ten seconds. Security and admin staff can mark a group accounted for, refresh the list, and export or print a muster sheet. [Presence screen](../frontend/src/screens/emergency/EmergencyRollCall.tsx)

```mermaid
flowchart LR
  A["Open current presence"] --> B["Fetch branch rows"]
  B --> C["Show visitors or error"]
  C -->|ten seconds| B
```

### Admin dashboard

`AdminDashboard` reads branch activity for the selected dates and division from `GET /v1/reports/branches/:branchId/activity`. CSV and PDF exports use the same filters and the corresponding file extensions. Reports count a group as one visit. Daily SMTP sends the previous day’s branch report to scoped Branch Admins, and one tenant digest to Super Admins. [Dashboard](../frontend/src/screens/admin/AdminDashboard.tsx) · [OpenAPI snapshot](../api/openapi.yaml) · [App module](../backend/src/app.module.ts)

```mermaid
flowchart LR
  A["Open dashboard or change filters"] --> B["Request branch activity"]
  B --> C["Cards and charts with empty fallback"]
  A --> D["Choose CSV or PDF"]
  D --> E["Download filtered export"]
```

### HTTP client

The client attaches the access token and a new UUID idempotency key to each POST or PATCH. A 401 starts a shared refresh promise so concurrent requests in the tab can wait for one refresh. It retries once and preserves the original request’s idempotency key. Refresh failure clears credentials in the affected tab and redirects it to login. [API client](../frontend/src/lib/api.ts)

## Part 4 — Running and operating

### Compose startup

The one-shot seed reads the initialized MySQL schema. LocalStack's readiness hook creates four queues and a documents bucket. The API and worker wait for LocalStack health and successful seeding. The web waits for API health. Redis needs to start, while MySQL and LocalStack have health gates. [Compose](../docker-compose.yml) · [Backend Dockerfile](../backend/Dockerfile) · [Frontend Dockerfile](../frontend/Dockerfile) · [Local setup](../README.md#7-run-it-locally)

```mermaid
flowchart TD
  D["db healthy"] --> S["seed exits zero"]
  L["LocalStack starts"] --> I["Resources created and health check passes"]
  S --> A["api starts"]
  I --> A
  R["redis starts"] --> A
  S --> W["worker starts"]
  I --> W
  R --> W
  A -->|healthy| N["web starts"]
```

### AWS deployment draft

Terraform sketches a Mumbai virtual private cloud (VPC), an Application Load Balancer (ALB), Web Application Firewall (WAF), Elastic Container Service (ECS) on Fargate, and Amazon Relational Database Service (RDS) with a standby in another availability zone and a separate read replica. CloudFront's declared origin is the web S3 bucket; it does not route API requests to the ALB. KMS is the key-management service, and CloudWatch is the logging and alarm service. The draft has HCL syntax errors and unresolved wiring, including the referenced ACM certificate. It is not a verified deployment. [Terraform](../infra/terraform/main.tf)

```mermaid
flowchart LR
  B["Browser"] --> CF["CloudFront"]
  CF --> SW["S3 web origin"]
  B -.-> ALB["WAF and ALB HTTPS"]
  ALB --> A["ECS API"]
  A --> DB["RDS MySQL Multi-AZ"]
  DB --> RR["Read replica"]
  A -.-> Q["SQS and DLQs"]
  Q -.-> WK["ECS worker"]
  A -.-> EC["ElastiCache"]
  A -.-> DS["S3 documents and KMS"]
  SM["Secrets Manager"] -.-> A
  A -.-> CW["CloudWatch"]
  WK -.-> CW
```

### CI/CD

Continuous integration and delivery (CI/CD) is the automated check and deployment pipeline. The workflow listens for pushes to `main` and `develop` and for pull requests. It plans to build and push to Elastic Container Registry (ECR) using an OpenID Connect (OIDC) assumed role. The workflow checks backend lint and types, builds the API before migrating and seeding the integration database, and builds the frontend. The shared frontend components have accessibility tests run separately with Vitest. Deployment helper files and the frontend deploy step are incomplete. The main-branch k6 smoke is configured for 100 virtual users, while the standalone script defaults to 500. [Workflow](../.github/workflows/ci.yml) · [Backend package](../backend/package.json) · [Frontend package](../frontend/package.json) · [Frontend component tests](../frontend/src/ui/components.test.tsx) · [Load script](../k6/load-test.js)

```mermaid
flowchart LR
  T["Push or pull request"] --> L["Lint and typecheck"]
  L --> V["Build, migrate, seed, and test"]
  L --> S["Dependency audit and Trivy"]
  V --> E["Push only: build and push to ECR"]
  S --> E
  E --> D["Deploy ECS with missing helpers"]
  D --> K["Main only: staging k6 smoke"]
```

### Trace a visit

Use the seeded local environment from the [README](../README.md). Pause the local worker during the trace so it cannot acknowledge the messages before they are read. The commands inspect messages with a five-second visibility timeout, leave them on the queue, and restart the worker on exit. This is a development-only procedure. [Producer](../backend/src/modules/queue/queue.producer.ts) · [Worker](../backend/src/modules/queue/worker.main.ts) · [Compose](../docker-compose.yml)

```sh
(
  set -eu
  api=http://127.0.0.1:3000/v1
  worker_id=$(docker compose ps -q worker)
  test -n "$worker_id"
  docker compose stop worker
  trap 'docker start "$worker_id" >/dev/null' EXIT

  login() {
    jq -nc --arg email "$1" '{email:$email,password:"Dev@12345"}' |
      curl -fsS "$api/auth/login" -H 'Content-Type: application/json' --data-binary @- |
      jq -er .accessToken
  }
  host=$(login host.ravi@hal.example.com)
  guard=$(login security.blr@hal.example.com)
  start=$(python3 -c 'from datetime import datetime,timezone; print(datetime.now(timezone.utc).isoformat())')
  end=$(python3 -c 'from datetime import datetime,timezone,timedelta; print((datetime.now(timezone.utc)+timedelta(hours=2)).isoformat())')
  trace="guide-$(date +%s)"
  created=$(jq -nc --arg start "$start" --arg end "$end" '
    {branchId:"branch-blr",hostUserId:"user-host-ravi",purpose:"MEETING",source:"PRE_REG",
     visitor:{fullName:"Guide visitor",phone:"+919880000093"},scheduledStart:$start,scheduledEnd:$end}' |
    curl -fsS "$api/visits" -H "Authorization: Bearer $host" -H "X-Request-Id: $trace-create" \
      -H 'Content-Type: application/json' --data-binary @-)

  visit=$(printf '%s' "$created" | jq -er '.visit.id | select(test("^[0-9a-f-]{36}$"))')
  qr=$(printf '%s' "$created" | jq -er .qrToken)
  jq -nc --arg qr "$qr" '{qrToken:$qr,gateId:"gate-blr-main"}' |
    curl -fsS "$api/checkin/qr" -H "Authorization: Bearer $guard" -H "X-Request-Id: $trace-in" \
      -H 'Content-Type: application/json' --data-binary @- | jq '{visitId,status,badgeNo,hostNotified}'
  docker compose exec -T -e MYSQL_PWD=vms db mysql -uvms hal_vms -e \
    "SELECT status,badge_no FROM visits WHERE id='$visit'; SELECT visit_id FROM presence WHERE visit_id='$visit';"

  curl -fsS -X POST "$api/checkin/$visit/checkout" -H "Authorization: Bearer $guard" \
    -H "X-Request-Id: $trace-out" | jq '{visitId,status}'
  docker compose exec -T -e MYSQL_PWD=vms db mysql -uvms hal_vms -e \
    "SELECT status FROM visits WHERE id='$visit'; SELECT COUNT(*) AS rows_inside FROM presence WHERE visit_id='$visit';"
  docker compose logs --since 5m api | grep "$trace"

  for queue in hal-vms-notifications hal-vms-jobs; do
    for attempt in 1 2 3; do
      docker compose exec -T localstack awslocal --region ap-south-1 sqs receive-message \
        --queue-url "http://localhost:4566/000000000000/$queue" \
        --max-number-of-messages 10 --wait-time-seconds 1 --visibility-timeout 5
    done | jq -s --arg visit "$visit" '
      [.[] | (.Messages // [])[] | .Body | fromjson |
        select(.payload.visitId == $visit) | {eventId,type}] | unique_by(.eventId)'
  done
)
```

Expect a badge, one presence row, then `CHECKED_OUT` and `rows_inside = 0`. In a quiet queue the message types are `invite.send`, `checkin.notify`, `checkout.notify`, and `screening.run`. Existing messages may fill a receive batch first. A local run confirmed the correlated logs and MySQL arrival/departure rows, and sampled SQS messages for the same visit ID. The API log uses the explicit request IDs; the messages use event IDs and visit IDs. [Gate service](../backend/src/modules/checkin/checkin.service.ts) · [Logging interceptor](../backend/src/common/interceptors/logging.interceptor.ts) · [Queue producer](../backend/src/modules/queue/queue.producer.ts)

### Add an endpoint and a permission

1. Choose the owning module. Add its controller method and a runtime-validated request class. Keep tenant and branch authorization at the row lookup for resource-ID routes. [Bootstrap](../backend/src/main.ts) · [Gate example](../backend/src/modules/checkin/checkin.service.ts)
2. Add the permission code to [permissions.ts](../backend/src/common/permissions.ts), grant it in [redis.module.ts](../backend/src/common/redis.module.ts), keep [seed.mjs](../backend/scripts/seed.mjs) consistent, and use `RequirePermissions()`. Account for the five-minute role cache. [Guard](../backend/src/common/guards/permissions.guard.ts)
3. Extend the entity, schema, and a versioned migration if data changes. Update the shipped contract and consumer. [Entity mappings](../backend/src/modules/visitors/entities.ts) · [DDL](../db/schema.sql) · [Migrations](../backend/src/migrations/) · [OpenAPI](../api/openapi.yaml) · [HTTP client](../frontend/src/lib/api.ts)
4. Exercise success, unauthenticated access, wrong role, wrong branch, and write retries. [HTTP lifecycle tests](../backend/test/visits.e2e-spec.ts) · [Gate unit tests](../backend/test/checkin.service.spec.ts)

## Part 5 — Honest status

| Original requirement | Status | Evidence |
| --- | --- | --- |
| React, TypeScript, Vite, Tailwind, React Query, React Hook Form, Zod | Built | [Frontend dependencies](../frontend/package.json), [form](../frontend/src/screens/reception/WalkInRegistration.tsx), [PostCSS](../frontend/postcss.config.js) |
| NestJS and TypeScript REST API with Swagger and OpenAPI | Partial | [Bootstrap](../backend/src/main.ts) serves Swagger. [OpenAPI](../api/openapi.yaml) documents the live API. |
| MySQL 8, RDS Multi-AZ, TypeORM, migrations | Partial | [Compose](../docker-compose.yml) runs MySQL 8; [migration](../backend/src/migrations/0001-init.ts) works locally; [RDS](../infra/terraform/main.tf) is a draft. |
| Redis sessions, OTP, and rate limiting; asynchronous SQS | Partial | [Auth](../backend/src/modules/auth/auth.service.ts) uses Redis refresh state and OTP helpers. [Throttling](../backend/src/app.module.ts) uses default in-memory storage. [SQS](../backend/src/modules/queue/worker.main.ts) polls locally. |
| AWS compute, ALB, S3, SES, SNS, CloudWatch, Secrets Manager, CloudFront | Partial | [Terraform](../infra/terraform/main.tf) describes intended wiring; [worker](../backend/src/modules/queue/worker.main.ts) has no production delivery handlers. |
| 1. Multi-tenant, multi-branch, departments, gates, hosts | Partial | [Schema](../db/schema.sql), [seed](../backend/scripts/seed.mjs), and [host/branch validation](../backend/src/modules/visitors/visits.service.ts); [login](../backend/src/modules/auth/auth.service.ts) selects the first tenant. |
| 2. Staff role-based access | Partial | [Guard and row check](../backend/src/common/guards/permissions.guard.ts), [role map](../backend/src/common/redis.module.ts); [approval decisions](../backend/src/modules/approvals/approvals.service.ts) lack row scoping. |
| 3. Host pre-registration with QR and email/SMS delivery | Partial | [Host screen](../frontend/src/screens/host/HostPreRegistration.tsx), [signed QR](../backend/src/modules/visitors/visits.service.ts), [SMTP delivery](../backend/src/modules/queue/visitor-mail.ts). |
| 4. Walk-ins with photo, ID proof, and OTP | Partial | [Walk-in form](../frontend/src/screens/reception/WalkInRegistration.tsx) creates a visit; [photo route](../backend/src/modules/visitors/visitors.controller.ts) and [OTP service](../backend/src/modules/auth/auth.service.ts) do not complete capture or verification. |
| 5. Approval workflow with rules, host approval, escalation | Partial | [Step planning](../backend/src/modules/approvals/approval-plan.service.ts), [decisions and manual reminders](../backend/src/modules/approvals/approvals.service.ts). |
| 6. QR arrival and departure, badge, host notification | Partial | [Gate service](../backend/src/modules/checkin/checkin.service.ts) supports signed arrival, checkout by visit ID, and badge HTML. [Worker](../backend/src/modules/queue/worker.main.ts) sends host notifications over SMTP. |
| 7. Blacklist, watchlist, repeat visitor recognition | Partial | [Identity and blacklist](../backend/src/modules/visitors/visits.service.ts), [screening gaps](../backend/src/modules/visitors/screening.service.ts). |
| 8. Appointments, rooms, recurring, group, and vendor visits | Partial | [Schedule and schema fields](../db/schema.sql), [visit write](../backend/src/modules/visitors/visits.service.ts), [disabled room selector](../frontend/src/screens/host/HostPreRegistration.tsx). |
| 9. Assets, vehicles, NDA e-signature, safety declarations | Partial | [Schema](../db/schema.sql) and [representative endpoints](../backend/src/modules/visitors/visitors.controller.ts); [Group and vehicle booking](visitor-entry.md) saves a vehicle number. Health declaration and vehicle tracking remain incomplete. |
| 10. Emergency mode, live presence, evacuation roll-call | Partial | [Presence read](../backend/src/modules/checkin/checkin.service.ts) and [polling UI](../frontend/src/screens/emergency/EmergencyRollCall.tsx); persistent roll-call marks are implemented. An emergency-session toggle is outside the current workflow. |
| 11. Dashboards and reports, including CSV/PDF | Partial | [Dashboard](../frontend/src/screens/admin/AdminDashboard.tsx) reads branch activity and downloads CSV and PDF through the [reports controller](../backend/src/modules/reports/reports.controller.ts). |
| 12. Audit every action, configurable retention, GDPR and India's DPDP Act controls | Partial | [Audit helper](../backend/src/modules/audit/audit.service.ts), [schema](../db/schema.sql), [retention stub](../backend/src/modules/queue/worker.main.ts). Compliance remains unverified. |
| 13. Notification center, outbound webhooks, and SAML or OIDC SSO | Not built | [Empty notification module](../backend/src/modules/notifications/notifications.module.ts), [webhook handler stub](../backend/src/modules/queue/worker.main.ts), [SSO specification only](../api/openapi.yaml). SAML and OIDC are identity-provider protocols. |
| High load: indexes, pagination, replicas, caching, idempotency | Partial | [Indexes](../db/schema.sql), [replica config](../backend/src/config/config.service.ts), [replay interceptor](../backend/src/common/interceptors/idempotency.interceptor.ts). No validated 500-user result. |
| Security: rotated JWT sessions, rate limiting, encryption, validation, OWASP mitigations | Partial | [Basic rotation](../backend/src/modules/auth/auth.service.ts), [throttle and validation](../backend/src/main.ts), [TLS/storage draft](../infra/terraform/main.tf). OWASP is a web application security project; the implementation has unresolved authorization and validation gaps. |
| Availability: Multi-AZ, health, and provider failure handling | Partial | [Terraform](../infra/terraform/main.tf), [liveness](../backend/src/modules/health.controller.ts), [gate SQS behavior](../backend/src/modules/checkin/checkin.service.ts). |
| Observability: structured logs, metrics, tracing, and alarms | Partial | [Structured request log](../backend/src/common/interceptors/logging.interceptor.ts), [alarm definitions](../infra/terraform/main.tf). No end-to-end trace or metrics export wired. |
| Unit, integration, end-to-end, and 500-user k6 tests | Partial | [Backend tests](../backend/test/), [README verification](../README.md#verification-notes), [load-test draft](../k6/load-test.js). |
| Architecture and trade-offs; MySQL DDL with ER and indexes | Built | [Architecture decisions](architecture.md), [MySQL schema](../db/schema.sql), [relationships above](#entity-relationships-and-indexes). |
| Core backend modules and frontend screens | Partial | [Modules](../backend/src/modules/), [screens](../frontend/src/screens/). The core local paths run and advanced paths remain scaffolded. |
| Dockerfiles, Compose, AWS infrastructure, CI/CD, and phased rollout | Partial | [Compose](../docker-compose.yml), [Terraform](../infra/terraform/main.tf), [workflow](../.github/workflows/ci.yml), [rollout](rollout.md). |

### Known risks

- Approval decisions can set status out of order or across resource scopes. Refresh and idempotency checks lack atomic reservation. A successful queue publish is separate from the DB commit. [Approvals](../backend/src/modules/approvals/approvals.service.ts) · [Auth](../backend/src/modules/auth/auth.service.ts) · [Idempotency](../backend/src/common/interceptors/idempotency.interceptor.ts) · [Visit write](../backend/src/modules/visitors/visits.service.ts)
- The UI stores tokens in local storage. Several request interfaces have no runtime validation. Tenant lookup at login uses the first tenant. Production identity integration and privacy enforcement remain incomplete. [Login](../frontend/src/screens/Login.tsx) · [Visit input](../backend/src/modules/visitors/visits.service.ts) · [Auth query](../backend/src/modules/auth/auth.service.ts)
- OpenAPI is wider than the API, and the deployment workflow has missing files and setup. The archived CI run cited in the [README](../README.md) stopped at lint. [OpenAPI](../api/openapi.yaml) · [Workflow](../.github/workflows/ci.yml) · [Terraform](../infra/terraform/main.tf)

### Glossary

| Term | Meaning in this project |
| --- | --- |
| Branch and tenant | A branch is a site. A tenant is the organization owning the data. [Schema](../db/schema.sql) |
| Presence | One row per currently checked-in visit. [Schema](../db/schema.sql) |
| Muster or roll-call | Accounting for people after an evacuation. The current screen displays presence. [Presence screen](../frontend/src/screens/emergency/EmergencyRollCall.tsx) |
| Screening | Screening a visitor against restrictions before registration. [Screening service](../backend/src/modules/visitors/screening.service.ts) |
| Idempotency key | An identifier used to replay the result of a repeated write. [Interceptor](../backend/src/common/interceptors/idempotency.interceptor.ts) |
| JWT and refresh token | The signed access credential and the opaque token used to replace it. [Auth service](../backend/src/modules/auth/auth.service.ts) |
| Row lock | A database lock that makes competing updates wait until the current transaction finishes. [Gate service](../backend/src/modules/checkin/checkin.service.ts) |
| Visibility timeout and DLQ | An unacknowledged message becomes visible again after a delay. With redrive configured, repeated failures can move it to a separate queue. [Worker](../backend/src/modules/queue/worker.main.ts) · [Terraform](../infra/terraform/main.tf) |

### Verification

All Mermaid blocks rendered in Chromium with Mermaid 11.12.0. The backend and frontend built, and all five unit and four HTTP integration tests passed. [README verification](../README.md#verification-notes)

### Unverified

Physical QR scanning and badge printing, external SMTP and SMS delivery, AWS deployment and failover, the GitHub deployment pipeline, Colima startup, SSO with a real identity provider, and the 500-user load target remain unverified. Local Compose, browser and curl lifecycles, the role matrix, and test results are documented in the [README](../README.md#verification-notes). The AWS and CI diagrams describe checked-in configuration and placeholders. [Terraform](../infra/terraform/main.tf) · [Workflow](../.github/workflows/ci.yml)

[Development journey with flow diagrams](DEVELOPMENT_JOURNEY.md)

### Walk-in evidence and visitor directory

`VisitsService.createVisit()` validates and stores JPEG evidence in `visit_identity_evidence` alongside each person’s visit. `CheckinService.performCheckIn()` checks the evidence count while holding the visit lock. The directory uses `ix_visit_directory (tenant_id, branch_id, created_at DESC, id DESC)` for scoped newest-first listings. MySQL does not promise a physical row order. The UI calls `GET /v1/visits/directory` and loads each image through `GET /v1/visits/:id/identity/:index/:kind`. Only authorized branch staff or actionable approval assignees can read the private images. [Migration](../backend/src/migrations/0008-walk-in-identity.ts) · [Directory service](../backend/src/modules/visitors/directory.service.ts) · [Walk-in guide](visitor-entry.md#walk-in-identity-and-voice-input)

## Staging and production setup

1. Start with a dedicated staging account or VPC, DNS names and SES sender. Check out `hatsoffVms` and follow the [Bangalore deployment runbook](../reviews/DEPLOYMENT_RUNBOOK.md) to provision infrastructure, prepare EC2 and enable staging releases.
2. Verify the staging coordinates and roles using the [Swagger test guide](SWAGGER_TEST_GUIDE.md). Work through the runbook's go-live checklist, including image expiry, email, restoration and the gate print test.
3. Provision production using its own Terraform state, credentials and certificates. Enable its deployment flag separately, promote the accepted release through `main`, and use the runbook's post-release health checks and rollback steps. Review the [CI/CD design](../reviews/CI_CD.md) before changing either deployment environment.
