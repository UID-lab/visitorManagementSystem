# How Hatsoff VMS was built

This guide follows the development stages recorded in Git and explains how the current workflows fit together. [Commit history](https://github.com/UID-lab/visitorManagementSystem/commits/main/)

## 1. Establish the local stack

The first stage brought up the React workspace, NestJS API, worker, MySQL, Redis and local AWS services with Compose. The migration service prepares tables, the seed service creates local roles and visitors, and Mailpit collects test email. [Compose](../docker-compose.yml) · [Local setup](../README.md#7-run-it-locally)

```mermaid
flowchart LR
  A["Local checkout"] --> B["Docker Compose"]
  B --> D["MySQL and migrations"]
  D --> S["Seed data"]
  S --> P["API and worker"]
  P --> W["React workspace"]
```

## 2. Connect visitors, staff and gate operations

Pre-registration and reception create visit records. Branch policies and gadget declarations decide which reviewer steps are needed. Gate review checks the signed visitor pass and shows the booking. Check-in creates a presence row and checkout removes it. [Visitor and approval guide](visitor-entry.md) · [Visit service](../backend/src/modules/visitors/visits.service.ts)

```mermaid
flowchart LR
  A["Host or reception enters visit"] --> B["Review and submit"]
  B --> C{"Approval required?"}
  C -->|Yes| D["Reviewers decide in order"]
  C -->|No| E["Pass eligible for gate review"]
  D -->|Approved| E
  D -->|Rejected| F["Entry blocked"]
  E --> G["Check in and record presence"]
  G --> H["Account for or check out"]
```

## 3. Extend operations across branches

The next stages added group bookings, optional vehicle details and gate reminders. Roll-call then gained persistent marks and reports gained role-scoped daily email. Approval history exposes the records available to the current reviewer or administrator. [PR #7](https://github.com/UID-lab/visitorManagementSystem/pull/7) · [PR #8](https://github.com/UID-lab/visitorManagementSystem/pull/8)

```mermaid
flowchart LR
  G["Gate sees a pending pass"] --> Q["Queue approval reminder"]
  Q --> R["Current reviewer receives email"]
  R --> D["Decision recorded"]
  D --> H["Branch-scoped history"]
  C["Morning schedule"] --> B["One branch report per branch scope"]
  C --> T["One digest per tenant"]
```

## 4. Manage employees and separate browser tabs

Each login now stores its tokens in the current tab. The employee directory uses the administrator's branch permissions on every request, validates role assignments on the server, and pages results six assignments at a time. Editing or deactivating an employee changes their authorization version and invalidates their previous tokens. [Tab session](../frontend/src/lib/session.ts) · [Directory service](../backend/src/modules/users/employees.service.ts) · [Auth middleware](../backend/src/modules/auth/jwt.strategy.ts)

```mermaid
flowchart LR
  A["Tab 1 signs in as Branch Admin"] --> B["Tab 1 session"]
  C["Tab 2 signs in as Super Admin"] --> D["Tab 2 session"]
  B --> E["API checks identity and branch"]
  D --> E
  E --> F["Scoped employee directory"]
  F --> G["Edit or deactivate"]
  G --> H["Previous tokens are rejected"]
```

## 5. Verify each change before merging

The pipeline runs lint and type checks, unit tests, HTTP integration tests with MySQL and Redis, a production frontend build, and dependency and filesystem security checks. Manual checks cover camera permissions, QR scans, browser tab isolation and the email inbox. [CI workflow](../.github/workflows/ci.yml) · [Testing checklist](../README.md#11-try-it)

## 6. Extend onboarding and make gate activity easier to find

Roster files map to the same employee data as the single-entry form. The API checks the target branch and writes the batch as Hosts in one transaction. Nationality now sets a calling code for visitors and companions. The gate shows departures in the roll-call checklist, while approval reminders move the relevant pending visit to the top. [Import, visitor and gate flow diagrams](VMS_08_WORKFLOW.md)

## 7. Harden local startup and confirm visitor registration visually

LocalStack now provisions VMS queues and storage in its own readiness hook. Compose starts the API and worker after that hook succeeds. Country flags identify calling codes, and a short paper burst marks a saved registration. [Startup and registration flow diagrams](VMS_09_WORKFLOW.md)

## 8. Require walk-in evidence and make setup portable

The Hatsoff release adds per-person face and government ID capture, on-device dictation, richer approval cards, and a branch-scoped visitor directory. The directory uses an index for newest-first ordering. Setup detects or installs a supported container runtime and still recovers from published port conflicts. The [walk-in and startup diagrams](VMS_10_WORKFLOW.md) show both paths.

## 9. Extend dictation and verify the Mac workflow

The follow-up gives every traveler their own voice controls, moves government ID evidence to live camera capture, and keeps reminded approvals visible until a decision. The startup script checks Buildx and separates image builds from retries on occupied ports. The [Mac verification guide](VMS_10_MAC_VERIFICATION.md) follows the journey from clean startup to the final gate decision.


## 10. Refine voice input and review screens

The review screens now place visitor identity, visit details, and decisions in separate sections. The directory shows nationality flags, declared equipment names, and entry status. Choosing a field in Voice mode starts local dictation and prepares the browser pack automatically when needed. Reception photographs both identity images. The [Mac checklist](VMS_10_MAC_VERIFICATION.md) follows the updated flow.
