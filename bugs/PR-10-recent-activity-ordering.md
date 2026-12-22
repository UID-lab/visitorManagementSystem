# PR #10 — Recent activity ordering

PR: https://github.com/UID-lab/visitorManagementSystem/pull/10

## Bug
Employee and visitor lists did not present recent activity first; approval reminders needed to be visible at the top of the list.

## Root cause
List ordering did not reflect recent activity and reminder priority. The PR description does not identify the exact original query or comparator.

## Fix
Sort employee and visitor lists by recent activity and prioritize approval steps when a gate reminder is queued.

## Affected files
- Frontend employee, visitor and emergency screens
- Backend employee, visitor and check-in modules
- Backend HTTP integration tests

See the PR changed-file list for exact paths.
