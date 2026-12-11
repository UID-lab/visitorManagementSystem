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
if ! docker compose up -d --build --wait; then
  printf '\nHAL VMS startup failed. Container status and recent service logs follow.\n' >&2
  docker compose ps -a >&2 || true
  docker compose logs --tail=60 localstack migrate seed api worker >&2 || true
  exit 1
fi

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
