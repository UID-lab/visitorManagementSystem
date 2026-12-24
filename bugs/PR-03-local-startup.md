# PR #3 — Local startup and visitor workflows

PR: https://github.com/UID-lab/visitorManagementSystem/pull/3

## Bug
Local Compose startup could fail during LocalStack probing or transient seed DNS resolution.

## Root cause
The startup probe and seed retry behavior did not adequately accommodate service readiness, as described in the PR.

## Fix
Use a loopback LocalStack probe and retry transient seed DNS failures.

## Affected files
- docker-compose.yml
- backend/scripts/seed.mjs
- README.md

See the PR's changed-file list for the full scope. A clean macOS startup was not verified in the PR.
