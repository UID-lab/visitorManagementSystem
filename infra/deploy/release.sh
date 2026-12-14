#!/usr/bin/env bash
# Invoked by SSM as root on the environment's EC2 host after the bundle is fetched.
set -euo pipefail
umask 077
release_dir=${1:?usage: release.sh /opt/hatsoff/releases/commit}
cd "$release_dir"
exec 9>/opt/hatsoff/release.lock
flock -w 60 9

export APP_ENV_FILE=/etc/hatsoff/runtime.env MIGRATION_ENV_FILE=/etc/hatsoff/migration.env
export RDS_CA_FILE=/etc/hatsoff/rds-global-bundle.pem
source ./images.env
export API_IMAGE WEB_IMAGE
for image in "$API_IMAGE" "$WEB_IMAGE"; do
  [[ "$image" =~ ^[a-z0-9./:-]+@sha256:[0-9a-f]{64}$ ]] || { echo "Expected ECR image digest"; exit 1; }
done
for path in "$APP_ENV_FILE" "$MIGRATION_ENV_FILE" "$RDS_CA_FILE"; do
  [[ -r "$path" ]] || { echo "Missing $path"; exit 1; }
done
registry=${API_IMAGE%%/*}
aws ecr get-login-password --region "${AWS_REGION:-ap-south-1}" | docker login --username AWS --password-stdin "$registry" >/dev/null
compose=(docker compose -f "$release_dir/compose.production.yml")
"${compose[@]}" pull
"${compose[@]}" run --rm --no-deps migrate
# First production launch and plaintext upgrades must run with old writers stopped.
if [[ ${ENCRYPT_LEGACY_EVIDENCE:-false} == true ]]; then
  "${compose[@]}" stop api worker
  "${compose[@]}" run --rm --no-deps encrypt-evidence
fi
"${compose[@]}" up -d --wait --wait-timeout 180 redis api worker web
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8088/v1/health
ln -sfn "$release_dir" /opt/hatsoff/current
