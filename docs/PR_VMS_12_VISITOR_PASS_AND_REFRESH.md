# Visitor QR emails and a more reliable registration flow

## What this change fixes

- **Hero text on refresh.** The first render showed bundled defaults before the saved settings arrived. The public login and signed-in workspace also shared one cache entry, although they can read different tenants. The page now waits for confirmed settings before displaying the hero text. Public and signed-in reads use separate cache entries, and the server reads the revision and its settings together.
- **QR pass delivery.** Walk-ins were excluded from email delivery, and the pre-registration email included only a token. Both now email a scannable QR image in a visitor pass card to the lead and listed companions. A pass sent before approval tells the visitor that entry is still pending. The final approval queues a confirmed pass.
- **Group voice entry.** Each visitor card used to stop at the end of its own short sequence. Now one browser speech session steps through the lead and each companion, then the shared meeting fields. You can start on a specific card or click a field to dictate it again. If a compatible language pack is already installed, the browser can use on-device recognition. Otherwise it uses its built-in speech service. No application account or API key is required.
- **Sign out.** The shared workspace control now says **Sign out**, returns the user to login, and revokes that tab's access and refresh tokens. Separate logins have distinct access tokens even when both tabs use the same account.
- **Logo.** The shared asset now uses the white wordmark and rotor treatment from the login reference, with Visitor Management built into the default lockup.
- **Visit timing.** Pre-registration disables days and time slots before the current minute. Walk-ins still start on arrival. The API rejects a past start for either flow, including manually entered times.

## How QR delivery works

```mermaid
flowchart LR
  A[Register the visitor] --> B[Save the visit and queue the QR email together]
  B --> C[Existing mail worker sends the QR image]
  C --> D{Approval still needed?}
  D -->|Yes| E[Visitor sees Pending approval]
  E --> F[Final approval queues a confirmed pass]
  D -->|No| G[Visitor shows the QR at the gate]
  F --> G
```

If email delivery fails, the worker retries up to five attempts using the existing SMTP connection. A reminder or QR email never grants entry. Gate operations still check the visit status.

## How to verify

1. Sign in as Super Admin, publish a new hero image and headline, and refresh login and Overview. Check the new text after loading and after a second refresh.
2. As Host, pre-register three synthetic visitors. Dictate their details with Voice mode, try an earlier date and time, then submit a valid visit. As Reception, repeat for an immediate walk-in with face and ID capture.
3. In Mailpit, open messages for the lead and companions. Check the QR attachment and approval status. As Approver, complete the review. As Security, validate the confirmed QR and check the visitor in and out.
4. Sign out using each role, including Branch Admin, and confirm that the tab returns to login. A second independently signed-in tab should stay signed in.

Run the API smoke against a disposable seeded stack with its printed app and Mailpit ports.

```sh
VMS_VERIFY_URL=http://localhost:5173 VMS_VERIFY_MAILPIT=http://localhost:8025 python3 scripts/verify-api.py
```

## Pre-registered arrivals

Authorized hosts and operators can book ahead with a visitor email and schedule. Photo and government ID stay out of the booking form. **Find returning visitor** reads the latest contact details for that email in the selected branch. It fills empty contact fields and keeps the visit schedule, purpose, host, and any typed details.

The host and allocated approver can still review the shared booking. At arrival, Security scans the pre-registration pass, reviews the record and any declared items, then captures the face and ID for each visitor. **Generate Pass & Allow Inside** stores the evidence, marks the booking inside, closes outstanding approval tasks, and queues the active QR email in a single transaction. This path respects gate and branch permissions, expiry, revocation, rejection, and blacklisting. Walk-ins continue through their existing approval process.

```mermaid
flowchart LR
  A[Book visit with email] --> B[Host and allocated approver see the booking]
  B --> C[Security scans pre-registration QR]
  C --> D[Capture face and ID for every visitor]
  D --> E[Verify gate entry and mark visitors inside]
  E --> F[Send active QR pass by email]
```

The header shows the signed-in person's name and a greeting based on the local time. The app footer appears on public and workspace screens. Password recovery uses a dark backing behind the light logo.

Voice mode starts the browser recognizer immediately from the click, waits for microphone startup, and displays the recognized words. It keeps listening through short pauses, confirms a completed field, and advances after a brief delay. If the browser cannot start or capture audio, it displays the failure and keeps the user on the field so they can retry or type.

## Group roster storage, voice review, and the header greeting

Group guests were stored together in a booking's JSON roster, so there was no individual row to find or report on in MySQL. Both pre-registration and walk-in now save each companion's name, email, phone, and nationality in `visit_companions` in the same transaction as the booking. The migration copies companions from saved rosters. The lead stays linked through `visits.visitor_id`. The first companion has `person_index = 1`, which matches the walk-in identity evidence for that guest. Counts from older bookings that never included a roster cannot supply missing names or contact details.

```mermaid
flowchart LR
  A[Add visitors to a pre-registration or walk-in] --> B[Review and submit the group]
  B --> C[Save booking and one row per companion together]
  C --> D[Use the booking in approvals and at the gate]
```

Voice mode checks the whole phone number or email against the field's rules and can use alternative words from more than one part of the same phrase. Use **Use spoken value** to confirm the preview, or let dictation advance after a pause. Click the field again to re-dictate it. The shared workspace header now reads, for example, **Good Evening, Anthony Stanley!**
