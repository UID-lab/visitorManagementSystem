# PR #26 — Gate reminders, responsive identity photos and gadget evidence

Reference: https://github.com/UID-lab/visitorManagementSystem/pull/26

## Bug: gate reminder emails could use a returning visitor's stale profile name
- **What happened:** re-triggering an approval reminder for a specific visit could put the name from a shared visitor profile in the email instead of the name submitted for the waiting visit.
- **Root cause:** the recipient query selected `visitors.full_name` without preferring the visit's submitted visitor snapshot, and the delivery loop did not verify that the lookup result belonged to the visit being re-triggered.
- **Fix:** select the name from `visits.submitted_visitor` with a profile fallback, include the visit ID in the recipient lookup, and skip delivery when it does not match the re-triggered visit.
- **Affected files:** `backend/src/modules/approvals/pending-step.ts`, `backend/src/modules/queue/visitor-mail.ts`.
- **Verification:** `backend/test/visitor-mail.spec.ts` covers the expected visitor-specific reminder and rejects a mismatched visit ID.

## Bug: mobile identity thumbnails rendered as ovals
- **What happened:** identity photos captured on mobile devices did not retain a circular crop in the Visitor Directory.
- **Root cause:** thumbnail styles relied on border radius without fixing the image and container to equal dimensions or enforcing a square aspect ratio.
- **Fix:** set fixed square dimensions, `aspect-ratio: 1 / 1`, `object-fit: cover`, and circular clipping on the thumbnail image.
- **Affected files:** `frontend/src/index.css`.
- **Verification:** the responsive CSS now enforces the same square crop independent of source image dimensions; device camera verification remains a manual check.

## Bug: declared gadget evidence was not visible in the Visitor Directory
- **What happened:** uploaded gadget pictures were not returned with the directory visit record and could not be displayed in the visit details.
- **Root cause:** the directory query returned gadget names/counts but omitted the declared gadget JSON payload.
- **Fix:** include `declared_gadgets` in the directory result and render the uploaded pictures in the details view.
- **Affected files:** `backend/src/modules/visitors/directory.service.ts`, `backend/src/modules/visitors/directory.service.spec.ts`, `frontend/src/screens/visitors/VisitorDirectory.tsx`.
- **Verification:** the directory service regression test asserts that the stored gadget picture is returned with the visit.

## UI defect: optional gadget capture was open by default
- **What happened:** the optional gate gadget capture card occupied space before security staff requested it.
- **Root cause:** the card was rendered unconditionally for gate capture.
- **Fix:** hide the card behind an explicit Add Gadget Photo button and expose its expanded state.
- **Affected files:** `frontend/src/ui/IdentityCapture.tsx`, `frontend/src/ui/IdentityCapture.test.tsx`, `frontend/src/index.css`.
- **Verification:** the component test checks that the card starts collapsed.

## UI defect: Super Admin pre-registration notice touched the following controls
- **What happened:** the pre-registration notice had no consistent separation from the controls below it.
- **Root cause:** no spacing wrapper or margin was applied.
- **Fix:** add a dedicated wrapper with the existing 12px spacing scale.
- **Affected files:** `frontend/src/screens/host/HostPreRegistration.tsx`, `frontend/src/index.css`.
- **Verification:** spacing is applied by the dedicated wrapper.
