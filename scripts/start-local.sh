#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

docker compose config --quiet
exec docker compose up -d --build --wait
