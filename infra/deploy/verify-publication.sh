#!/usr/bin/env bash
set -euo pipefail

repo=${1:?GitHub repository required}
revision=${2:?Commit SHA required}
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]

runs=$(gh api --paginate --method GET "repos/$repo/actions/workflows/ci.yml/runs"   -f branch=main -f event=push -f head_sha="$revision"   --jq '.workflow_runs[] | select(.conclusion == "success") | .id')
while IFS= read -r run; do
  [[ -n "$run" ]] || continue
  published=$(gh api --paginate --method GET "repos/$repo/actions/runs/$run/jobs"     -f filter=latest --jq '.jobs[] | select(.name == "publish" and .conclusion == "success") | .id')
  if [[ -n "$published" ]]; then
    printf 'Publication verified in CI run %s\n' "$run"
    exit 0
  fi
done <<< "$runs"
echo "No successful publish job for main revision $revision" >&2
exit 1
