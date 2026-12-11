#!/bin/sh
set -eu

export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_DEFAULT_REGION=ap-south-1
export AWS_MAX_ATTEMPTS=1 AWS_PAGER= AWS_EC2_METADATA_DISABLED=true
export NO_PROXY="127.0.0.1,localhost,${NO_PROXY:-}" no_proxy="127.0.0.1,localhost,${no_proxy:-}"

aws_local() {
  awslocal --endpoint-url=http://127.0.0.1:4566 --cli-connect-timeout 3 --cli-read-timeout 5 "$@"
}

retry() {
  attempt=1
  until "$@"; do
    if [ "$attempt" -ge 6 ]; then
      printf 'LocalStack could not complete: %s\n' "$*" >&2
      return 1
    fi
    attempt=$((attempt + 1))
    sleep 2
  done
}

for queue in hal-vms-notifications hal-vms-notifications-dlq hal-vms-jobs hal-vms-jobs-dlq; do
  retry aws_local sqs create-queue --queue-name "$queue"
done

ensure_documents_bucket() {
  aws_local s3api head-bucket --bucket hal-vms-documents >/dev/null 2>&1 ||
    aws_local s3api create-bucket --bucket hal-vms-documents       --create-bucket-configuration LocationConstraint=ap-south-1
}
retry ensure_documents_bucket
printf '%s\n' 'HAL VMS LocalStack resources are ready.'
