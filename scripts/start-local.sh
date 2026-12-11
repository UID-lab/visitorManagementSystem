#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    # Run inside WSL so Linux package installation and the Compose runner use the same environment.
    if ! wsl.exe --exec sh -c 'exit 0' >/dev/null 2>&1; then
      wsl.exe --install -d Ubuntu
      printf '%s\n' 'Finish WSL setup, restart Windows if prompted, and run the script again.'
      exit 1
    fi
    exec wsl.exe --cd "$(cygpath -w "$PWD")" --exec sh scripts/start-local.sh
    ;;
esac
. ./scripts/local-container-runtime.sh
ensure_host_tools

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

# Load the helper after syncing so startup uses the selected branch’s runtime code.
. ./scripts/local-container-runtime.sh
ensure_container_runtime

# An explicit COMPOSE_FILE still allows an intentional local override.
export COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
docker compose config --quiet
startup_failed() {
  printf '\nHatsoff VMS startup failed. Container status and recent service logs follow.\n' >&2
  docker compose ps -a >&2 || true
  docker compose logs --tail=60 localstack mailpit db redis migrate seed api worker web >&2 || true
  exit 1
}

startup_log=$(mktemp "${TMPDIR:-/tmp}/hal-vms-start.XXXXXX")
trap 'rm -f "$startup_log"' 0

use_free_port() {
  service=$(grep -Ei 'port is already allocated|address already in use' "$startup_log" |
    sed -nE 's/.*endpoint [^[:space:]]+-(db|redis|localstack|mailpit|api|web)-[0-9]+[[:space:]:].*/\1/p' |
    head -n 1)
  case "$service" in
    db) port_var=VMS_DB_PORT ;;
    redis) port_var=VMS_REDIS_PORT ;;
    localstack) port_var=VMS_AWS_PORT ;;
    mailpit) port_var=VMS_MAIL_PORT ;;
    api) port_var=VMS_API_PORT ;;
    web) port_var=VMS_WEB_PORT ;;
    *) return 1 ;;
  esac
  if [ "$(printenv "$port_var" || true)" = 0 ]; then
    return 1
  fi
  printf '\n%s host port is occupied. Retrying with a free loopback port.\n' "$service" >&2
  export "$port_var=0"
}

compose_up() {
  until docker compose up -d --wait --no-build "$@" >"$startup_log" 2>&1; do
    cat "$startup_log" >&2
    use_free_port || startup_failed
  done
  cat "$startup_log"
}

start_published() {
  service_name=$1
  container_port=$2
  shift 2
  compose_up "$@" "$service_name"
  if ! docker compose port "$service_name" "$container_port" >/dev/null 2>&1; then
    printf '\n%s is missing its published port. Recreating its container.\n' "$service_name" >&2
    compose_up --force-recreate --no-deps "$service_name"
    docker compose port "$service_name" "$container_port" >/dev/null || startup_failed
  fi
}

# Start published services one at a time so a bind error cannot leave
# sibling containers running without their configured port mappings.
printf '%s\n' 'Starting local dependencies…'
start_published db 3306
start_published redis 6379
start_published localstack 4566
start_published mailpit 8025

printf '%s\n' 'Building Hatsoff VMS images…'
docker compose build api web || startup_failed
start_published api 3000
start_published web 80 --no-deps
compose_up --no-deps worker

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

api_binding=$(docker compose port api 3000)
if ! curl --noproxy '*' --max-time 12 -fsS "http://localhost:${api_binding##*:}/v1/health" >/dev/null; then
  startup_failed
fi

printf '\nVerified %s (%s) at %s\n' "$branch" "$(git rev-parse --short HEAD)" "$url"
printf 'Pre-registration: %s/host/pre-register\n' "$url"

show_binding() {
  if service_binding=$(docker compose port "$2" "$3"); then
    printf '%s: %s%s%s\n' "$1" "$4" "${service_binding##*:}" "${5:-}"
  fi
}

show_binding 'API health' api 3000 'http://localhost:' '/v1/health'
show_binding Mailpit mailpit 8025 'http://localhost:'
show_binding MySQL db 3306 '127.0.0.1:'
show_binding LocalStack localstack 4566 'http://localhost:'
show_binding Redis redis 6379 '127.0.0.1:'
