#!/usr/bin/env bash
set -euo pipefail

layout=${1:?OCI layout required}
architecture=${2:?Image architecture required}
manifest_type=application/vnd.oci.image.manifest.v1+json
manifest_digest=$(jq -er --arg type "$manifest_type" '
  .manifests | select(length == 1) | .[0] | select(.mediaType == $type) |
  .digest | select(test("^sha256:[0-9a-f]{64}$"))
' "$layout/index.json")

blob() {
  local digest=$1 file
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  file="$layout/blobs/sha256/${digest#sha256:}"
  printf '%s  %s\n' "${digest#sha256:}" "$file" | sha256sum --check --status || return 1
  printf '%s\n' "$file"
}

manifest=$(blob "$manifest_digest")
config_digest=$(jq -er '
  select(.schemaVersion == 2 and (.layers | type == "array" and length > 0)) |
  .config | select(.mediaType == "application/vnd.oci.image.config.v1+json") | .digest
' "$manifest")
config=$(blob "$config_digest")
jq -e --arg arch "$architecture" '.os == "linux" and .architecture == $arch' "$config" >/dev/null
layers=$(jq -er '.layers[].digest' "$manifest")
while IFS= read -r digest; do blob "$digest" >/dev/null; done <<< "$layers"
printf '%s\n' "$manifest_digest"
