# PR #11 — LocalStack readiness

PR: https://github.com/UID-lab/visitorManagementSystem/pull/11

## Bug
Local startup could proceed before the emulator resources were ready.

## Root cause
The readiness hook did not provision the required queues and documents bucket before dependent services started.

## Fix
Provision the resources in the readiness hook, wait for its successful completion and print service status and recent logs on failure.

## Affected files
- docker-compose.yml
- scripts/localstack-ready.sh
- scripts/start-local.sh

The PR reports successful readiness-hook runs; a clean container startup was blocked by cloud disk capacity.
