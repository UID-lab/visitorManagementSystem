#!/usr/bin/env bash
set -euo pipefail

: "${REVISION:?}" "${INSTANCE_ID:?}" "${RELEASE_DOCUMENT:?}"
[[ "$REVISION" =~ ^[a-f0-9]{40}$ ]]
case "${OPERATION:?}" in deploy|rollback) ;; *) exit 2 ;; esac
case "${DEPLOYMENT_MODE:?}" in
  bootstrap) ;;
  live) [[ "${PUBLIC_ORIGIN:?}" =~ ^https://[A-Za-z0-9.-]+$ ]] ;;
  *) exit 2 ;;
esac

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
aws_options=(--cli-connect-timeout 5 --cli-read-timeout 10)
# By default the document can run for 420 seconds, with an upper bound of 840.
# Cap delivery at 120 seconds and allow another minute for SSM state propagation.
deadline=$((SECONDS + 1020))
if ! command_id=$(AWS_MAX_ATTEMPTS=1 timeout 20s aws "${aws_options[@]}" ssm send-command     --instance-ids "$INSTANCE_ID" --document-name "$RELEASE_DOCUMENT" --timeout-seconds 120     --parameters "revision=$REVISION,operation=$OPERATION,mode=$DEPLOYMENT_MODE"     --query Command.CommandId --output text 2>"$work/ssm-error") ||
    [[ ! "$command_id" =~ ^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$ ]]; then
  echo 'SSM did not return a command ID. Check Run Command history before dispatching again.' >&2
  exit 1
fi
printf 'SSM command %s on %s (%s, %s)\n' "$command_id" "$INSTANCE_ID" "$DEPLOYMENT_MODE" "$OPERATION"

while ((SECONDS < deadline)); do
  # Fetch status metadata only. Remote stdout and stderr may contain private data.
  if invocation=$(AWS_MAX_ATTEMPTS=1 timeout 20s aws "${aws_options[@]}" ssm get-command-invocation       --command-id "$command_id" --instance-id "$INSTANCE_ID"       --query '{Status:Status,ResponseCode:ResponseCode}' --output json 2>"$work/ssm-error"); then
    status=$(jq -er '.Status' <<< "$invocation")
    case "$status" in
      Success)
        if ! jq -e '.ResponseCode == 0' <<< "$invocation" >/dev/null; then
          echo "SSM command $command_id reported Success without exit code 0" >&2
          exit 1
        fi
        if [[ "$DEPLOYMENT_MODE" == live ]] &&
          ! curl -fsS --max-time 15 "$PUBLIC_ORIGIN/v1/health" | jq -e '.status == "ok"' >/dev/null; then
          echo "SSM command $command_id completed, but the public HTTPS health check failed." >&2
          exit 1
        fi
        echo "SSM command $command_id completed and health checks passed."
        exit 0 ;;
      Pending|InProgress|Delayed|Cancelling) ;;
      Failed|Cancelled|TimedOut)
        code=$(jq -er '.ResponseCode | numbers' <<< "$invocation")
        echo "SSM command $command_id ended with $status (exit code $code). See Run Command history." >&2
        exit 1 ;;
      *)
        echo "SSM command $command_id returned an unexpected status. See Run Command history." >&2
        exit 1 ;;
    esac
  else
    result=$?
    if ((result != 124)) && ! grep -Eq \
      '[(](InvocationDoesNotExist|ThrottlingException|Throttling|TooManyRequestsException|InternalServerError|ServiceUnavailable)[)]|Could not connect to the endpoint URL|Read timeout on endpoint URL' "$work/ssm-error"; then
      echo "Could not read SSM command $command_id. Verify workflow IAM and check Run Command history." >&2
      exit 1
    fi
  fi
  sleep 10
done
echo "Timed out waiting for SSM command $command_id. Check Run Command history and host state before retrying." >&2
exit 1
