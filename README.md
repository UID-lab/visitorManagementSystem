# HAL Visitor Management System

Multi-branch, DPDP-compliant visitor management for ~5,000 visitors/day, 500 concurrent users.

## Repository layout

- `docs/architecture.md` — architecture diagram + design decisions (D1–D10)
- `db/schema.sql` — MySQL 8 DDL with index justification + ER description
- `api/openapi.yaml` — OpenAPI 3 spec for all core endpoints
- `backend/` — NestJS + TypeORM API (same image runs the SQS worker)
- `frontend/` — React + TS + Vite + Tailwind + React Query + RHF/Zod
- `infra/terraform/` — AWS: ECS Fargate, RDS Multi-AZ, ElastiCache, SQS, S3, ALB, WAF, CloudFront
- `.github/workflows/ci.yml` — CI/CD
- `k6/load-test.js` — 500-VU load test
- `docs/rollout.md` — phased rollout (MVP → advanced)

## Quick start (local)

```bash
docker compose up --build
# API + Swagger: http://localhost:3000/docs
# Web:           http://localhost:5173
# MySQL schema auto-applied from db/schema.sql
```

## Deploy (AWS)

```bash
cd infra/terraform
terraform init && terraform apply \
  -var container_image=<ecr>/hal-vms-api:<sha>
# First run: create secrets in Secrets Manager (hal-vms/app: jwt_access, qr_signing, otp_pepper)
# Run migrations against the RDS endpoint (one-off ECS task or bastion):
DB_HOST=<rds-endpoint> npm run migration:run
```
