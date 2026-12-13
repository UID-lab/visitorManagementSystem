# Sourced by start-local.sh. Install distro packages only when required.
runtime_error() {
  printf '%s\n' "$1" >&2
  exit 1
}

docker_ready() { command docker info >/dev/null 2>&1; }

compose_ready() {
  command docker compose up --help 2>/dev/null | grep -q -- '--wait'
}

as_root() {
  if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi
}

ensure_host_tools() {
  set --
  command -v git >/dev/null 2>&1 || set -- "$@" git
  command -v curl >/dev/null 2>&1 || set -- "$@" curl
  [ "$#" -ne 0 ] || return 0
  if [ "$(uname -s)" = Linux ] && command -v apt-get >/dev/null 2>&1; then
    as_root apt-get update
    as_root apt-get install -y "$@"
  elif [ "$(uname -s)" = Linux ] && command -v dnf >/dev/null 2>&1; then
    as_root dnf install -y "$@"
  else
    runtime_error 'Git and curl are required. On macOS, install Apple Command Line Tools with xcode-select --install.'
  fi
}

wait_for_docker() {
  attempt=0
  until docker_ready; do
    attempt=$((attempt + 1))
    [ "$attempt" -lt 45 ] || return 1
    sleep 2
  done
}

bootstrap_macos() {
  if compose_ready && [ -d /Applications/Docker.app ]; then
    open -a Docker
    if wait_for_docker; then return; fi
  fi
  for bin in /opt/homebrew/bin /usr/local/bin; do
    [ ! -x "$bin/brew" ] || PATH="$bin:$PATH"
  done
  export PATH
  if ! command -v brew >/dev/null 2>&1; then
    printf '%s\n' 'Installing Homebrew with its official installer. Follow macOS prompts if needed.'
    installer=$(mktemp)
    if ! curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh -o "$installer" ||
       ! /bin/bash "$installer"; then
      rm -f "$installer"
      runtime_error 'Homebrew installation failed. Check the installer output above and retry.'
    fi
    rm -f "$installer"
    for bin in /opt/homebrew/bin /usr/local/bin; do
      [ ! -x "$bin/brew" ] || PATH="$bin:$PATH"
    done
  fi
  command -v colima >/dev/null 2>&1 || brew install colima
  command -v docker >/dev/null 2>&1 || brew install docker
  if ! compose_ready; then
    # Homebrew packages can be installed even when Docker cannot see their plugin.
    plugin="$(brew --prefix docker-compose)/bin/docker-compose"
    [ -x "$plugin" ] || brew install docker-compose
    if [ -x "$plugin" ]; then
      mkdir -p "${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins"
      ln -sfn "$plugin" "${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins/docker-compose"
    fi
  fi
  colima start
  unset DOCKER_HOST
  export DOCKER_CONTEXT=colima
  wait_for_docker || runtime_error 'Colima started but Docker is not reachable. Run colima status and check its output.'
}

bootstrap_linux() {
  if ! compose_ready; then
    if command -v apt-get >/dev/null 2>&1; then
      as_root apt-get update
      if apt-cache show docker-compose-v2 2>/dev/null | grep -q '^Package:'; then compose_package=docker-compose-v2
      elif apt-cache show docker-compose-plugin 2>/dev/null | grep -q '^Package:'; then compose_package=docker-compose-plugin
      elif apt-cache show docker-compose 2>/dev/null | grep -Eq '^Version: ([0-9]+:)?[2-9]\.'; then compose_package=docker-compose
      else runtime_error 'This Linux release has no Compose v2 package. Install Docker Engine and the Compose plugin from Docker’s repository, then retry.'
      fi
      if command -v docker >/dev/null 2>&1; then as_root apt-get install -y "$compose_package"
      else as_root apt-get install -y docker.io "$compose_package"
      fi
    elif command -v dnf >/dev/null 2>&1; then
      if command -v docker >/dev/null 2>&1; then as_root dnf install -y docker-compose
      else as_root dnf install -y moby-engine docker-compose
      fi
    else
      runtime_error 'Automatic installation is supported on apt- and dnf-based Linux. Install Docker with Compose v2 for this distribution and retry.'
    fi
  fi
  if ! docker_ready; then
    as_root systemctl start docker 2>/dev/null || as_root service docker start
  fi
  if ! docker_ready && [ "$(id -u)" -ne 0 ] && sudo docker info >/dev/null 2>&1; then
    # Keep the host's current user/groups unchanged. Pass only Compose project settings.
    docker() {
      sudo env "COMPOSE_FILE=${COMPOSE_FILE:-docker-compose.yml}" "COMPOSE_PROJECT_NAME=${COMPOSE_PROJECT_NAME:-}" \
        "VMS_DB_PORT=${VMS_DB_PORT:-}" "VMS_REDIS_PORT=${VMS_REDIS_PORT:-}" "VMS_AWS_PORT=${VMS_AWS_PORT:-}" \
        "VMS_MAIL_PORT=${VMS_MAIL_PORT:-}" "VMS_API_PORT=${VMS_API_PORT:-}" "VMS_WEB_PORT=${VMS_WEB_PORT:-}" \
        "VMS_SMTP_URL=${VMS_SMTP_URL:-}" "VMS_REPORTS_FROM=${VMS_REPORTS_FROM:-}" \
        "VMS_REPORT_CRON=${VMS_REPORT_CRON:-}" "VMS_REPORT_TIMEZONE=${VMS_REPORT_TIMEZONE:-}" \
        "VMS_BRANDING_PUBLIC_TENANT_ID=${VMS_BRANDING_PUBLIC_TENANT_ID:-}" "VMS_RESET_PUBLIC_ORIGIN=${VMS_RESET_PUBLIC_ORIGIN:-}" "VMS_RESET_PROTECTED_EMAILS=${VMS_RESET_PROTECTED_EMAILS:-}" \
        "VMS_VISITOR_MAIL_FROM=${VMS_VISITOR_MAIL_FROM:-}" docker "$@"
    }
  fi
}

ensure_buildx() {
  if docker buildx version >/dev/null 2>&1; then return; fi
  case "$(uname -s)" in
    Darwin)
      plugin=/Applications/Docker.app/Contents/Resources/cli-plugins/docker-buildx
      if [ ! -x "$plugin" ]; then
        for bin in /opt/homebrew/bin /usr/local/bin; do
          [ ! -x "$bin/brew" ] || PATH="$bin:$PATH"
        done
        export PATH
        if command -v brew >/dev/null 2>&1; then
          plugin="$(brew --prefix docker-buildx)/bin/docker-buildx"
          [ -x "$plugin" ] || brew install docker-buildx || true
        fi
      fi
      if [ -x "$plugin" ]; then
        plugin_dir="${DOCKER_CONFIG:-$HOME/.docker}/cli-plugins"
        mkdir -p "$plugin_dir"
        ln -sfn "$plugin" "$plugin_dir/docker-buildx"
      fi
      ;;
    Linux)
      if command -v apt-get >/dev/null 2>&1; then
        for package in docker-buildx docker-buildx-plugin; do
          if apt-cache show "$package" 2>/dev/null | grep -q '^Package:'; then
            as_root apt-get install -y "$package" || true
            break
          fi
        done
      elif command -v dnf >/dev/null 2>&1; then
        as_root dnf install -y docker-buildx || true
      fi
      ;;
  esac
  docker buildx version >/dev/null 2>&1 ||
    printf '%s\n' 'Buildx is unavailable. Compose may use its classic builder. Install the Docker Buildx plugin if image builds fail.' >&2
}

ensure_container_runtime() {
  if ! docker_ready || ! compose_ready; then
    case "$(uname -s)" in
      Darwin) bootstrap_macos ;;
      Linux) bootstrap_linux ;;
      *) runtime_error 'Use macOS, Linux, or a WSL 2 Linux terminal with Docker Compose v2.' ;;
    esac
  fi
  docker info >/dev/null || runtime_error 'Docker is unavailable. Check the daemon, Docker context, and account permissions.'
  docker compose up --help | grep -q -- '--wait' || runtime_error 'Docker Compose v2 with --wait support is required.'
  ensure_buildx
}
