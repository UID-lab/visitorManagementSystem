#!/usr/bin/env bash
set -euo pipefail

images=${1:?Scanned OCI layout directory required}
revision=${GITHUB_SHA:?Git commit required}
architecture=${PRODUCTION_ARCH:?Image architecture required}
[[ "$revision" =~ ^[0-9a-f]{40}$ && "$architecture" =~ ^(arm64|amd64)$ ]]
: "${REGISTRY:?}" "${API_REPOSITORY:?}" "${WEB_REPOSITORY:?}" "${REDIS_REPOSITORY:?}" "${RELEASE_BUCKET:?}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/release/db"

# Validate all three inputs before making any registry changes.
declare -A expected
for name in api web redis; do
  expected[$name]=$(bash infra/deploy/image-digest.sh "$images/$name" "$architecture")
  [[ "${expected[$name]}" == "$(cat "$images/$name.digest")" ]] ||
    { echo "Scanned manifest mismatch for $name" >&2; exit 1; }
done

tag_digest() {
  local repository=$1 result
  result=$(aws ecr batch-get-image --repository-name "$repository" --image-ids "imageTag=$revision"     --accepted-media-types application/vnd.oci.image.manifest.v1+json --output json) || return 1
  jq -er '
    if (.images | length) == 1 and (.failures | length) == 0 then
      .images[0].imageId.imageDigest | select(test("^sha256:[0-9a-f]{64}$"))
    elif (.images | length) == 0 and (.failures | length) == 1 and .failures[0].failureCode == "ImageNotFound" then
      "missing"
    else error("ECR did not return an OCI image or an explicit missing tag") end
  ' <<< "$result"
}

publish_image() {
  local name=$1 repository=$2 target="$REGISTRY/$2" stored
  stored=$(tag_digest "$repository")
  if [[ "$stored" == missing ]]; then
    # ECR provides the immutable-tag lock. If a concurrent writer wins or the CLI
    # loses the response, accept only the exact manifest we tried to put.
    if ! skopeo copy --preserve-digests --authfile "$HOME/.docker/config.json"         "oci:$images/$name" "docker://$target:$revision" >&2; then
      echo "Copy failed for $name. Checking whether the exact manifest landed." >&2
    fi
    stored=$(tag_digest "$repository")
  fi
  [[ "$stored" == "${expected[$name]}" ]] || {
    echo "Immutable ECR tag $target:$revision expected ${expected[$name]}, got $stored" >&2
    return 1
  }
  printf '%s@%s' "$target" "$stored"
}

api=$(publish_image api "$API_REPOSITORY")
web=$(publish_image web "$WEB_REPOSITORY")
redis=$(publish_image redis "$REDIS_REPOSITORY")
release="$work/release"
printf 'API_IMAGE=%s\nWEB_IMAGE=%s\nREDIS_IMAGE=%s\n' "$api" "$web" "$redis" > "$release/images.env"
printf '%s\n' "$architecture" > "$release/architecture"
printf '%s\n' "$revision" > "$release/revision"
cp compose.production.yml "$release/"
cp infra/deploy/{release.sh,nginx-bootstrap.conf,nginx-upstream.conf,nginx-production.conf.example,nginx-acme-only.conf.example} "$release/"
cp db/schema.sql "$release/db/"
git ls-files -z backend/src/migrations db/schema.sql | sort -z | xargs -0 sha256sum |
  sha256sum | cut -d' ' -f1 > "$release/schema-fingerprint"

# Stable bundle bytes for retries of the same source and image digests.
archive="$work/release.tar.gz"
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u=rwX,go=rX'   --format=ustar -cf - -C "$release" . | gzip -n > "$archive"
checksum=$(openssl dgst -sha256 -binary "$archive" | openssl base64 -A)
key="releases/$revision.tar.gz"
if aws s3api put-object --bucket "$RELEASE_BUCKET" --key "$key" --body "$archive"     --if-none-match '*' --checksum-algorithm SHA256 --checksum-sha256 "$checksum" >"$work/receipt" 2>"$work/error"; then
  stored=$(jq -er '.ChecksumSHA256' "$work/receipt")
else
  # A retry can only accept an existing bundle when its bytes are proven equal.
  # The default publisher is write-only. Leave the object untouched if readback is denied.
  if ! grep -q 'PreconditionFailed' "$work/error"; then cat "$work/error" >&2; exit 1; fi
  stored=$(aws s3api head-object --bucket "$RELEASE_BUCKET" --key "$key"     --checksum-mode ENABLED --query ChecksumSHA256 --output text) || {
    echo "Bundle already exists. Ask an authorized operator to verify its checksum before release." >&2
    exit 1
  }
fi
[[ "$stored" == "$checksum" ]] || { echo "S3 bundle checksum mismatch for $key" >&2; exit 1; }
printf 'Verified %s (SHA-256 base64 %s)\n' "$key" "$checksum"
