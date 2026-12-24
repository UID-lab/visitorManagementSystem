# PR #23 — Pre-registration, credential exposure and employee onboarding

Reference: https://github.com/UID-lab/visitorManagementSystem/pull/23

## Bug: Super Admin pre-registration used the ordinary host/approval workflow
- **Root cause:** the form/API did not have a distinct Super Admin pre-registration path, so host/approver fields and approval steps could be applied incorrectly.
- **Fix:** make the Super Admin the host, validate their own employee ID, hide ordinary host/approval selection, and create the visit pre-approved without approval steps.
- **Verification:** visit e2e tests assert the Super Admin host and absence of approval steps.

## Bug: sensitive QR tokens and initial-password workflows exposed unnecessary secrets
- **Root cause:** the pass UI/email included raw token fallback/copy paths and employee creation prompted administrators to share an initial password.
- **Fix:** remove raw token display/copy fallbacks and replace the initial-password dialog with welcome-email status and a one-time setup-link flow.
- **Verification:** frontend component, email-template and welcome-mail tests assert secrets are absent and the email path is used.

## Bug: employee welcome-email status and bulk import behavior were not visible/reliable
- **Root cause:** bulk import lacked a complete per-employee delivery outcome and the UI retained an initial-password handoff.
- **Fix:** report per-employee welcome status, use the shared welcome mailer and present the employee-created confirmation.
- **Verification:** employee welcome unit/e2e tests cover bulk role assignment and mail outcomes.

## Bug: approval and visit details could show stale visitor-profile values
- **Root cause:** some reads used the first-write-wins visitor identity profile instead of the visit's submitted snapshot.
- **Fix:** prefer visit-scoped submitted visitor fields when rendering approval/history and visit information.
- **Verification:** visit and approval e2e tests exercise snapshot-based values.

## Affected files

- `backend/src/docs/openapi.ts`
- `backend/src/modules/approvals/approvals.service.ts`
- `backend/src/modules/auth/auth.controller.ts`
- `backend/src/modules/queue/pass-email.ts`
- `backend/src/modules/queue/visitor-mail.ts`
- `backend/src/modules/users/employees.service.ts`
- `backend/src/modules/users/welcome-mailer.ts`
- `backend/src/modules/visitors/visit.dto.ts`
- `backend/src/modules/visitors/visitors.controller.ts`
- `backend/src/modules/visitors/visits.service.ts`
- `backend/test/ (employees, visitor-mail, visits specs)`
- `frontend/src/screens/employees/BulkEmployeeImport.tsx`
- `frontend/src/screens/employees/Employees.tsx`
- `frontend/src/screens/host/HostPreRegistration.tsx`
- `frontend/src/ui/EntryDetails.tsx`
- `frontend/src/ui/components.tsx`
- `scripts/verify-api.py`
