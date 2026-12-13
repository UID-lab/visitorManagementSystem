# Branding, voice entry and shared approvals

## Super Admin branding

Open **Super Admin settings** from the workspace or visit `/workspace/admin/settings`. Replace the logo or hero with JPEG, PNG, or WebP. Logos can be up to 230 KB and hero images up to 950 KB. Select the hero alignment, edit the sign-in headline and Overview announcement, and choose whether Overview uses the sign-in hero or its own image. **Save changes** publishes the draft. To restore the built-in logo and simulator photo, use **Reset to default**, then save.

The logo appears in the workspace and sign-in header. Active Overview and sign-in pages refresh within a few seconds. Publication is stored and audited per tenant. Signed-in staff see their own tenant. Set `VMS_BRANDING_PUBLIC_TENANT_ID` in Compose or `BRANDING_PUBLIC_TENANT_ID` on the API to choose the branding shown before sign-in. The default is `tenant-hal`. Employee accounts are provisioned by an administrator.

Built-in hero photography comes from the HATSOFF site. The built-in logo vector is adapted from the supplied current HATSOFF reference. [Simulator photograph](https://hatsoff-training.com/images/HATSOFF_STILL_10.jpg)

## Dictation and entry

Use Voice mode in pre-registration or walk-in, including companion rows. The browser handles recognition. It can use its normal speech service and may need a network connection. Microphone permission and browser support are required. Say a complete email, for example **Priya underscore Rao plus guest at example dot co dot in**. Review the normalized address before registration. A silent field advances without changing its value. If speech was heard but the email or phone is incomplete, click the field and dictate the full value again. Type mode cancels listening. Visitor email remains required even when a field was skipped by dictation.

## Shared approvals and reminders

- In pre-registration, select **I approve (host)** and choose an **Allocated approver**. Confirming registration records the host decision and opens the named approver’s step. **Me + approver** keeps both decisions explicit and sequential. **Approver only** leaves the decision with the branch approver.
- Both the host and named approver can follow the same details in **Visit approvals**. Only the current reviewer can decide. Use **Recent decisions** to see the outcome.
- **Gate operations** includes a branch approval queue. Choose **Trigger approval reminder** in the queue or in QR pass review. The visit goes to the top of the gate and relevant approval queues. The reminder remains visible across handoff to the next reviewer while the visit is pending. Entry remains blocked until approvals are satisfied.
- Employee and visitor directories show the newest registrations on page one. The approval queues put reminders first, then newest visits. Audit history retains chronological ordering.

## Verify

Start a seeded disposable stack, then run the Swagger smoke check from the repository root using the app and Mailpit URLs printed by the startup script.

```sh
VMS_VERIFY_URL=http://localhost:5173 VMS_VERIFY_MAILPIT=http://localhost:8025 python3 scripts/verify-api.py
```

In separate tabs sign in as the host, assigned approver, Security, and Super Admin. Register a synthetic visitor as the host, confirm the details in both approval views, trigger a gate reminder, then approve and check in the visitor with their QR token. From Super Admin settings publish a test announcement and confirm it reaches an open Overview in another role. Browser speech uses the operating device, so repeat dictation with a microphone on the target workstation.
