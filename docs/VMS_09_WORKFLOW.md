# VMS-09 startup and registration workflow

This stage follows the [project development journey](DEVELOPMENT_JOURNEY.md), from the Compose and role foundations through visitor registration, approvals, roll-call, and roster import.

## 1. Read the startup evidence

The Mac transcript showed successful image builds, a missing Buildx warning, and an exit from the separate LocalStack initializer. The transcript ended before that service's error output. The repo now provisions resources inside the LocalStack container and verifies the readiness-hook result before opening the API and worker. [Compose](../docker-compose.yml) · [Readiness hook](../scripts/localstack-ready.sh)

```mermaid
flowchart LR
  A["Start Docker and run the local script"] --> B["LocalStack starts"]
  B --> C["Create four queues and a documents bucket"]
  C --> D{"Readiness hook succeeded?"}
  D -->|Yes| E["Start API and worker once the database is seeded"]
  D -->|No| F["Keep dependents stopped and show recent logs"]
```

## 2. Identify the calling code and confirm a saved visit

India starts with its flag and +91. Foreign National offers a searchable list with flags and calling codes. Confirming the form saves the visit through the existing API. The resulting visitor pass displays a short paper burst when reduced motion is off. Pending approval still blocks gate entry. [Phone field](../frontend/src/ui/VisitorPhoneFields.tsx) · [Registration feedback](../frontend/src/ui/RegistrationConfetti.tsx)

```mermaid
flowchart LR
  A["Choose a country and enter the phone"] --> B["Review the details"]
  B --> C["Confirm registration"]
  C --> D{"API saved the booking?"}
  D -->|Yes| E["Show the pass and optional paper animation"]
  D -->|No| F["Show the registration error"]
  E --> G["Continue through approval and gate checks"]
```

## 3. Replay the earlier workflows

Use the [local verification steps](../README.md#bulk-onboarding-international-visitors-and-checkout-verification) to replay CSV and Excel import, foreign registration, approval reminder ordering, and checkout timestamps. Reload the approved and pending passes, and repeat registration with the system's reduced-motion setting enabled.
