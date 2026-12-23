# PR #19 — Remove obsolete SSH fixtures and complete the production acceptance checklist

## Bug

Security alert #1 fired on a vendored ssh2 test fixture from the initial commit. PR #20 was only the merge vehicle bringing this cleanup into main, so it is documented here rather than in a separate file.

## Root cause

The obsolete vendored ssh2 v1.17.0 package remained in the tree though the current lockfile, app, and deployment code do not use ssh2; dependency installs were not ignored.

## Fix

Removed the vendored package, ignored future dependency installs, and added production acceptance checks to the runbook. Alert/history cleanup was explicitly left to the repo owner.

## Affected files

- `.gitignore`
- `node_modules/ssh2/** (about 151 deleted vendored files)`
