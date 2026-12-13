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
