# Walk-in identity and local startup

The project moved from recording a walk-in to checking that every walk-in guest has identity evidence before gate entry. Hatsoff is the display name. Existing Git, Docker and seed account identifiers stay compatible.

## Registration through check-in

```mermaid
flowchart LR
  A["Type or dictate locally"] --> B["Capture face and attach ID"]
  B --> C["Review the full roster"]
  C --> D["Save visit and evidence"]
  D --> E["Assigned reviewer decides"]
  E --> F{"Approved and evidence complete?"}
  F -->|Yes| G["Check in and notify host"]
  F -->|No| H["Keep the gate closed"]
```

- Registration requires JPEG evidence for each walk-in guest. The UI compresses image files and camera photos before sending them. [Capture component](../frontend/src/ui/IdentityCapture.tsx) · [Backend validation](../backend/src/modules/visitors/identity-evidence.ts)
- The review screen shows submitted contact and meeting details, equipment and identity previews. Reception, Security and branch administrators can browse images within their branch. Super Admins can choose any branch in their tenant. Approval assignees can read evidence while their step is actionable. [Approvals](../backend/src/modules/approvals/approvals.service.ts) · [Directory](../backend/src/modules/visitors/directory.service.ts)
- Scope is checked server-side on each image read. Successful reads are audited. Volume access and backups still require operational controls before using real documents. [Audit](../backend/src/modules/audit/audit.service.ts) · [Migration](../backend/src/migrations/0008-walk-in-identity.ts)

## Startup stages

```mermaid
flowchart LR
  A["Sync current Git branch"] --> B["Clear local Vite output"]
  B --> C{"Docker and Compose ready?"}
  C -->|No| D["Start or install a supported runtime"]
  C -->|Yes| E["Start local dependencies"]
  D --> E
  E --> F["Migrate and seed"]
  F --> G["Start API, web and worker"]
  G --> H["Verify and print addresses"]
```

See the [README run and test commands](../README.md#7-run-it-locally) and the [walk-in walkthrough](visitor-entry.md#walk-in-identity-and-voice-input).
