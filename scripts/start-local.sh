#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
started=$(date +%s)
phase=$started
mark_phase() {
  now=$(date +%s)
  printf '%s: %ss\n' "$1" "$((now - phase))"
  phase=$now
}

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

if [ "${VMS_SKIP_GIT_SYNC:-0}" = 1 ]; then
  branch=$(git symbolic-ref --quiet --short HEAD || printf 'detached HEAD\n')
  printf '%s\n' 'Starting the current checkout without Git sync.'
else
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
  if ! git fetch "$remote" "$upstream"; then
    # Check the names advertised by the remote, since a case-insensitive disk may
    # resolve an incorrectly cased remote-tracking ref locally.
    if refs=$(git ls-remote --heads "$remote"); then
      match=$(printf '%s\n' "$refs" |
        awk -v ref="$upstream" 'tolower($2) == tolower(ref) { print $2 }')
      if [ "$match" != "$upstream" ]; then
        printf 'The upstream %s does not exist on %s. Branch names are case-sensitive on the remote.\n' "$upstream" "$remote" >&2
        if [ -n "$match" ]; then
          printf 'Matching remote branch: %s\n' "${match#refs/heads/}" >&2
        fi
        printf '%s\n' 'Keep this checkout for any local work and switch to the exact remote branch in a separate checkout, or correct the local upstream before retrying.' >&2
      fi
    fi
    exit 1
  fi
  git merge --ff-only FETCH_HEAD
fi

mark_phase "Git sync"

# Load the helper after syncing so startup uses the selected branch’s runtime code.
. ./scripts/local-container-runtime.sh
ensure_container_runtime

# An explicit COMPOSE_FILE still allows an intentional local override.
export COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
compose_config=$(docker compose config)
mark_phase "Runtime and Compose configuration"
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
  recreate=
  retry_dns=1
  until docker compose up -d --wait --no-build ${recreate:+--force-recreate} "$@" >"$startup_log" 2>&1; do
    cat "$startup_log" >&2
    if use_free_port; then
      # A failed parallel start can leave other containers without usable network
      # endpoints. Recreate this group while reusing its existing volumes.
      recreate=1
    elif [ "$#" -eq 0 ] && [ "$retry_dns" -eq 1 ] &&
         grep -qE 'service .*migrate.*(exit|complete)' "$startup_log" &&
         docker compose logs --no-color --tail=20 migrate 2>&1 | grep -qE 'getaddrinfo (ENOTFOUND|EAI_AGAIN) db([[:space:]]|$)'; then
      printf '\nMigration could not resolve db. Recreating the local containers once to restore their network.\n' >&2
      retry_dns=0
      recreate=1
    else
      startup_failed
    fi
  done
  cat "$startup_log"
}

build_key=$({ git rev-parse HEAD:backend HEAD:frontend; printf '%s' "$compose_config"; } | git hash-object --stdin)
cache_file=$(git rev-parse --git-path "hatsoff-build-$build_key")
cache_allowed=1
if [ "${VMS_SKIP_GIT_SYNC:-0}" = 1 ] &&
   [ -n "$(git status --porcelain --untracked-files=normal -- backend frontend)" ]; then
  cache_allowed=0
fi
images=$(docker compose config --images | sort -u)
image_ids() {
  # Compose image references are newline-delimited Docker names without spaces.
  # shellcheck disable=SC2086
  docker image inspect --format '{{.Id}}' $images 2>/dev/null
}
ids=$(image_ids) || ids=
if [ "$cache_allowed" = 1 ] && [ -n "$ids" ] && [ -f "$cache_file" ] && [ "$(cat "$cache_file")" = "$ids" ]; then
  printf '%s\n' 'Reusing images for this source and Compose configuration.'
else
  printf '%s\n' 'Building Hatsoff VMS images…'
  docker compose build api web || startup_failed
fi
mark_phase "Image preparation"

# Settle infrastructure port bindings before creating migration or application containers.
ensure_published_ports() {
  for mapping in "$@"; do
    service_name=${mapping%:*}
    container_port=${mapping#*:}
    if ! docker compose port "$service_name" "$container_port" >/dev/null 2>&1; then
      printf '\n%s has no published port. Recreating its container.\n' "$service_name" >&2
      compose_up --force-recreate --no-deps "$service_name"
      docker compose port "$service_name" "$container_port" >/dev/null || startup_failed
      if [ "$service_name" = api ]; then compose_up --force-recreate --no-deps web; fi
    fi
  done
}
compose_up db redis localstack mailpit
ensure_published_ports db:3306 redis:6379 localstack:4566 mailpit:8025
compose_up
ensure_published_ports api:3000 web:8080
mark_phase "Service readiness"

binding=$(docker compose port web 8080)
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
if ! curl --noproxy '*' --max-time 12 -fsS "http://localhost:${api_binding##*:}/v1/health" >/dev/null ||
   ! curl --noproxy '*' --max-time 12 -fsS "$url/v1/health" >/dev/null; then
  startup_failed
fi

if [ "$cache_allowed" = 1 ] && ids=$(image_ids) && [ -n "$ids" ]; then
  printf '%s\n' "$ids" >"$cache_file"
fi
mark_phase "HTTP verification"
printf 'Total startup: %ss\n' "$((phase - started))"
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
