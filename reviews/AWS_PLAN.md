# Bangalore deployment plan

Run a single Bangalore branch in AWS Asia Pacific (Mumbai), `ap-south-1`. Bangalore is the application branch. Mumbai is the AWS Region. Stage and production have separate state, credentials, VPCs, buckets, databases, and queues. Set up stage first with synthetic data.

```mermaid
flowchart LR
    Staff[Staff browser] -->|HTTPS| Edge[CloudFront and WAF]
    Edge -->|HTTPS with origin authentication| EC2[One EC2 origin]
    EC2 --> Web[Nginx and SPA]
    Web --> API[API container]
    API --> RDS[Private RDS MySQL]
    API --> Redis[Local Redis]
    API --> SQS[Regional SQS queues]
    SQS --> Worker[Worker container]
    Worker --> SES[SES SMTP]
    API --> S3[Private S3 identity preview]
    RDS --> KMS[KMS key]
    S3 --> KMS
    Alarms[CloudWatch alarms] --> SNS[SNS operations email]
```

| Service | Role | Budget choice |
| --- | --- | --- |
| EC2 | Runs web, API, worker and Redis on one ARM host | Start with a `t4g.small` and encrypted 24 GiB gp3 disk. Size after staging. Budget for its public IPv4 address. CloudFront is the only allowed ingress to HTTPS. SSM replaces SSH. |
| CloudFront and WAF | TLS entry point, static assets, basic abuse filtering | No AWS load balancer or NAT gateway. Use one web ACL, one authentication rate rule, and the AWS managed Common Rule Set. Only fingerprinted assets are cached. |
| RDS | Authoritative MySQL records and backup | Private Single-AZ MySQL 8.4 LTS on `db.t4g.micro`, 20 GiB gp3 with a 50 GiB storage cap. Use seven days of production backups and test restore. Single-AZ failover is manual. Confirm memory and CPU with a staging load representative of Bangalore. MySQL 8.4 LTS avoids MySQL 8.0 extended-support charges. Existing local Compose databases stay on 8.0, and CI checks both versions. |
| S3 | Private short-lived identity previews and private deployment bundles | Pay for requests and storage. In production, put the authorized preview under `identity-preview/`, return a 60-second signed read, and expire the object with a one-day lifecycle rule. |
| KMS | Encrypts RDS storage, EC2 EBS, private S3 and Secrets Manager | One rotating customer-managed key per environment. S3 Bucket Keys reduce request volume. Keep separate KMS keys where an isolation requirement calls for it. |
| SQS | Buffers screening, reminders and visitor notifications | Two Standard queues and two DLQs with managed encryption and long polling. Only the environment instance role can read or write its application queues. |
| SNS | Alerts on EC2 failure and DLQ backlog | One topic carries operational alarms to a confirmed subscription. It carries no visitor or employee data. |
| SES | Delivers passes, reminders, reports and account messages | Use the existing Nodemailer relay over verified TLS. Pay per message. Verify the sender domain, publish DKIM, and request production access before enabling external recipients. |
| ECR and Secrets Manager | Stores scanned images and controlled runtime credentials | Two immutable image repositories and separate secrets for runtime and migration. Use OIDC for CI and the EC2 role on the host. |

EC2, RDS, WAF, the public IPv4 address, and any second always-on stage instance dominate the steady cost. Estimate with Mumbai pricing for 730 hours, 20 GiB RDS, 24 GiB EBS, one IPv4, one web ACL, two WAF rule entries, expected requests, egress, email, and backups. Create a budget alert before provisioning. [AWS Pricing Calculator](https://calculator.aws/) · [AWS WAF pricing](https://aws.amazon.com/waf/pricing/) · [Amazon CloudFront pricing](https://aws.amazon.com/cloudfront/pricing/)

## Data protection

- RDS requires TLS with CA verification. KMS protects disks and backups. Face and ID blobs also use application-level AES-256-GCM with a unique IV and authentication tied to the visit, person and image kind. The application data key is stored in a KMS-encrypted Secrets Manager secret. Retain that key with encrypted backups. Rotate the KMS wrapping key independently. Rotate the application key through an explicit re-encryption and restore exercise before replacing it.
- Branch permissions and reviewer assignments are checked before an identity preview is created. Each read is audited. Private S3 blocks public grants, disables ACLs through Bucket Owner Enforced ownership, denies insecure transport and denies preview signatures older than one minute. Signed URLs are bearer credentials. The application sends them only to the authorized browser, uses no-store responses and suppresses referrers. S3 protects preview copies at rest with SSE-KMS. Lifecycle deletion is asynchronous.
- CloudFront forwards requests without caching API and HTML responses. It overwrites the shared origin header. The EC2 security group permits only the CloudFront origin prefix list and the proxy verifies that origin header. A direct browser request to the origin must fail. Nginx caps request sizes and Nest validates input and access. WAF rate-limits auth routes and applies baseline request checks. Its blanket size rule counts oversized bodies because legitimate JPEG uploads exceed the WAF inspection limit. WAF request sampling and payload logs are disabled. WAF reduces abuse. Application authorization, private storage and cache policy protect the contents.
- Keep passwords out of production welcome email. Use the existing admin-managed reset links for onboarding. Restrict runtime DB credentials to application data access and keep schema privileges in the migration credential. Disable production Swagger, prevent shared accounts, and keep the primary super-admin recovery details in an approved vault.

## Single-host tradeoff and expansion

Plan a maintenance window for a host replacement or schema migration. A host outage can stop gate operations and session handling. Train the site on a documented offline gate procedure. RDS and backups survive host loss. A lost Redis volume invalidates sessions and requires a reconciliation check for in-flight work. Restore and escalation drills are stage acceptance criteria.

For a second application branch in Mumbai, create tenant-scoped branch, gate and staff assignments after checking isolation and capacity. For a second AWS Region, instantiate the same Terraform directory with a unique deployment slug (such as `blr-dr`), isolated state key, CIDR, Region, certificate, sender, queue URLs and data plan. Set its GitHub environment name independently so IAM names and OIDC trust remain distinct. Retain one write Region per branch until replication, data residency and cross-region failover have been designed and tested.

The AWS Console guide describes how to omit SNS and use an existing SMTP service. In Terraform, leave `alert_email` and `ses_domain` unset when you choose those options. CloudWatch still creates alarms. [AWS Console setup](../docs/BANGALORE_MAC_AND_AWS_CONSOLE.md)
