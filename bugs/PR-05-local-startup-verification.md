# PR #5 — Local startup verification

PR: https://github.com/UID-lab/visitorManagementSystem/pull/5

## Bug
Local startup verification could report an incorrect application URL or use stale frontend artifacts.

## Root cause
The startup script needed to discover the actual web binding and verify the served login HTML against the running container; stale build artifacts and Vite caches could interfere with verification. The PR description does not establish a more specific root cause.

## Fix
Clear build artifacts and caches, discover the published binding, and verify the login HTML before reporting success. Preserve local edits when syncing.

## Affected files
- scripts/start-local.sh

See the PR changed-file list for related scheduling UI changes.
