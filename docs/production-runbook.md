# Production runbook

Follow the [three-phase Bangalore deployment runbook](../reviews/DEPLOYMENT_RUNBOOK.md). It covers Mac tools, the production-only Terraform plan, restricted Elastic IP and SSM access, first-admin setup, the protected release and rollback workflow, and future DNS/HTTPS/SES activation.

The [AWS plan](../reviews/AWS_PLAN.md) documents sizing, services, destinations and storage. The [CI/CD instructions](../reviews/CI_CD.md) list GitHub configuration and approval gates. Record results in the [production checklist](../reviews/PRODUCTION_CHECKLIST.md) and consult the [readiness audit](production-readiness-audit.md) for tested evidence and open issues.

For isolated local capacity testing use the seeded stack and Mailpit. On Linux you can give each test a distinct loopback source pool while leaving rate limits enabled:

```sh
K6_ALLOW_FIXTURES=yes K6_BASE_URL=http://127.0.0.1:5173 K6_LOCAL_IPS=127.0.25.2-127.0.25.101 K6_VUS=25 K6_DURATION=2m k6 run k6/load-test.js
```

Repeat at 5, 25, 50 and 100 VUs, using a different loopback source pool for each run. Record completed lifecycles, throughput, p95/p99, error counts and queue age. Keep the production endpoint out of load-test configuration until an operator authorizes a separate test.

For the privacy review use `VISITOR_RETENTION_REVIEW_DAYS=<approved-number> node dist/modules/visitors/plan-visitor-retention.js`. For isolated evidence-backfill planning use `node dist/modules/visitors/plan-identity-backfill.js`. Both default to safe review and preserve the original records.
