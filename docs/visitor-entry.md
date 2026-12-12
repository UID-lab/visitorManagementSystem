# Visitor entry and approval

[Run the app locally](../README.md#7-run-it-locally) and use the [numbered flow](../README.md#11-try-it) to check roles and mail.

## Data and authorization

- Registration sends the selected host's account ID and employee code. Reception gets both from the branch-scoped host selection in `GET /v1/auth/me`. The host enters their employee code for pre-registration. The API validates the active host's employee code, tenant and branch. The authenticated staff account must also have permission to register the visit.
- Meeting category, subject, agenda and optional location are stored in `visits.meeting_details`. The migration copies the category from legacy `purpose` values and leaves the previously unknown fields unset. Reports can still use the original purpose column.
- Up to six gadgets can be declared with a name, unique serial number, and optional photo. The browser downsizes the photos and the API validates the format and payload limit. They are stored with the visit. Registration returns the submitted list to the creator. Afterward, permitted reviewers and gate staff can see it through the approval or pass-review endpoints.
- Declaring gadgets always adds a branch reviewer. A host step, when selected, must finish before the branch reviewer can act. The reviewer confirms the items or rejects the visit. The API enforces assignment, ordering, and review confirmation. Gate entry requires an approved or otherwise eligible visit.

## Groups, vehicles and confirmation

- Both forms support one lead and up to 49 named companions. Companion phone numbers are optional. Choose a roster size using the numbered controls or add people one by one. The visit shares one host, schedule, approval, QR pass, optional vehicle number, badge, and presence record. Government ID verification, individual companion passes, and vehicle entry and exit tracking are outside this flow.
- Selecting **Register visit** opens a summary. **Back to edit** keeps the form values. **Confirm and register** submits the request. Approvers and authorised gate staff can see the saved vehicle and roster.
- `POST /v1/visits` accepts `vehicleNo` and `companions`. When `companions` is supplied, the API derives `noOfPersons` from the roster plus the lead. Legacy clients can still send just `noOfPersons`. Migration [0004](../backend/src/migrations/0004-visit-booking.ts) adds nullable booking fields and a nullable reminder timestamp.

## Email and interface

The SQS worker sends approved invitations to provided visitor emails and gate activity to the active visit's host address. Docker uses Mailpit. Configure `VMS_SMTP_URL` and `VMS_VISITOR_MAIL_FROM` to use another SMTP relay. Unsuccessful SMTP processing leaves the queue message available for redelivery. An accepted gate action records arrival independently of email delivery.

At the gate, **Trigger approval reminder** is available while a reviewed pass is pending. `POST /v1/approvals/visits/{visitId}/remind` requires gate access in the visit branch and returns `202` when the message is queued. A named reviewer receives their own reminder. A role-assigned step emails the active users in the assigned role at the visit branch. The worker checks that the step is still actionable before sending. Repeats within one minute for the same step return `409`. A queue error returns `503` without setting the reminder marker.

The pending card shows a **Gate reminder · Pending** label and briefly pulses when it is highlighted. The approvals page refreshes every ten seconds and orders entries by the latest registration or reminder. Reduced-motion settings keep the highlight static.

The user interface uses inline validation and dismissible toasts. Registration animates the pass into view. Page and feedback animations respect reduced-motion preferences.

Source [registration](../backend/src/modules/visitors/visits.service.ts), [approval](../backend/src/modules/approvals/approvals.service.ts), [worker email](../backend/src/modules/queue/visitor-mail.ts), and [entry form](../frontend/src/ui/EntryDetails.tsx).

## Walk-in entry and approval history

New walk-ins require a branch approver. A two-step policy also requires the host to decide first. Gate QR and manual check-in both require an approved branch step and complete face and government ID evidence for each person. Existing unentered walk-ins with no decision are moved to the approval queue by migration 0005. Already completed visits retain their records.

`GET /v1/approvals/history` lists recorded approval steps for one branch, with a date range of up to 93 days in India Standard Time. Hosts and approvers can see their own decisions and assigned historical decisions. Admins can see branch results within their scope. Older decisions can lack a recorded reviewer. CSV export downloads the visible results page.

## Roll-call and morning reports

The roll-call marks a complete presence booking accounted for or unaccounted. Marks are shared across sessions, and checkout clears the row. Counts include companions. Today’s latest 50 checkouts appear in the checklist with checkout times in IST. Departures stay out of all inside counts. The print view and CSV support offline roll-call. The list polls MySQL via the API every ten seconds.

Daily email covers the previous day and follows administrator roles. A Branch Admin receives the branch report. A Super Admin receives a single tenant digest with one branch attachment per branch. The manual send endpoint uses the same scope and reads the same period.

Both visit forms store nationality as a two-letter region code and normalize the lead and any companion phone numbers to international format. Indian National starts with +91. Foreign National uses the country’s calling code. Existing visits may have no stored nationality. [Latest end-to-end flow](VMS_08_WORKFLOW.md)


## Walk-in identity and voice input

1. Reception takes a face photo using the browser camera. Use **Open ID camera**, frame the government ID, and select **Capture government ID** for the lead and each companion.
2. Review the booking, then register it. The API validates the image format and exact group count before writing the visit and evidence together. Older walk-ins without evidence cannot be checked in and need to be registered again with evidence. Completed and pre-registered visits retain their existing lifecycle.
3. The assigned reviewer sees nationality, contact, company, host, schedule, purpose, gadgets, and identity previews. At the gate, Security can compare stored and submitted details, open the visitor profile, and check in after the approval and evidence checks pass.
4. Authorized staff can find the record in **Visitor directory**. Records sort by descending creation time, then descending visit ID. **View details** shows full face and document images.

Both registration forms offer voice or type mode for the lead and each companion. Voice mode uses strictly on-device English (India) speech recognition. The app requests the language pack automatically when a field is selected, if the browser offers a download. On unsupported browsers, the form remains usable through typing. Camera and microphone access require localhost or HTTPS and OS/browser permission.

Use synthetic photos and IDs for verification. The private MySQL evidence table is keyed to the visit and group member. Image routes apply tenant and branch or current-assignee checks, audit successful reads, and send `Cache-Control: private, no-store`. Review retention, encryption and backup policy before collecting real IDs in production. Automated face matching and government ID authenticity checks remain outside this flow.
