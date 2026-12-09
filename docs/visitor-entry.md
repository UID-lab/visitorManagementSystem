# Visitor entry and approval

[Run the app locally](../README.md#7-run-it-locally) and use the [numbered flow](../README.md#11-try-it) to check roles and mail.

## Data and authorization

- Registration sends the selected host's ID and entered employee code. The API validates the active host's employee code, tenant and branch. The authenticated staff account must also have permission to register the visit.
- Meeting category, subject, agenda and optional location are stored in `visits.meeting_details`. The migration copies the category from legacy `purpose` values and leaves the previously unknown fields unset. Reports can still use the original purpose column.
- Up to six gadgets can be declared with a name, unique serial number, and optional photo. The browser downsizes the photos and the API validates the format and payload limit. They are stored with the visit. Registration returns the submitted list to the creator. Afterward, permitted reviewers and gate staff can see it through the approval or pass-review endpoints.
- Declaring gadgets always adds a branch reviewer. A host step, when selected, must finish before the branch reviewer can act. The reviewer confirms the items or rejects the visit. The API enforces assignment, ordering, and review confirmation. Gate entry requires an approved or otherwise eligible visit.

## Email and interface

The SQS worker sends approved invitations to provided visitor emails and gate activity to the active visit's host address. Docker uses Mailpit. Configure `VMS_SMTP_URL` and `VMS_VISITOR_MAIL_FROM` to use another SMTP relay. Unsuccessful SMTP processing leaves the queue message available for redelivery. An accepted gate action records arrival independently of email delivery.

The user interface uses inline validation and dismissible toasts. Registration animates the pass into view. Page and feedback animations respect reduced-motion preferences.

Source [registration](../backend/src/modules/visitors/visits.service.ts), [approval](../backend/src/modules/approvals/approvals.service.ts), [worker email](../backend/src/modules/queue/visitor-mail.ts), and [entry form](../frontend/src/ui/EntryDetails.tsx).
