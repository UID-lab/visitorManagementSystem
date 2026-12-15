#!/usr/bin/env bash
set -euo pipefail
umask 077
release_dir=${1:?usage: release.sh /opt/hatsoff/releases/revision [deploy|rollback]}
operation=${2:-deploy}
cd "$release_dir"
release_dir=$(pwd -P)
revision=${release_dir##*/}
[[ "$revision" =~ ^[0-9a-f]{40}$ && "$release_dir" == "/opt/hatsoff/releases/$revision" ]]
[[ "$(cat revision)" == "$revision" ]]
case "$(uname -m)" in
  aarch64) host_architecture=arm64 ;;
  x86_64) host_architecture=amd64 ;;
  *) echo 'Unsupported host architecture'; exit 1 ;;
esac
[[ -r architecture && "$(cat architecture)" == "$host_architecture" ]] ||
  { echo 'Release architecture does not match this host'; exit 1; }

fingerprint=$(cat schema-fingerprint)
[[ "$fingerprint" =~ ^[0-9a-f]{64}$ ]]
exec 9>/opt/hatsoff/release.lock
flock -w 60 9
mode=${VMS_DEPLOYMENT_MODE:?deployment mode required}
case "$mode" in
  bootstrap) expected_db=hal_vms_bootstrap; export VMS_REDIS_DATABASE=1 ;;
  live) expected_db=hal_vms; export VMS_REDIS_DATABASE=0 ;;
  *) exit 2 ;;
esac
state="/opt/hatsoff/applied-schema-$mode"
current=/opt/hatsoff/current

export APP_ENV_FILE="/etc/hatsoff/runtime-$mode.env" MIGRATION_ENV_FILE="/etc/hatsoff/migration-$mode.env"
export RDS_CA_FILE=/etc/hatsoff/rds-global-bundle.pem
for path in "$MIGRATION_ENV_FILE" "$RDS_CA_FILE"; do
  [[ -r "$path" ]] || { echo "Missing $path"; exit 1; }
done
check_database() {
  [[ "$(grep -E '^DB_NAME=' "$1" || true)" == "DB_NAME=$expected_db" ]] ||
    { echo "Database configuration does not match release mode"; exit 1; }
}
check_database "$MIGRATION_ENV_FILE"
runtime_temp=$(mktemp /etc/hatsoff/.runtime.XXXXXX)
trap 'rm -f "$runtime_temp"' EXIT
aws secretsmanager get-secret-value --secret-id "${VMS_RUNTIME_SECRET_ARN:?}" \
  --region ap-south-1 --query SecretString --output text > "$runtime_temp"
check_database "$runtime_temp"
mv "$runtime_temp" "$APP_ENV_FILE"
if [[ "$mode" == live ]]; then
  public_origin=$(sed -n 's/^RESET_PUBLIC_ORIGIN=//p' "$APP_ENV_FILE")
  [[ "$public_origin" =~ ^https://[A-Za-z0-9.-]+$ ]] ||
    { echo 'Live release requires an HTTPS origin'; exit 1; }
  public_host=${public_origin#https://}
  curl -fsS --max-time 10 --resolve "$public_host:443:127.0.0.1" "$public_origin/__hatsoff_tls_ready" >/dev/null
fi
# Read the image manifest as data. Never execute its contents as shell.
[[ "$(wc -l < images.env | tr -d ' ')" == 3 ]]
API_IMAGE=$(sed -n 's/^API_IMAGE=//p' images.env)
WEB_IMAGE=$(sed -n 's/^WEB_IMAGE=//p' images.env)
REDIS_IMAGE=$(sed -n 's/^REDIS_IMAGE=//p' images.env)
export API_IMAGE WEB_IMAGE REDIS_IMAGE
for image in "$API_IMAGE" "$WEB_IMAGE" "$REDIS_IMAGE"; do
  [[ "$image" =~ ^[0-9]{12}\.dkr\.ecr\.ap-south-1\.amazonaws\.com/[a-z0-9/_-]+@sha256:[0-9a-f]{64}$ ]] ||
    { echo 'Expected a Mumbai ECR image by digest'; exit 1; }
done
registry=${API_IMAGE%%/*}
[[ "${WEB_IMAGE%%/*}" == "$registry" && "${REDIS_IMAGE%%/*}" == "$registry" ]]
[[ "$(df -Pk /opt/hatsoff | awk 'END{ print $4 }')" -ge 2097152 ]] || { echo 'At least 2 GiB free disk is required'; exit 1; }

case "$operation" in
  rollback)
    [[ -f .healthy && "$(cat .healthy)" == "$mode" && -f "$state" && "$(cat "$state")" == "$fingerprint" ]] ||
      { echo 'Rollback blocked: previous healthy release and identical applied migration fingerprint required'; exit 1; }
    ;;
  deploy) ;;
  *) exit 2 ;;
esac

aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin "$registry" >/dev/null
compose=(docker compose -f "$release_dir/compose.production.yml")
"${compose[@]}" pull
if [[ "$operation" == deploy ]]; then
  # MySQL DDL can commit before a migration fails. Deny rollback until the
  # complete migration set has succeeded and the applied fingerprint is known.
  printf '%s\n' unknown > "$state"
  "${compose[@]}" run --rm --no-deps migrate
  printf '%s\n' "$fingerprint" > "$state"
fi
"${compose[@]}" up -d --wait --wait-timeout 180 redis api worker web
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8088/v1/health | jq -e '.status == "ok"'
if [[ "$mode" == bootstrap ]]; then
  install -m 0644 nginx-upstream.conf /etc/nginx/snippets/hatsoff-upstream.conf
  install -m 0644 nginx-bootstrap.conf /etc/nginx/sites-available/hatsoff-bootstrap
  ln -sfn /etc/nginx/sites-available/hatsoff-bootstrap /etc/nginx/sites-enabled/hatsoff
  rm -f /etc/nginx/sites-enabled/default
  nginx -t
  systemctl reload nginx
  curl -fsS --max-time 10 http://127.0.0.1/v1/health | jq -e '.status == "ok"'
else
  curl -fsS --max-time 10 --resolve "$public_host:443:127.0.0.1" "$public_origin/v1/health" | jq -e '.status == "ok"'
fi
if [[ -L "$current" && "$(readlink "$current")" != "$release_dir" ]]; then
  ln -sfn "$(readlink "$current")" /opt/hatsoff/previous
fi
printf '%s\n' "$mode" > .healthy
ln -sfn "$release_dir" "$current"
