#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

branch=$(git symbolic-ref --quiet --short HEAD) || {
  printf '%s\n' 'Switch to a local branch before starting the app.' >&2
  exit 1
}
remote=$(git config --get "branch.$branch.remote") || {
  printf 'Branch %s has no upstream. Set its Git upstream, then retry.\n' "$branch" >&2
  exit 1
}
upstream=$(git config --get "branch.$branch.merge") || {
  printf 'Branch %s has no upstream ref. Set its Git upstream, then retry.\n' "$branch" >&2
  exit 1
}

if ! git diff --quiet || ! git diff --cached --quiet; then
  printf '%s\n' 'Commit or stash your tracked changes before syncing the branch.' >&2
  exit 1
fi

printf 'Syncing %s from %s…\n' "$branch" "$remote"
git fetch "$remote" "$upstream"
git merge --ff-only FETCH_HEAD

# Docker builds from source and ignores dist and node_modules. Clear artifacts
# used by host-side Vite too, without touching dependencies or Docker volumes.
rm -rf frontend/dist
if [ ! -L frontend/node_modules ]; then
  rm -rf frontend/node_modules/.vite frontend/node_modules/.vite-temp
fi

# An explicit COMPOSE_FILE still allows an intentional local override.
export COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
docker compose config --quiet
startup_failed() {
  printf '\nHAL VMS startup failed. Container status and recent service logs follow.\n' >&2
  docker compose ps -a >&2 || true
  docker compose logs --tail=60 localstack mailpit db migrate seed api worker >&2 || true
  exit 1
}

# Settle infrastructure before migrations. A port conflict cannot interrupt
# MySQL startup while a migration is connecting.
infra_log=$(mktemp "${TMPDIR:-/tmp}/hal-vms-start.XXXXXX")
trap 'rm -f "$infra_log"' 0
start_infrastructure() {
  docker compose up -d --wait db redis localstack mailpit
}

if ! start_infrastructure >"$infra_log" 2>&1; then
  cat "$infra_log" >&2
  # Retry only a Mailpit bind failure. Let Docker choose a free loopback
  # port, and keep the same binding for the rest of this startup.
  if grep -Ei 'mailpit.*(port is already allocated|address already in use)' "$infra_log" >/dev/null; then
    printf '\nMailpit port is occupied. Retrying with a free loopback port.\n' >&2
    export VMS_MAIL_PORT=0
    start_infrastructure || startup_failed
  else
    startup_failed
  fi
else
  cat "$infra_log"
fi

docker compose up -d --build --wait || startup_failed

binding=$(docker compose port web 80)
port=${binding##*:}
case "$port" in
  ''|*[!0-9]*)
    printf 'Unable to determine the published web port from %s.\n' "$binding" >&2
    exit 1
    ;;
esac
url="http://localhost:$port"
container_page=$(docker compose exec -T web cat /usr/share/nginx/html/index.html)
host_page=$(curl --noproxy '*' --max-time 12 -fsS "$url/login")
if [ -z "$host_page" ] || [ "$host_page" != "$container_page" ]; then
  printf 'The response at %s does not match the web container. Check which local process serves that port.\n' "$url" >&2
  exit 1
fi

printf '\nVerified %s (%s) at %s\n' "$branch" "$(git rev-parse --short HEAD)" "$url"
printf 'Pre-registration: %s/host/pre-register\n' "$url"

if mail_binding=$(docker compose port mailpit 8025); then
  printf 'Mailpit: http://localhost:%s\n' "${mail_binding##*:}"
fi
