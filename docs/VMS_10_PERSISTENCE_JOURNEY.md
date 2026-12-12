# Persistence and startup development journey

## 1. Follow each workspace action

| Action | API and committed state |
| --- | --- |
| Single employee creation | `POST /v1/employees` commits the user, department and role before SMTP. HTTP 201 includes `welcomeEmailSent`. |
| Roster import | `POST /v1/employees/bulk` commits all rows or rolls back the batch. |
| Employee edit and deactivate | `PATCH /v1/employees/:id` updates profile and role together. `DELETE /v1/employees/:id` deactivates the user and increments the authorization version. |
| Pre-registration and walk-in | `POST /v1/visits` commits the visitor, visit, approval steps, and applicable identity evidence. The gadget JPEG stays in the existing equipment JSON. |
| Review a pass | QR review reads MySQL and validates the pass. It does not admit a visitor. |
| Approval and gate reminder | The decision changes the approval step and visit together. Reminder acceptance queues mail and commits the reminder time. |
| Check-in and checkout | Each writes the visit status and presence change in one transaction. |
| Roll-call | Marking a visitor accounted for updates the current presence row. |
| Reports and exports | Percentages and exports read database state. Scheduled delivery records a report receipt. Manual send reports SMTP acceptance and does not edit visit records. |
| Authentication | Login reads users and role assignments from MySQL. Refresh tokens are session state in Redis. |

```mermaid
flowchart LR
  A["Submit form"] --> B["Validate scope and data"]
  B --> C["Commit MySQL changes"]
  C --> D["Return result and refresh affected lists"]
  C --> E["Attempt notification if applicable"]
```

## 2. Prevent repeat writes and seed resets

```mermaid
flowchart LR
  A["Write with an idempotency key"] --> B{"Redis claim already exists?"}
  B -->|Yes| C["Replay or report in progress"]
  B -->|No| D["Run write transaction"]
  D --> E["Commit visit and MySQL receipt together"]
  E --> F["Cache response and send eligible notifications"]
```

Seed records are installed once in a transaction. Migration 0010 reconciles the presence list with committed check-in status.

## 3. Shorten local startup

```mermaid
flowchart LR
  A["Sync Git and verify tools"] --> B{"Build inputs and images match?"}
  B -->|Yes| D["Use existing images"]
  B -->|No| C["Build with lockfile cache"]
  C --> E["Compose starts dependencies in parallel"]
  D --> E
  E --> F["Wait for migration, seed, service health and web API"]
```

**Controlled benchmark.** The same nine-service fixture ran with the previous and current scripts on the Cloud Docker daemon. The fixture uses small HTTP containers with the same dependency and health gates, so it measures orchestration. It does not measure downloading Node or MySQL images, npm installation, or Mac hardware.

| Run | Previous | Current |
| --- | ---: | ---: |
| Fresh containers | 9.82 s | 6.30 s |
| Existing containers and images | 7.85 s | 5.47 s |

The current script prints timing for Git sync, runtime checks, images, Compose readiness and HTTP verification. Use those lines to measure a fresh and repeat start on your own Mac.

## 4. Exercise the real workflows

Run the [Mac checklist](VMS_10_MAC_VERIFICATION.md). To verify the new behavior, create an employee after entering a nonmatching directory search, confirm the row appears, and inspect Mailpit for the welcome message. In a walk-in, dictate a phone number in multiple groups of digits, capture a gadget photo, and verify the picture is available during approval and at the gate. Use test contacts and synthetic credentials and IDs. [Bug register](../bugs/README.md)
