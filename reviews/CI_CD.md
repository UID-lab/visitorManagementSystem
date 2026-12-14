# CI/CD for stage and production

```mermaid
flowchart LR
  PR[Open a PR] --> Checks[Build, test, scan and check Compose]
  Checks --> StageMerge[Merge to hatsoffVms]
  StageMerge --> Stage[Stage deployment through protected GitHub environment]
  Stage --> Smoke[Run staging acceptance checks]
  Smoke --> Main[Review and merge hatsoffVms into main]
  Main --> Prod[Approve production environment]
  Prod --> Health[SSM deployment and public health check]
```

The standard workflow in `.github/workflows/ci.yml` runs lint, TypeScript, frontend and backend tests, integration tests, cold and repeat Compose startup, and the live Swagger smoke. It audits package dependencies and scans the repository and both ARM runtime images. Image scanning blocks fixable high and critical findings. Review unfixed findings before promotion. ECR also scans images on push.

1. Protect `hatsoffVms` and `main` from direct pushes after initial branch creation. Require `lint-typecheck`, both MySQL `test` checks, `security`, `compose-startup`, `infra-validate` and `images` on both. Use one reviewer for stage and a distinct approver for the GitHub production environment. Restrict the branch allowed in each environment.
2. Create `staging` and `production` GitHub Environments. In each one add secret `DEPLOY_ROLE_ARN` from the corresponding Terraform output. Set the required variables below.
3. Leave repository variables `STAGING_DEPLOY_ENABLED` and `PRODUCTION_DEPLOY_ENABLED` unset during provisioning. Set the stage flag to `true` when staging is ready. Enable production separately after stage acceptance and production provisioning. Deployments run only on branch pushes after all jobs succeed. A GitHub environment reviewer can hold production promotion.
4. The release job loads the actual scanned images, pushes immutable Git SHA tags to ECR, puts a small SHA-named bundle in encrypted S3, and invokes the environment-specific SSM document. That document is allowed to run only on the target EC2 instance. The host pulls immutable digests and retrieves its KMS-backed runtime secret at deploy time.
5. Check the GitHub deployment and the public HTTPS health response. Run the full Swagger workflow on stage. Perform non-mutating production smoke plus one approved synthetic booking if change control allows it. Keep a prior release and recover with the runbook.

| GitHub environment variable | Value |
| --- | --- |
| `AWS_REGION` | `ap-south-1` |
| `API_REPOSITORY`, `WEB_REPOSITORY` | `hatsoff-blr-staging-api` / `-web`, or the corresponding production names |
| `RELEASE_BUCKET`, `INSTANCE_ID`, `RELEASE_DOCUMENT` | Corresponding Terraform outputs |
| `PUBLIC_ORIGIN` | HTTPS stage or production application origin, with no trailing slash |

To add an environment, provision its own Terraform state, certificate, origin, deployment IAM subject and secrets. Update the workflow with an explicit allowed ref and exact GitHub environment name. Never derive a production AWS target from untrusted PR input.
