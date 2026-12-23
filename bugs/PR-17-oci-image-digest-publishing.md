# PR #17 — Publish scanned OCI images by digest and update the production hostname

## Bug

Run #73 uploaded the API image, then failed comparing the stored ECR config digest with the loaded Docker image ID, stopping before web/Redis/S3 bundle.

## Root cause

Not fully determinable from the log (the PR notes both config blobs were unavailable); comparing the ECR config digest to the local image ID was the fragile step.

## Fix

Scan single-platform OCI layouts and copy exactly those manifests to ECR; reuse matching immutable tags; publish the deterministic S3 bundle only after checking all three digests; require successful publish for the exact main SHA before SSM deploy; add release-prefix s3:GetObject; set hostname www.hatsoff-training.co.in.

## Affected files

- `.github/workflows/ci.yml`
- `.github/workflows/deploy-production.yml`
- `infra/deploy/publish.sh`
- `infra/deploy/image-digest.sh`
- `infra/deploy/verify-publication.sh`
- `infra/deploy/test-publication.py`
- `infra/deploy/nginx-*.conf.example`
- `infra/deploy/runtime.env.example`
- `infra/terraform/environments/production/main.tf`
- `reviews/`
- `docs/VMS_11_RECOVERY.md`
