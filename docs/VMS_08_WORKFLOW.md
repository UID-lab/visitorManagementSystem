# VMS-08 development workflow

This stage extends the employee directory and gate operations built in the [development journey](DEVELOPMENT_JOURNEY.md). The goal was to remove repeated roster entry, support international numbers and surface recent gate activity.

## 1. Map a roster to employee data

The browser reads a CSV or the first worksheet of an XLSX file. Headers map to name, email, employee ID and department. The chosen branch scopes the file. The API creates each row as a Host in one transaction. A duplicate email or employee ID rolls back the batch. [Roster mapper](../frontend/src/lib/employeeRoster.ts) · [Employee API](../backend/src/modules/users/employees.service.ts)

```mermaid
flowchart LR
  A["Select branch and upload roster"] --> B["Map headers and preview"]
  B --> C["Validate all rows and branch access"]
  C --> D{"Can the whole batch be saved?"}
  D -->|Yes| E["Create Hosts and show newest first"]
  D -->|No| F["Show error and keep directory unchanged"]
```

## 2. Set nationality and phone

The lead and companions have the same country controls. Indian National supplies +91. Foreign National opens a searchable country selector. The API validates the international phone against the selected calling code. Older records can have no nationality. [Phone controls](../frontend/src/ui/VisitorPhoneFields.tsx) · [Visit service](../backend/src/modules/visitors/visits.service.ts)

```mermaid
flowchart LR
  A["Choose nationality"] --> B{"Indian National?"}
  B -->|Yes| C["Use +91"]
  B -->|No| D["Choose a country"]
  D --> E["Use selected calling code"]
  C --> F["Enter phone"]
  E --> F
  F --> G["Review and submit the visit"]
```

## 3. Surface gate and approval activity

The approval queue orders by the newest registration or reviewer reminder. The muster checklist shows occupants and today's latest 50 departures for the selected branch. Checkout is stored on each visit. Only occupants contribute to progress or can be marked accounted for. [Approval queue](../backend/src/modules/approvals/approvals.service.ts) · [Gate API](../backend/src/modules/checkin/checkin.service.ts) · [Muster screen](../frontend/src/screens/emergency/EmergencyRollCall.tsx)

```mermaid
flowchart LR
  A["Security sends reminder"] --> B["Pending visit moves to top"]
  C["Security checks visitor out"] --> D["Presence row is removed"]
  C --> E["Checkout timestamp enters today's checklist"]
  D --> F["Muster totals reflect who is inside"]
```

Follow the [local verification checklist](../README.md#bulk-onboarding-international-visitors-and-checkout-verification) for both file formats, approval ordering, international phone rules and checkout history.
